import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { localToday } from "../lib/house/families";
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
function serve(rows: unknown[][], answer: (() => Promise<unknown>) = async () => ({ ok: true }), desk: unknown[] = []) {
    posts = [];
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
            posts.push(JSON.parse(String(init.body)));
            return { ok: true, status: 200, headers: new Headers(), json: answer } as Response;
        }
        const body = { ...state(rows[Math.min(reads++, rows.length - 1)]), desk };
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
    const mixedCarousel = () => row({ contentType: "Carousel", platforms: "Instagram, Facebook", media: [
        { kind: "image", url: "/media?path=common.png" },
        { kind: "image", url: "/media?path=ig-end.png", platform: "Instagram" },
        { kind: "image", url: "/media?path=fb-end.png", platform: "Facebook" },
    ] });

    it.each([
        { omit: null, selected: ["Instagram", "Facebook"] },
        { omit: "Facebook", selected: ["Instagram"] },
        { omit: "Instagram", selected: ["Facebook"] },
    ])("visually compares the actual last slides and submits $selected", async ({ omit, selected }) => {
        serve([[mixedCarousel()]]);
        render(<ReviewPage />);
        await press("Approva e pubblica…");
        const instagram = screen.getByRole("img", { name: "Instagram: Ultima slide (2 di 2)" });
        const facebook = screen.getByRole("img", { name: "Facebook: Ultima slide (2 di 2)" });
        expect(instagram.getAttribute("src")).toContain("ig-end.png");
        expect(facebook.getAttribute("src")).toContain("fb-end.png");
        expect(screen.getByText(/File finali diversi/)).toBeTruthy();
        if (omit) fireEvent.click(screen.getByRole("checkbox", { name: omit }));
        await arm();
        expect(posts).toHaveLength(0);
        await press("Sì, pubblica");
        expect(posts[0]).toMatchObject({ decision: "approve", metaDestinations: selected });
    });

    it("does not approve an empty selection or an ending that fails to load", async () => {
        serve([[mixedCarousel()]]);
        render(<ReviewPage />);
        await press("Approva e pubblica…");
        fireEvent.error(screen.getByRole("img", { name: "Facebook: Ultima slide (2 di 2)" }));
        await arm();
        const publish = screen.getByRole("button", { name: "Sì, pubblica" }) as HTMLButtonElement;
        expect(publish.disabled).toBe(true);
        fireEvent.click(screen.getByRole("checkbox", { name: "Facebook" }));
        expect(publish.disabled).toBe(false);
        fireEvent.click(screen.getByRole("checkbox", { name: "Instagram" }));
        expect(publish.disabled).toBe(true);
        expect(posts).toHaveLength(0);
    });

    it("requires a choice for each LinkedIn post and sends the selected destination", async () => {
        serve([[row({ platforms: "LinkedIn" })]]);
        render(<ReviewPage />);
        await press("Approva e pubblica…");
        await arm();
        const button = screen.getByRole("button", { name: "Sì, pubblica" }) as HTMLButtonElement;
        const select = screen.getByLabelText("Profilo LinkedIn") as HTMLSelectElement;
        expect(select.value).toBe("");
        expect(button.disabled).toBe(true);
        fireEvent.change(select, { target: { value: "practice" } });
        await press("Sì, pubblica");
        expect(posts[0]).toMatchObject({ decision: "approve", linkedinDestination: "practice" });
    });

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
        await press("Invia…");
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
        await press("instagram: Consegna trovata");
        expect(posts[0]).toMatchObject({ decision: "settle", verdict: "sent", sanityId: "s", comment: "" });
    });

    it("keeps the page still while an act is on its way", async () => {
        let finish!: (v: unknown) => void;
        serve([[row(), row({ rowId: "r2", title: "Another post" })]], () => new Promise((r) => { finish = r; }));
        render(<ReviewPage />);
        await press("Approva e pubblica…");
        await arm();
        await press("Sì, pubblica");
        await press("Torna al post");
        expect(screen.getByRole("dialog")).toBeTruthy();
        await press("Another post");
        expect(screen.getByRole("heading", { name: "Varicocele" })).toBeTruthy();
        await act(async () => { finish({ ok: true }); });
        expect(await screen.findByText(/^Approvato alle/)).toBeTruthy();
        expect(posts).toHaveLength(1);
    });

    it("is not moved to another post by a read that lands while an act is on its way", async () => {
        let finish!: (v: unknown) => void, late!: (v: unknown) => void;
        serve([[row(), row({ rowId: "r2", title: "Another post" })]], () => new Promise((r) => { finish = r; }));
        const plain = globalThis.fetch;
        let reads = 0;
        vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => !init?.method && ++reads === 2
            ? new Promise((r) => { late = (body) => r({ ok: true, status: 200, headers: new Headers(), json: async () => body } as Response); })
            : plain(url, init)));
        render(<ReviewPage />);
        await press("Tutta la coda");
        await press("Rileggi da Notion");
        await press("Varicocele");
        await press("Approva e pubblica…");
        await arm();
        await press("Sì, pubblica");
        await act(async () => { late(state([row({ rowId: "r2", title: "Another post" })])); });
        expect(screen.getByRole("heading", { name: "Varicocele" })).toBeTruthy();
        expect(screen.queryByRole("heading", { name: "Another post" })).toBeNull();
        await act(async () => { finish({ ok: true }); });
        expect(await screen.findByText(/^Approvato alle/)).toBeTruthy();
        expect(posts).toHaveLength(1);
    });

    it("lets JJ move on while the read after an act is still going", async () => {
        serve([[row(), row({ rowId: "r2", title: "Another post" })]]);
        const plain = globalThis.fetch;
        let reads = 0;
        vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => !init?.method && ++reads > 1 ? new Promise(() => undefined) : plain(url, init)));
        render(<ReviewPage />);
        await press("Approva e pubblica…");
        await arm();
        await press("Sì, pubblica");
        await press(/Il prossimo: Another post/);
        expect(screen.getByRole("heading", { name: "Another post" })).toBeTruthy();
    });

    it("says on the post itself when the hand-off stopped halfway", async () => {
        serve([[row()]], async () => ({ ok: true, send: { outcome: "partial", posts: [{ sanityId: "social-aa-instagram", outcome: "failed", detail: "no" }] } }));
        render(<ReviewPage />);
        await press("Approva e pubblica…");
        await arm();
        await press("Sì, pubblica");
        expect((await screen.findAllByText(/^Consegna incompleta/)).some((el) => el.className.includes("notice"))).toBe(true);
    });

    it("promises a day, never an hour the approval does not send", async () => {
        serve([[row({ date: `${iso(3)}T18:30:00.000Z` })]]);
        render(<ReviewPage />);
        await screen.findByRole("heading", { name: "Varicocele" });
        expect(screen.queryByText(/\d\d:30/)).toBeNull();
        await press("Approva e pubblica…");
        await arm();
        await press("Sì, pubblica");
        expect(posts[0]).toMatchObject({ date: iso(3) });
    });

    it("says a post dated today goes out as soon as it is ready", async () => {
        serve([[row({ date: localToday() })]]);
        render(<ReviewPage />);
        await press("Approva e pubblica…");
        expect(screen.getByRole("heading", { name: "Esce al pubblico oggi, appena è pronto" })).toBeTruthy();
    });

    it("confirms a hand-off to Buffer too", async () => {
        serve([[row({ status: "Approved", sanitySync: "staged" })]]);
        render(<ReviewPage />);
        await press("Invia…");
        expect(posts).toEqual([]);
        await arm();
        await press("Sì, invia");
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

it("offers the Desk's standing instruction for editing and does not send it unchanged", async () => {
    serve([[]], undefined, [{ rowId: "d", title: "Clip", type: "clip-script", status: "Pending", priority: "Normal", due: null, correction: "Taglia a 40 secondi.", body: "x", videos: [], media: [], url: "" }]);
    render(<ReviewPage />);
    await press("Rimanda con una nota");
    const box = screen.getByLabelText(/La nota va a Ernesto/) as HTMLTextAreaElement;
    expect(box.value).toBe("Taglia a 40 secondi.");
    expect((screen.getByRole("button", { name: "Rimanda con la nota" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: "Taglia a 40 secondi. E i sottotitoli." } });
    await press("Rimanda con la nota");
    expect(posts[0]).toMatchObject({ rowId: "d", target: "desk", decision: "modify", comment: "Taglia a 40 secondi. E i sottotitoli." });
});

it("tells what happened in words and keeps the house's own markers for JJ", async () => {
    serve([[row()]]);
    render(<ReviewPage />);
    expect(await screen.findByText("ha controllato: pronto per JJ", { exact: false })).toBeTruthy();
    expect(screen.getByText("Note della casa")).toBeTruthy();
    expect(screen.getByText("[page-story:abc]")).toBeTruthy();
});

describe("the queue", () => {
    const draft = (n: number) => ({ rowId: `w${n}`, title: `Draft ${n}`, status: "Live", category: null, reviewDue: null, lastReviewed: null, liveUrl: null, url: "https://notion.so/w",
        proposals: [], patch: { id: "p", title: null, rationale: null, sources: [], operations: [], sanityDocId: "d" }, patchState: "awaiting-publish", draftId: "drafts.d" });
    const withSite = (website: unknown[], calendar: unknown[]) => vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
        if (init?.method === "POST") { posts.push(JSON.parse(String(init.body))); return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response; }
        return { ok: true, status: 200, headers: new Headers(), json: async () => ({ ...state(calendar), website }) } as Response;
    }));

    it("gives no place to a website draft that has no act left here, and still lets it be read", async () => {
        posts = [];
        withSite([draft(1), { ...draft(2), draftType: "treatment" }, draft(3), draft(4)], [row()]);
        render(<ReviewPage />);
        expect(await screen.findByRole("heading", { name: "Varicocele" })).toBeTruthy();
        expect(screen.getByText("1 di 1")).toBeTruthy();
        await press("Tutta la coda");
        expect(screen.getByRole("heading", { name: "In Sanity, da pubblicare in Studio" })).toBeTruthy();
        await press("Draft 2");
        expect(screen.getByText(/La bozza è già in Sanity/)).toBeTruthy();
        expect(screen.getByRole("link", { name: "Apri la bozza in Studio" }).getAttribute("href")).toBe(
            "https://ggomed.co.uk/studio/intent/edit/id=d;type=treatment",
        );
        await press("Tutta la coda");
        await press("Draft 1");
        expect(screen.getByRole("link", { name: "Apri Sanity Studio" }).getAttribute("href")).toBe("https://ggomed.co.uk/studio");
        expect(screen.getByText("ID bozza: drafts.d")).toBeTruthy();
        expect(posts).toEqual([]);
    });

    it("opens any post past the five, publishes that one, and keeps what happened in view", async () => {
        serve([Array.from({ length: 7 }, (_, i) => row({ rowId: `r${i}`, title: `Post ${i}`, date: iso(i + 1) }))]);
        render(<ReviewPage />);
        expect(await screen.findByText("1 di 5")).toBeTruthy();
        await press("Tutta la coda");
        expect(screen.getByRole("heading", { name: "Altre 2 in coda" })).toBeTruthy();
        await press(/^Post 6/);
        expect(screen.getByRole("heading", { name: "Post 6" })).toBeTruthy();
        expect(screen.getByText("Dalla coda")).toBeTruthy();
        await press("Approva e pubblica…");
        await arm();
        await press("Sì, pubblica");
        expect(posts).toEqual([expect.objectContaining({ rowId: "r6", decision: "approve", date: iso(7) })]);
        expect(await screen.findByText(/^Approvato alle/)).toBeTruthy();
    });

    it("raises the next when a Desk row is sent back, though it stays pending at the source", async () => {
        const clip = (i: number) => ({ rowId: `d${i}`, title: `Clip ${i}`, type: "clip-script", status: "Pending", priority: "Normal", due: null, correction: "", body: "x", videos: [], media: [], url: "" });
        serve([[]], undefined, Array.from({ length: 6 }, (_, i) => clip(i)));
        render(<ReviewPage />);
        expect(await screen.findByText("1 di 5")).toBeTruthy();
        await press("Rimanda con una nota");
        fireEvent.change(screen.getByLabelText(/La nota va a Ernesto/), { target: { value: "Rifai." } });
        await press("Rimanda con la nota");
        expect(await screen.findByText(/^Rimandato a Ernesto/)).toBeTruthy();
        expect(screen.getByText("Ancora 5")).toBeTruthy();
        await press(/Il prossimo: Clip 1/);
        expect(screen.getByText("1 di 5")).toBeTruthy();
        await press("Tutta la coda");
        expect(within(screen.getByRole("dialog")).getByRole("button", { name: /Clip 5/ })).toBeTruthy();
        expect(screen.getByRole("heading", { name: "Già decise" })).toBeTruthy();
    });
});

it("finds a held title in the full queue, ignoring case and accents, then opens it without deciding", async () => {
    const first = Array.from({ length: 5 }, (_, i) => row({ rowId: `first-${i}`, title: `Current post ${i}`, date: iso(2) }));
    serve([[...first, row({ rowId: "held", title: "Caffè dopo la visita", date: iso(9) })]]);
    render(<ReviewPage />);
    await press("Tutta la coda");
    const queue = within(screen.getByRole("dialog"));
    fireEvent.change(queue.getByRole("searchbox", { name: "Cerca per titolo" }), { target: { value: "zzzz" } });
    expect(queue.getByRole("status").textContent).toBe("Nessun elemento trovato.");
    fireEvent.change(queue.getByRole("searchbox", { name: "Cerca per titolo" }), { target: { value: "CAFFE visita" } });
    expect(queue.getByRole("status").textContent).toBe("Un elemento trovato.");
    expect(queue.queryByRole("button", { name: /Current post/ })).toBeNull();
    await press(/Caffè dopo la visita/);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "Caffè dopo la visita" })).toBeTruthy();
    expect(posts).toEqual([]);
});

it("offers search when only scheduled rows remain", async () => {
    serve([[row({ status: "Scheduled", title: "A reel next month" }), row({ rowId: "r2", status: "Scheduled", title: "Another item" })]]);
    render(<ReviewPage />);
    const queue = within(await screen.findByRole("region", { name: "Tutta la coda" }));
    fireEvent.change(queue.getByRole("searchbox", { name: "Cerca per titolo" }), { target: { value: "next month" } });
    expect(queue.getByRole("link", { name: "A reel next month" }).getAttribute("href")).toBe("https://notion.so/r1");
    expect(queue.queryByText("Another item")).toBeNull();
    expect(posts).toEqual([]);
});
