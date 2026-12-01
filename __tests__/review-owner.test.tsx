import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import ReviewPage from "../app/review/page";

vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("../components/SnapshotFreshness", () => ({ SnapshotFreshness: () => null }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { role: "admin", name: "JJ" } }, status: "authenticated" }) }));

const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const row = (over: Record<string, unknown> = {}) => ({
    rowId: "r1", title: "Varicocele", contentType: "Static", status: "Review", platforms: "Instagram", date: iso(3), variant: null,
    caption: "Caption", hashtags: "", canva: null, hasAssets: true, url: "https://notion.so/r1", sourceUrl: null, orderedBy: "Team",
    sanitySync: "", notes: "[page-story:abc]\n[2026-11-26 09:12 · Diletta · ready for JJ] Looks right.",
    media: [{ kind: "image", url: "/media?path=a.png" }], ...over,
});
const state = (calendar: unknown[]) => ({ wall: [], desk: [], website: [], calendar, generatedAt: "2026-11-26T10:00:00.000Z", cached: false });

let posts: Record<string, unknown>[];
function serve(rows: unknown[][]) {
    posts = [];
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
            posts.push(JSON.parse(String(init.body)));
            return { ok: true, status: 200, headers: new Headers(), json: async () => ({ ok: true }) } as Response;
        }
        const body = state(rows[Math.min(reads++, rows.length - 1)]);
        return { ok: true, status: 200, headers: new Headers(), json: async () => body } as Response;
    }));
}
const press = async (name: string | RegExp) => {
    const button = await screen.findByRole("button", { name });
    await act(async () => { fireEvent.click(button); });
};
const arm = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 750)); }); };

beforeEach(() => { sessionStorage.clear(); window.history.replaceState(null, "", "/review"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("publishing takes two steps", () => {
    it("opens a confirmation that says what, where and when, and only its own button publishes", async () => {
        serve([[row()]]);
        render(<ReviewPage />);
        await press("Approva e pubblica…");
        expect(posts).toEqual([]);
        const sheet = screen.getByRole("dialog");
        expect(within(sheet).getByRole("heading", { level: 2 }).textContent).toMatch(/^Esce al pubblico /);
        expect(within(sheet).getByText(/Su Instagram: immagine\./)).toBeTruthy();
        // Focus rests on the heading: an Enter still on its way commits nothing.
        expect(document.activeElement?.tagName).toBe("H2");
        const yes = within(sheet).getByRole("button", { name: "Sì, pubblica" }) as HTMLButtonElement;
        expect(yes.disabled).toBe(true);
        fireEvent.click(yes);
        expect(posts).toEqual([]);
        await arm();
        expect(yes.disabled).toBe(false);
        await act(async () => { fireEvent.click(yes); });
        expect(posts).toEqual([expect.objectContaining({ rowId: "r1", decision: "approve", target: "calendar", date: iso(3) })]);
    });

    it("keeps a post whose day has gone unpublishable until JJ gives it a date", async () => {
        serve([[row({ date: iso(-4) })]]);
        render(<ReviewPage />);
        await press("Approva e pubblica…");
        await arm();
        const sheet = screen.getByRole("dialog");
        const yes = within(sheet).getByRole("button", { name: "Sì, pubblica" }) as HTMLButtonElement;
        expect(yes.disabled).toBe(true);
        fireEvent.change(within(sheet).getByLabelText(/Data di uscita/), { target: { value: iso(2) } });
        expect(yes.disabled).toBe(false);
        await act(async () => { fireEvent.click(yes); });
        expect(posts[0]).toMatchObject({ decision: "approve", date: iso(2) });
    });

    it("leaves the decided post in view with the way to the next, rather than slide another under the finger", async () => {
        serve([[row(), row({ rowId: "r2", title: "Another post" })], [row({ rowId: "r2", title: "Another post" })]]);
        render(<ReviewPage />);
        await press("Approva e pubblica…");
        await arm();
        await press("Sì, pubblica");
        expect(await screen.findByText(/^Approvato alle/)).toBeTruthy();
        expect(screen.getByRole("heading", { name: "Varicocele" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Approva e pubblica…" })).toBeNull();
        await press(/Il prossimo: Another post/);
        expect(screen.getByRole("heading", { name: "Another post" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "Approva e pubblica…" })).toBeTruthy();
    });

    it("says an overdue approved row goes out at once", async () => {
        serve([[row({ status: "Approved", sanitySync: "staged", date: iso(-2) })]]);
        render(<ReviewPage />);
        await press("Invia a Buffer…");
        expect(screen.getByRole("heading", { name: "Esce al pubblico subito" })).toBeTruthy();
        expect(screen.getByText(/se manca o è passata, escono subito/)).toBeTruthy();
    });

    it("settles a held post without carrying a note typed for something else", async () => {
        vi.stubGlobal("confirm", () => true);
        serve([[row({ status: "Approved", sanitySync: "staged", held: [{ sanityId: "s", platform: "instagram", message: "Da verificare", reason: null }] })]]);
        render(<ReviewPage />);
        await press("Rimanda con una nota");
        fireEvent.change(screen.getByLabelText(/La nota va a Ernesto/), { target: { value: "Bozza di nota" } });
        await press("Annulla");
        await press("instagram: È su Buffer");
        expect(posts[0]).toMatchObject({ decision: "settle", verdict: "sent", sanityId: "s", comment: "" });
    });

    it("confirms a hand-off to Buffer too", async () => {
        serve([[row({ status: "Approved", sanitySync: "staged" })]]);
        render(<ReviewPage />);
        await press("Invia a Buffer…");
        expect(posts).toEqual([]);
        await arm();
        await press("Sì, invia a Buffer");
        expect(posts[0]).toMatchObject({ decision: "send" });
    });

    it("drops an open confirmation when another post takes its place", async () => {
        serve([[row()], [row({ rowId: "r2", title: "Another post" })]]);
        render(<ReviewPage />);
        await screen.findByRole("heading", { name: "Varicocele" });
        await press("Tutta la coda");
        const queue = screen.getByRole("dialog");
        await act(async () => { fireEvent.click(within(queue).getByRole("button", { name: "Rileggi da Notion" })); });
        expect(await screen.findByRole("heading", { name: "Another post" })).toBeTruthy();
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(posts).toEqual([]);
    });
});

describe("the closings behind Altro", () => {
    it("are chosen and then confirmed, deleting last", async () => {
        serve([[row()]]);
        render(<ReviewPage />);
        expect(await screen.findByRole("button", { name: "Approva e pubblica…" })).toBeTruthy();
        for (const name of [/^Rifiuta/, /^Già fatto/, /^Elimina/]) expect(screen.queryByRole("button", { name })).toBeNull();
        await press(/^Altro: rifiuta/);
        const names = within(screen.getByRole("dialog")).getAllByRole("button").map((b) => b.textContent ?? "");
        expect(names.map((n) => n.match(/^(Rifiuta|Già fatto|Elimina)/)?.[0])).toEqual(["Rifiuta", "Già fatto", "Elimina"]);
        await press(/^Elimina/);
        expect(posts).toEqual([]);
        const yes = screen.getByRole("button", { name: "Sì, elimina" }) as HTMLButtonElement;
        expect(yes.disabled).toBe(true);
        await arm();
        await press("Sì, elimina");
        expect(posts[0]).toMatchObject({ rowId: "r1", decision: "delete" });
    });

    it("sends back only with a note", async () => {
        serve([[row()]]);
        render(<ReviewPage />);
        await press("Rimanda con una nota");
        const send = screen.getByRole("button", { name: "Rimanda con la nota" }) as HTMLButtonElement;
        expect(send.disabled).toBe(true);
        fireEvent.change(screen.getByLabelText(/La nota va a Ernesto/), { target: { value: "Accorcia." } });
        await press("Rimanda con la nota");
        expect(posts[0]).toMatchObject({ decision: "modify", comment: "Accorcia." });
    });
});

it("tells what happened in words and keeps the house's own markers for JJ", async () => {
    serve([[row()]]);
    render(<ReviewPage />);
    expect(await screen.findByText("ha controllato: pronto per JJ", { exact: false })).toBeTruthy();
    expect(screen.getByText("Note della casa")).toBeTruthy();
    expect(screen.getByText("[page-story:abc]")).toBeTruthy();
});
