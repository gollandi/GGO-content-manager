import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import CommentsPage from "../app/comments/page";
import PostsPage from "../app/posts/page";
import QuestioniPage from "../app/questioni/page";
import ReviewPage from "../app/review/page";
import Sidebar from "../components/Sidebar";
import { canReach } from "../lib/auth/permissions";

const session = vi.hoisted(() => ({ role: "social" as string, status: "authenticated" as string }));
vi.mock("next/link", () => ({ default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => <a href={href} className={className}>{children}</a> }));
vi.mock("next/navigation", () => ({ usePathname: () => "/review" }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn(), useSession: () => ({ data: session.status === "loading" ? null : { user: { role: session.role, name: "Diletta" } }, status: session.status }) }));
vi.mock("../components/PipelineHealthPanel", () => ({ default: () => null }));

const reply = (body: unknown) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body }) as Response;
let posted: Record<string, unknown>[];
function serve(routes: Record<string, unknown>) {
    posted = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") { posted.push(JSON.parse(String(init.body))); return reply({ ok: true }); }
        return reply(routes[url.split("?")[0]] ?? {});
    }));
}
const press = async (name: string | RegExp) => { const b = await screen.findByRole("button", { name }); await act(async () => { fireEvent.click(b); }); };
const arm = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 750)); }); };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); session.role = "social"; session.status = "authenticated"; sessionStorage.clear(); window.history.replaceState(null, "", "/"); });

describe("the menu", () => {
    it("offers the social role only what it can reach, and nothing before the session is known", async () => {
        serve({ "/api/onboarding": { kind: "accepted" } });
        const { container } = render(<Sidebar />);
        await press("Altro");
        const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href")!);
        expect(hrefs).toEqual(expect.arrayContaining(["/review", "/posts", "/comments", "/briefs", "/performance", "/carico", "/website", "/guida"]));
        for (const href of hrefs) expect(canReach("social", href), href).toEqual({ ok: true });
        session.status = "loading";
        cleanup();
        const again = render(<Sidebar />);
        expect(again.container.querySelectorAll("nav button")).toHaveLength(0);
        expect([...again.container.querySelectorAll("nav a")].filter((a) => a.textContent !== "GGOMed")).toHaveLength(0);
    });
});

describe("a reply to a comment", () => {
    const rows = [{ rowId: "k1", status: "Pending", videoTitle: "Varicocele", videoUrl: null, author: "@mark", comment: "Why?", latestDraft: { n: 2, text: "Because." }, suggestions: [], ready: [], manual: null }];
    it("goes out only from the second, armed act", async () => {
        serve({ "/api/social/comments": { rows, mayApprove: true, unreadable: 0 } });
        render(<CommentsPage />);
        await press("Approva e pubblica…");
        expect(posted).toEqual([]);
        const sheet = screen.getByRole("dialog");
        expect(within(sheet).getByText("Because.")).toBeTruthy();
        const yes = within(sheet).getByRole("button", { name: "Sì, pubblica la bozza 2" }) as HTMLButtonElement;
        expect(yes.disabled).toBe(true);
        await arm();
        await press("Sì, pubblica la bozza 2");
        expect(posted).toEqual([{ rowId: "k1", act: "approve", draftSeen: 2 }]);
    });
    it("is never offered to who may not approve", async () => {
        serve({ "/api/social/comments": { rows, mayApprove: false, unreadable: 0 } });
        const { container } = render(<CommentsPage />);
        expect(await screen.findByRole("button", { name: "Bozza 2 pronta per JJ" })).toBeTruthy();
        expect(screen.queryByText(/pubblica…/)).toBeNull();
        expect(container.querySelector(".act-publish")).toBeNull();
    });
});

const sub = { id: "s3", title: "Controlli", contentType: "Static", channels: ["Instagram"], caption: "A calendar.", hashtags: "#x", date: null, createdAt: "2026-11-28T10:00:00Z", state: "filed", error: null, name: "Diletta", withdrawable: false, status: "Draft", notes: "[2026-11-30 10:00 · JJ · sent back] Togli i 40 anni.", unreadable: false, files: [] };

describe("a post JJ sent back", () => {
    it("is the first thing on the collaborator's page, with the way to answer it", async () => {
        serve({
            "/api/review-dashboard/state": { wall: [], desk: [], website: [], calendar: [], generatedAt: "2026-11-26T10:00:00.000Z" },
            "/api/social/submissions": { submissions: [sub] }, "/api/social/comments": { rows: [] },
        });
        const { container } = render(<ReviewPage />);
        expect(await screen.findByText("“Togli i 40 anni.”")).toBeTruthy();
        expect(screen.getByRole("link", { name: "Correggi e riproponi" }).getAttribute("href")).toBe("/posts?correggi=s3");
        expect(container.querySelector(".act-publish")).toBeNull();
    });
    it("opens the form with its words, asks for the files again and says what is missing", async () => {
        window.history.replaceState(null, "", "/posts?correggi=s3");
        serve({ "/api/social/submissions": { submissions: [sub] }, "/api/review-dashboard/state": { calendar: [{ title: "Busy", date: null }] } });
        render(<PostsPage />);
        expect(await screen.findByText("JJ dice: “Togli i 40 anni.”")).toBeTruthy();
        expect((screen.getByLabelText(/Testo, in inglese/) as HTMLTextAreaElement).value).toBe("A calendar.");
        await press("Riproponi a JJ");
        expect(posted).toEqual([]);
        const list = screen.getByRole("alert");
        expect(list.textContent).toContain("Un post immagine ha una sola immagine.");
        expect(list.textContent).toContain("nessun paziente è riconoscibile");
    });
});

it("calls no day free when the calendar cannot be read", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("review-dashboard") ? ({ ok: false, status: 503, json: async () => ({}) }) as Response : reply({ submissions: [] })));
    render(<PostsPage />);
    expect(await screen.findByLabelText("Un altro giorno")).toBeTruthy();
    expect(screen.queryByText("libero")).toBeNull();
});

it("a question is deleted only when chosen and then confirmed", async () => {
    session.role = "admin";
    serve({ "/api/house/state": { night: null, runs: { active: 0, failed: 0 }, pif: null, snapshot: null, ambrogioPending: null, errors: [] }, "/api/review-dashboard/state": { desk: [{ rowId: "q", title: "Domanda", type: "question", status: "Pending", priority: "Normal", due: null, correction: "", body: "", videos: [], media: [], url: "" }], generatedAt: "2026-11-26T10:00:00.000Z" } });
    render(<QuestioniPage />);
    await press(/Domanda/);
    await press("Altro…");
    await press(/^Elimina/);
    expect(posted).toEqual([]);
    expect((screen.getByRole("button", { name: "Sì, elimina" }) as HTMLButtonElement).disabled).toBe(true);
    await arm();
    await press("Sì, elimina");
    expect(posted).toEqual([expect.objectContaining({ rowId: "q", decision: "delete", target: "desk" })]);
});

it("drops the files chosen for another post when a correction starts", async () => {
    const revoke = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: revoke }));
    serve({ "/api/social/submissions": { submissions: [sub] }, "/api/review-dashboard/state": { calendar: [] } });
    const { container } = render(<PostsPage />);
    await screen.findByText("I tuoi post (1)");
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "other.png", { type: "image/png" })] } });
    expect(screen.getByText(/other\.png/)).toBeTruthy();
    await press("I tuoi post (1)");
    await press("Correggi e riproponi");
    expect(screen.queryByText(/other\.png/)).toBeNull();
    expect(revoke).toHaveBeenCalledWith("blob:x");
});

it("Aggiorna reads the collaborator's own posts again, also after a failed read", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
        if (url.startsWith("/api/social/submissions")) return ++reads === 1 ? ({ ok: false, status: 500, json: async () => ({}) }) as Response : reply({ submissions: [sub] });
        if (url.startsWith("/api/social/comments")) return reply({ rows: [] });
        return reply({ wall: [], desk: [], website: [], calendar: [], generatedAt: "2026-11-26T10:00:00.000Z" });
    }));
    render(<ReviewPage />);
    expect(await screen.findByText("Non riesco a leggere i tuoi post adesso.")).toBeTruthy();
    await press("Aggiorna");
    expect(await screen.findByRole("heading", { name: "JJ ti ha rimandato un post" })).toBeTruthy();
});

it("JJ reads the proposed posts and is not offered what only the collaborator may do", async () => {
    session.role = "admin";
    serve({ "/api/social/submissions": { submissions: [{ ...sub, withdrawable: true }] } });
    const { container } = render(<PostsPage />);
    expect(await screen.findByRole("heading", { name: "Post proposti" })).toBeTruthy();
    expect(await screen.findByText("Controlli")).toBeTruthy();
    expect(container.querySelector('input[type="file"]')).toBeNull();
    for (const name of [/Correggi e riproponi/, /Ritira/, /Manda a JJ/]) expect(screen.queryByRole("button", { name })).toBeNull();
});
