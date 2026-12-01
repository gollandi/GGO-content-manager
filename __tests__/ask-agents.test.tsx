import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import AskAgents from "../components/social/AskAgents";
import { authorOf, noteTo } from "../components/cancello/GateSheets";
import { askAboutPost, spokenPart, refOf, threadsAbout, threadTitle } from "../lib/social/agents";
import { toCompose } from "../lib/social/briefs";
import { briefFor, rowMarker } from "../lib/social/submissions";
import { formatNote } from "../lib/cancello/notes";
import type { BoardThreadView } from "../lib/board/types";
import type { Entry } from "../lib/cancello/gate-types";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const post = { title: "Varicocele", line: "Instagram, giovedì 3 dicembre", ref: "row-1" };
const RECIPIENTS = ["ernesto", "samantha", "greta", "jj"];
const thread = (over: Partial<BoardThreadView> = {}): BoardThreadView => {
    const { title, body } = askAboutPost(post, "Cambiamo la prima riga?");
    const c = toCompose({ mode: "open", kind: "brief", title, to: ["ernesto"], body }, "diletta", RECIPIENTS, new Date("2026-12-01T10:00:00Z"), 1);
    return {
        threadId: c.threadId!, opener: "diletta", recipients: ["ernesto"], participants: ["diletta"], tags: ["brief", "social"], lastDate: c.date!, closed: false, closedBy: null, pending: false,
        events: [{ id: c.id!, threadId: c.threadId!, date: c.date!, kind: "message", from: "diletta", to: ["ernesto"], lang: "it", body: c.body!, pending: false }], ...over,
    };
};
const reply = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body }) as Response;

describe("a question about a post", () => {
    it("travels with the post it is about, and is found again by it", () => {
        const t = thread();
        expect(t.events[0].body).toContain("Riferimento: row-1.");
        expect(threadsAbout([t], "row-1")).toEqual([t]);
        expect(threadsAbout([t], "row-2")).toEqual([]);
        expect(threadsAbout([t], "row")).toEqual([]);
        expect(threadsAbout([thread()].map((x) => ({ ...x, events: x.events.map((e) => ({ ...e, body: e.body.replace("row-1", "row-12") })) })), "row-1")).toEqual([]);
        expect(spokenPart(t.events[0].body, "row-1")).toBe("Cambiamo la prima riga?");
        expect(threadTitle(t)).toBe("Post: Varicocele");
        expect(threadTitle(thread({ tags: [] }))).not.toContain("202612");
    });

    it("is sent through the Brief route to whom was chosen, and only once written", async () => {
        const posted: Record<string, unknown>[] = [];
        vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
            if (init?.method === "POST") { posted.push(JSON.parse(String(init.body))); return reply({ queued: true }, true, 201); }
            return reply({ handle: "diletta", recipients: RECIPIENTS, board: { threads: [], rejected: [] } });
        }));
        render(<AskAgents post={post} />);
        await vi.waitFor(() => expect((screen.getByRole("button", { name: "Chiedi agli agenti" }) as HTMLButtonElement).disabled).toBe(false));
        fireEvent.click(screen.getByRole("button", { name: "Chiedi agli agenti" }));
        // JJ is not asked from here: the note for JJ is on the post.
        expect(screen.queryByLabelText("JJ")).toBeNull();
        const send = screen.getByRole("button", { name: "Manda" }) as HTMLButtonElement;
        expect(send.disabled).toBe(true);
        fireEvent.click(screen.getByLabelText(/Greta/));
        fireEvent.click(screen.getByLabelText(/Ernesto/));
        expect(screen.getByText("Passa anche da Ernesto.")).toBeTruthy();
        fireEvent.change(screen.getByLabelText(/Che cosa vuoi sapere/), { target: { value: "Più corto?" } });
        await act(async () => { fireEvent.click(send); });
        expect(posted).toEqual([expect.objectContaining({ mode: "open", kind: "brief", to: ["greta"], title: "Post: Varicocele" })]);
        expect(String(posted[0].body)).toContain("Più corto?");
        expect(String(posted[0].body)).toContain("Riferimento: row-1");
        expect(await screen.findByRole("status")).toBeTruthy();
    });

    it("shows the latest answer on the post", async () => {
        const t = thread();
        t.events.push({ ...t.events[0], id: "a", from: "ernesto", body: "Sì, la accorcio oggi.", date: "2026-12-01T13:00:00Z" });
        vi.stubGlobal("fetch", vi.fn(async () => reply({ handle: "diletta", recipients: RECIPIENTS, board: { threads: [t] } })));
        render(<AskAgents post={post} />);
        expect(await screen.findByText(/Sì, la accorcio oggi\./)).toBeTruthy();
        expect(screen.getByText(/Cambiamo la prima riga\?/)).toBeTruthy();
        expect(screen.queryByText(/Riferimento/)).toBeNull();
    });

    it("reads an answer given while closing, a quick reply as such, and a refusal", async () => {
        const t = thread({ closed: true, closedBy: "ernesto" });
        t.events.push({ ...t.events[0], id: "q", from: "ernesto", body: "Ci penso alle 13.", tags: ["quick-reply"], date: "2026-12-01T10:05:00Z" });
        const board = { threads: [t], rejected: [{ event: { body: askAboutPost(post, "x").body }, reason: "lingua non riconosciuta" }] };
        vi.stubGlobal("fetch", vi.fn(async () => reply({ handle: "diletta", recipients: RECIPIENTS, board })));
        render(<AskAgents post={post} />);
        expect(await screen.findByText("Ernesto, risposta rapida:")).toBeTruthy();
        expect(screen.getByRole("alert").textContent).toContain("lingua non riconosciuta");
        cleanup();
        t.events.push({ ...t.events[0], id: "z", kind: "close", from: "ernesto", body: "Fatto: riga accorciata.", date: "2026-12-01T13:00:00Z" });
        render(<AskAgents post={post} />);
        expect(await screen.findByText(/Fatto: riga accorciata/)).toBeTruthy();
        expect(screen.queryByText("Chiusa senza risposta")).toBeNull();
    });

    it("reads an answer that comes later, and a failed re-read takes nothing away", async () => {
        vi.useFakeTimers();
        try {
            const t = thread();
            let answer: () => Response = () => reply({ handle: "diletta", recipients: RECIPIENTS, board: { threads: [t] } });
            vi.stubGlobal("fetch", vi.fn(async () => answer()));
            render(<AskAgents post={post} />);
            await act(async () => { await vi.advanceTimersByTimeAsync(0); });
            expect(screen.getByText("Ancora nessuna risposta")).toBeTruthy();
            answer = () => reply({ error: "giù" }, false, 500);
            await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
            expect(screen.getByText("Ancora nessuna risposta")).toBeTruthy();
            expect(screen.getByRole("button", { name: "Chiedi agli agenti" })).toBeTruthy();
            t.events.push({ ...t.events[0], id: "a", from: "ernesto", body: "Fatto.", date: "2026-12-01T13:00:00Z" });
            answer = () => reply({ handle: "diletta", recipients: RECIPIENTS, board: { threads: [{ ...t }] } });
            await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
            expect(screen.getByText(/Fatto\./)).toBeTruthy();
        } finally { vi.useRealTimers(); }
    });

    it("says why when the house is not reachable", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => reply({ error: "I brief non sono ancora attivi per te." }, false, 409)));
        render(<AskAgents post={post} />);
        expect(await screen.findByText("I brief non sono ancora attivi per te.")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Chiedi agli agenti" })).toBeNull();
    });

    it("keeps the words and says so when the house refuses them", async () => {
        vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => init?.method === "POST"
            ? reply({ error: "Troppi messaggi oggi." }, false, 422)
            : reply({ handle: "diletta", recipients: RECIPIENTS, board: { threads: [] } })));
        render(<AskAgents post={post} />);
        await vi.waitFor(() => expect((screen.getByRole("button", { name: "Chiedi agli agenti" }) as HTMLButtonElement).disabled).toBe(false));
        fireEvent.click(screen.getByRole("button", { name: "Chiedi agli agenti" }));
        fireEvent.change(screen.getByLabelText(/Che cosa vuoi sapere/), { target: { value: "Testo" } });
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Manda" })); });
        expect(screen.getByRole("alert").textContent).toBe("Troppi messaggi oggi.");
        expect((screen.getByLabelText(/Che cosa vuoi sapere/) as HTMLTextAreaElement).value).toBe("Testo");
    });
});

it("finds a proposed post by one reference on every page", () => {
    expect(refOf({ rowId: "r9", notes: `${rowMarker("abc")}\nx` })).toBe("submission:abc");
    expect(refOf({ rowId: "r9", notes: "[page-story:z]" })).toBe("r9");
});

describe("a post sent back belongs to who proposed it", () => {
    const entry = (notes: string) => ({ target: "calendar", calendar: { notes } }) as unknown as Entry;
    const proposed = `${rowMarker("abc")}\n${formatNote({ label: "Diletta" }, "note", "Post finito proposto dal Cockpit.")}`;
    it("goes back to its author, and an agent's post to Ernesto", () => {
        expect(authorOf(entry(proposed))).toBe("Diletta");
        expect(noteTo(entry(proposed))).toBe("Diletta");
        expect(noteTo(entry(formatNote({ label: "Diletta" }, "ready", "ok")))).toBe("Ernesto");
        // Words alone do not make a post a person's: the server's marker does.
        expect(noteTo(entry(formatNote({ label: "Diletta" }, "note", "Post finito proposto dal Cockpit.")))).toBe("Ernesto");
        expect(noteTo({ target: "website" } as Entry)).toBe("Edmondo");
    });
    it("is said to the house in the brief that goes with the post", () => {
        const { body } = briefFor({ id: "abc", contentType: "Static", channels: ["Instagram"], date: null, title: "T", note: "" } as never, null);
        expect(body).toMatch(/Se JJ lo rimanda, resta in Draft/);
        expect(body).toMatch(/Non rilavorarlo e non riportarlo in Review/);
    });
});
