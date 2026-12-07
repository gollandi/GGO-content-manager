import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import PostsPage from "../app/posts/page";
import Sidebar from "../components/Sidebar";

const { session, signOut } = vi.hoisted(() => ({
    session: { email: "social@example.test", role: "social" },
    signOut: vi.fn(),
}));
vi.mock("next-auth/react", () => ({
    useSession: () => ({ status: "authenticated", data: { user: { ...session } } }), signOut,
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/posts" }));
vi.mock("next/link", () => ({
    default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

const returned = {
    id: "returned", title: "Returned test post", contentType: "Static", channels: ["Instagram"],
    caption: "First draft.", hashtags: "", date: null, createdAt: "2026-11-28T10:00:00Z",
    state: "registered", error: null, name: "Test author", withdrawable: false, status: "Draft",
    notes: "[2026-11-30 10:00 · JJ · sent back] Change the caption.", unreadable: false, files: [],
};

const field = (name: RegExp | string) => screen.getByLabelText<HTMLInputElement | HTMLTextAreaElement>(name);
const title = () => field(/Titolo interno/);
const caption = () => field(/Testo, in inglese/);
const enter = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });

beforeEach(() => {
    window.history.replaceState(null, "", "/posts");
    vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
        if (options?.method === "POST") throw new Error("The draft tests must do no writes");
        const data = url === "/api/social/submissions" ? { submissions: [returned] } : { calendar: [] };
        return { ok: true, json: async () => data };
    }));
});

afterEach(() => {
    cleanup();
    sessionStorage.clear();
    session.email = "social@example.test";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("a social proposal in progress", () => {
    it("restores typed fields in the same tab and asks for files and privacy confirmation again", async () => {
        const view = render(<PostsPage />);
        await screen.findByLabelText(/Titolo interno/);
        fireEvent.click(screen.getByRole("radio", { name: "Reel" }));
        enter(title(), "Draft reel");
        enter(caption(), "A caption in progress.");
        enter(field("Hashtag"), "#reel");
        enter(field("Un altro giorno"), "2026-12-15");
        enter(field(/Nota per JJ/), "Please check the ending.");
        fireEvent.click(screen.getByRole("checkbox", { name: "Instagram" }));
        fireEvent.click(screen.getByRole("checkbox", { name: "Facebook" }));
        const file = new File(["demo"], "local-only.mp4", { type: "video/mp4" });
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:local-only");
        fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file] } });
        fireEvent.click(screen.getByRole("checkbox", { name: /Nessun paziente/ }));
        expect(screen.getByRole("button", { name: "Togli local-only.mp4" })).toBeTruthy();

        view.unmount();
        expect(JSON.stringify(Object.values(sessionStorage))).not.toContain("local-only");
        render(<PostsPage />);
        await screen.findByLabelText(/Titolo interno/);

        expect(title().value).toBe("Draft reel");
        expect(caption().value).toBe("A caption in progress.");
        expect(field("Hashtag").value).toBe("#reel");
        expect(field("Un altro giorno").value).toBe("2026-12-15");
        expect(field(/Nota per JJ/).value).toBe("Please check the ending.");
        expect(screen.getByRole<HTMLInputElement>("radio", { name: "Reel" }).checked).toBe(true);
        expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Instagram" }).checked).toBe(false);
        expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Facebook" }).checked).toBe(true);
        expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /Nessun paziente/ }).checked).toBe(false);
        expect(screen.queryByRole("button", { name: "Togli local-only.mp4" })).toBeNull();
        expect(screen.getByText(/Seleziona di nuovo i file/)).toBeTruthy();
    });

    it("keeps a returned correction separate from a new proposal and resumes it through Proponi", async () => {
        const newView = render(<PostsPage />);
        await screen.findByLabelText(/Titolo interno/);
        enter(title(), "Unrelated new post");
        newView.unmount();

        window.history.replaceState(null, "", "/posts?correggi=returned");
        const correctionView = render(<PostsPage />);
        await screen.findByRole("heading", { name: "Correggi e riproponi" });
        enter(caption(), "Updated wording for the returned post.");
        correctionView.unmount();

        window.history.replaceState(null, "", "/posts");
        render(<PostsPage />);
        await screen.findByRole("heading", { name: "Correggi e riproponi" });
        expect(caption().value).toBe("Updated wording for the returned post.");
        fireEvent.click(screen.getByRole("button", { name: "Nuovo post" }));
        expect(title().value).toBe("Unrelated new post");
    });

    it("does not hand the prior collaborator's draft to a different account", async () => {
        const view = render(<PostsPage />);
        await screen.findByLabelText(/Titolo interno/);
        enter(title(), "Original account only");
        view.unmount();

        session.email = "different@example.test";
        render(<PostsPage />);
        await screen.findByLabelText(/Titolo interno/);
        expect(title().value).toBe("");
    });
});


it.each(["request", "row"])("keeps the active correction when the %s cannot be read and restores it after retry", async (failure) => {
    window.history.replaceState(null, "", "/posts?correggi=returned");
    const view = render(<PostsPage />);
    await screen.findByRole("heading", { name: "Correggi e riproponi" });
    enter(caption(), "Keep this work while the source recovers.");
    view.unmount();

    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
        if (url !== "/api/social/submissions") return { ok: true, json: async () => ({ calendar: [] }) };
        if (++calls === 1) {
            if (failure === "request") return { ok: false, json: async () => ({ error: "Fonte non disponibile" }) };
            return { ok: true, json: async () => ({ submissions: [{ ...returned, unreadable: true }] }) };
        }
        return { ok: true, json: async () => ({ submissions: [returned] }) };
    }));
    render(<PostsPage />);
    await screen.findByText(/Riprova per riaprire la correzione/);
    expect(screen.queryByLabelText(/Titolo interno/)).toBeNull();
    expect(window.location.search).toBe("?correggi=returned");
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await screen.findByRole("heading", { name: "Correggi e riproponi" });
    expect(caption().value).toBe("Keep this work while the source recovers.");
});

it("lets the collaborator choose a new proposal when the requested correction has gone", async () => {
    window.history.replaceState(null, "", "/posts?correggi=missing");
    render(<PostsPage />);
    await screen.findByText(/Non trovo una correzione aperta tra le proposte recenti/);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Nuovo post" })); });
    expect(window.location.search).toBe("");
    expect(title().value).toBe("");
});

it("discards only the active draft after explicit confirmation", async () => {
    const view = render(<PostsPage />);
    await screen.findByLabelText(/Titolo interno/);
    enter(title(), "An independent unsubmitted proposal");
    view.unmount();

    window.history.replaceState(null, "", "/posts?correggi=returned");
    const correctionView = render(<PostsPage />);
    await screen.findByRole("heading", { name: "Correggi e riproponi" });
    enter(caption(), "An unsent correction.");
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal("confirm", confirm);
    const discard = screen.getByRole("button", { name: "Scarta bozza" });
    fireEvent.click(discard);
    expect(caption().value).toBe("An unsent correction.");
    fireEvent.click(discard);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(caption().value).toBe("First draft.");
    correctionView.unmount();

    render(<PostsPage />);
    await screen.findByRole("heading", { name: "Correggi e riproponi" });
    expect(caption().value).toBe("First draft.");
    fireEvent.click(screen.getByRole("button", { name: "Nuovo post" }));
    expect(title().value).toBe("An independent unsubmitted proposal");
});

it("clears only local composer drafts from the current browser tab before signing out", async () => {
    sessionStorage.setItem("ggo:post-draft:v1:social@example.test:new", "draft text");
    sessionStorage.setItem("ggo:post-draft:v1:social@example.test:correction:returned", "correction text");
    sessionStorage.setItem("ggo:post-draft:v1:social@example.test:active", "returned");
    sessionStorage.setItem("ggo:post-draft:v1:another@example.test:new", "another previous login");
    sessionStorage.setItem("house-awaiting-v2", "unrelated session value");
    localStorage.setItem("unrelated-preference", "untouched");
    try {
        signOut.mockImplementationOnce(() => {
            expect(sessionStorage.length).toBe(1);
            expect(sessionStorage.getItem("house-awaiting-v2")).toBe("unrelated session value");
            expect(localStorage.getItem("unrelated-preference")).toBe("untouched");
        });
        render(<Sidebar />);
        fireEvent.click(await screen.findByRole("button", { name: "Altro" }));
        fireEvent.click(await screen.findByRole("button", { name: "Esci" }));
        expect(signOut).toHaveBeenCalledWith({ callbackUrl: "/login" });
    } finally {
        localStorage.removeItem("unrelated-preference");
    }
});

it("can start a new proposal during a failed correction read and resume the correction later", async () => {
    window.history.replaceState(null, "", "/posts?correggi=returned");
    const original = render(<PostsPage />);
    await screen.findByRole("heading", { name: "Correggi e riproponi" });
    enter(caption(), "Keep the correction when opening a fresh proposal.");
    original.unmount();

    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/social/submissions"
        ? { ok: false, json: async () => ({ error: "Fonte non disponibile" }) }
        : { ok: true, json: async () => ({ calendar: [] }) }));
    const recovery = render(<PostsPage />);
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Nuovo post" }));
    expect(window.location.search).toBe("");
    expect(title().value).toBe("");
    recovery.unmount();

    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
        ok: true,
        json: async () => url === "/api/social/submissions" ? { submissions: [returned] } : { calendar: [] },
    })));
    window.history.replaceState(null, "", "/posts?correggi=returned");
    render(<PostsPage />);
    await screen.findByRole("heading", { name: "Correggi e riproponi" });
    expect(caption().value).toBe("Keep the correction when opening a fresh proposal.");
});
