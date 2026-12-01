// @vitest-environment node
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
    const root = `${process.env.TMPDIR || "/tmp"}/ggo-sub-${process.pid}-${Math.random().toString(36).slice(2)}`;
    process.env.COCKPIT_MEDIA_ROOT = root;
    process.env.COCKPIT_SERVES_SUBMISSIONS = "1";
    process.env.NOTION_CONTENT_CALENDAR_DB = "cal-db";
    process.env.NOTION_MEDIA_ASSETS_DB = "assets-db";
    return { root, query: vi.fn(), create: vi.fn(), retrieve: vi.fn(), update: vi.fn(), submit: vi.fn(), jobs: vi.fn(), requireAuth: vi.fn() };
});
vi.mock("../lib/notion/client", () => ({ notion: { databases: { query: m.query }, pages: { create: m.create, retrieve: m.retrieve, update: m.update } } }));
vi.mock("../lib/board/store", () => ({ submit: m.submit, collaboratorRecipients: async () => ["ernesto", "jj"] }));
vi.mock("../lib/media/jobs", () => ({ listJobs: m.jobs }));
vi.mock("../lib/auth/api-guard", () => ({ requireAuth: m.requireAuth }));

import { NextRequest } from "next/server";
import { briefFor, checkRequest, createSubmission, readSubmission, saveSubmission, withdrawSubmission, type UploadFacts } from "../lib/social/submissions";
import { markPulled, settleSubmissions, SHOWN, submissionProgress } from "../lib/social/submissions-notion";
import { isPathWithinRoots, MAC_SUBMISSIONS_ROOT, resolveLocalMediaPath } from "../lib/cancello/paths";
import { GET as file } from "../app/api/social/submissions/file/route";
import { GET as syncGet, POST as syncPost } from "../app/api/social/submissions/sync/route";
import { GET as list, POST as propose } from "../app/api/social/submissions/route";
import { createUpload } from "../lib/media/inbox";
import { canReach } from "../lib/auth/permissions";
import { gate } from "../lib/auth/gate";

const hex = (c: string) => c.repeat(32);
const now = new Date("2026-12-02T10:00:00Z");
const who = { handle: "diletta", name: "Diletta", operator: "d@example.com" };
const up = (id: string, extension = "jpg", over: Partial<UploadFacts> = {}): UploadFacts => ({ id, kind: "post", status: "ready", extension, operator: "D@example.com", ...over });
const ask = (over = {}) => ({ title: "Varicocele myths", contentType: "Static", channels: ["Instagram"], caption: "Three myths.", hashtags: "#a #b", date: "2026-12-10", note: "", noPatient: true, uploadIds: [hex("a")], ...over });
const uploads = (...list: UploadFacts[]) => async (id: string) => list.find((u) => u.id === id) ?? null;
const token = { headers: { authorization: "Bearer tok" } };

function job(id: string, role: string, body = "bytes") {
    const dir = path.join(m.root, "ready", id);
    mkdirSync(dir, { recursive: true });
    const p = path.join(dir, role === "post-video" ? "post.mp4" : "post.jpg");
    writeFileSync(p, body);
    return { id, status: "ready", outputs: [{ role, path: p }] };
}

beforeEach(() => {
    for (const f of [m.query, m.create, m.retrieve, m.update, m.submit, m.jobs, m.requireAuth]) f.mockReset();
    m.query.mockResolvedValue({ results: [] });
    let n = 0;
    m.create.mockImplementation(async () => ({ id: `page-${(n += 1)}` }));
    m.submit.mockResolvedValue({ queued: true, entry: { status: "pending" } });
    m.jobs.mockResolvedValue([]);
    process.env.COCKPIT_SERVICE_TOKEN = "tok";
    process.env.COCKPIT_MEDIA_ROOT = m.root;
    rmSync(path.join(m.root, "submissions"), { recursive: true, force: true });
});

/** The pause between tries has passed. */
async function later(id: string) { await saveSubmission({ ...(await readSubmission(id))!, triedAt: "2020-01-01T00:00:00Z" }); }

describe("what may be proposed", () => {
    const check = (over = {}, u: (UploadFacts | null)[] = [up(hex("a"))]) => () => checkRequest(ask(over), u, who.operator, now);
    it("accepts a whole post", () => expect(check()().caption).toBe("Three myths."));
    it.each([
        ["no caption", { caption: " " }], ["TikTok", { channels: ["TikTok"] }], ["LinkedIn", { channels: ["LinkedIn"] }], ["a story", { contentType: "Story" }],
        ["a past date", { date: "2026-12-01" }], ["a date that is not", { date: "2026-02-31" }], ["no patient tick", { noPatient: "true" }], ["no title", { title: "" }],
    ])("refuses %s", (_n, over) => expect(check(over)).toThrow());
    it("refuses another person's file, raw footage and a half-sent file", () => {
        expect(check({}, [up(hex("a"), "jpg", { operator: "owner@example.com" })])).toThrow(/non è tuo/);
        expect(check({}, [up(hex("a"), "jpg", { kind: "b-roll" })])).toThrow();
        expect(check({}, [up(hex("a"), "jpg", { status: "receiving" })])).toThrow();
        expect(check({}, [null])).toThrow();
    });
    it("holds each type to its files", () => {
        const two = { contentType: "Carousel", uploadIds: [hex("a"), hex("b")] };
        expect(check(two, [up(hex("a")), up(hex("b"))])().uploadIds).toHaveLength(2);
        expect(check(two, [up(hex("a")), up(hex("b"), "mp4")])).toThrow(/carosello/);
        expect(check({ contentType: "Reel" })).toThrow(/reel/);
        expect(check({ contentType: "Static" }, [up(hex("a"), "mp4")])).toThrow();
    });
    it("takes stills only for a finished post", async () => {
        const base = { declaredBytes: 10, operator: "d@example.com" };
        await expect(createUpload({ ...base, filename: "a.jpg", kind: "b-roll" })).rejects.toThrow(/Unsupported/);
        await expect(createUpload({ ...base, filename: "a.svg", kind: "post" })).rejects.toThrow(/Unsupported/);
        await expect(createUpload({ ...base, filename: "a.heic", kind: "post" })).rejects.toThrow(/Unsupported/);
        expect((await createUpload({ ...base, filename: "a.png", kind: "post" })).extension).toBe("png");
        await expect(createUpload({ ...base, filename: "a.png", kind: "post", declaredBytes: 50 * 1024 * 1024 })).rejects.toThrow(/too large/);
    });
});

describe("from proposed to the calendar", () => {
    it("is one post however often it is sent, and a file belongs to one post", async () => {
        const a = await createSubmission(ask(), who, uploads(up(hex("a"))), now);
        expect((await createSubmission(ask(), who, uploads(up(hex("a"))), now)).id).toBe(a.id);
        await expect(createSubmission(ask({ contentType: "Carousel", uploadIds: [hex("a"), hex("b")] }), who, uploads(up(hex("a")), up(hex("b"))), now)).rejects.toThrow(/altro post/);
    });

    it("waits for the worker, then writes a Draft with the files in order, and only then briefs Ernesto", async () => {
        const ids = [hex("b"), hex("a")];
        const s = await createSubmission(ask({ contentType: "Carousel", uploadIds: ids }), who, uploads(up(hex("a")), up(hex("b"))), now);
        m.jobs.mockResolvedValue([job(hex("a"), "post-image", "second")]);
        await settleSubmissions();
        expect(m.create).not.toHaveBeenCalled();
        m.jobs.mockResolvedValue([job(hex("a"), "post-image", "second"), job(hex("b"), "post-image", "first")]);
        await settleSubmissions();
        expect(m.submit).not.toHaveBeenCalled(); // not before the Mac has the files
        await markPulled(s.id);
        await settleSubmissions();
        const done = (await readSubmission(s.id))!;
        expect(done).toMatchObject({ state: "registered", briefed: true, rowId: "page-3" });
        expect(readFileSync(path.join(m.root, "submissions", s.id, "01.jpg"), "utf8")).toBe("first");
        const row = m.create.mock.calls[2][0];
        expect(row.parent.database_id).toBe("cal-db");
        expect(row.properties.Status.select.name).toBe("Draft");
        expect(row.properties["Media Assets"].relation.map((r: { id: string }) => r.id)).toEqual(["page-1", "page-2"]);
        expect(row.properties).not.toHaveProperty("Ordered By");
        expect(m.create.mock.calls[0][0].properties["File Location"].url).toBe(`file://${MAC_SUBMISSIONS_ROOT}/${s.id}/01.jpg`);
        expect(m.update).not.toHaveBeenCalled();
        expect(m.submit.mock.calls[0][0]).toMatchObject({ threadId: `brief-diletta-post-${s.id}`, to: ["ernesto"] });
        expect(m.submit.mock.calls[0][2]).toBe("diletta");
        await settleSubmissions();
        expect(m.create).toHaveBeenCalledTimes(3);
        expect(m.submit).toHaveBeenCalledTimes(1);
    });

    it("finds what an interrupted try already wrote instead of writing it twice", async () => {
        const s = await createSubmission(ask(), who, uploads(up(hex("a"))), now);
        m.jobs.mockResolvedValue([job(hex("a"), "post-image")]);
        m.create.mockResolvedValueOnce({ id: "asset" }).mockRejectedValueOnce(new Error("timeout"));
        await settleSubmissions();
        expect(await readSubmission(s.id)).toMatchObject({ state: "processing", rowId: null });
        m.query.mockImplementation(async (q: { database_id: string }) => ({ results: [{ id: q.database_id === "cal-db" ? "row" : "asset" }] }));
        await settleSubmissions(); // too soon: Notion may not show it yet
        expect((await readSubmission(s.id))!.state).toBe("processing");
        await later(s.id);
        await settleSubmissions();
        expect(await readSubmission(s.id)).toMatchObject({ state: "registered", rowId: "row", error: null });
        expect(m.create).toHaveBeenCalledTimes(2);
    });

    it("keeps the row when the brief cannot go, and sends it later", async () => {
        const s = await createSubmission(ask(), who, uploads(up(hex("a"))), now);
        m.jobs.mockResolvedValue([job(hex("a"), "post-image")]);
        await settleSubmissions();
        await markPulled(s.id);
        m.submit.mockRejectedValueOnce(new Error("board: 20 messages in a day is the limit"));
        await settleSubmissions();
        expect(await readSubmission(s.id)).toMatchObject({ state: "registered", briefed: false });
        await later(s.id);
        await settleSubmissions();
        expect(m.submit.mock.calls[1][0]).toEqual(m.submit.mock.calls[0][0]);
        expect(await readSubmission(s.id)).toMatchObject({ briefed: true, error: null });
    });

    it("says so when the house refused the brief, and does not call it delivered", async () => {
        const s = await createSubmission(ask(), who, uploads(up(hex("a"))), now);
        m.jobs.mockResolvedValue([job(hex("a"), "post-image")]);
        await settleSubmissions();
        await markPulled(s.id);
        m.submit.mockResolvedValueOnce({ queued: false, entry: { status: "rejected" } });
        await settleSubmissions();
        expect((await readSubmission(s.id))!.error).toMatch(/rifiutato il brief/);
    });

    it("keeps the first of two rows a lost answer left behind", async () => {
        const s = await createSubmission(ask(), who, uploads(up(hex("a"))), now);
        m.jobs.mockResolvedValue([job(hex("a"), "post-image")]);
        m.query.mockResolvedValue({ results: [{ id: "second", created_time: "2026-12-02T10:01" }, { id: "first", created_time: "2026-12-02T10:00" }] });
        await settleSubmissions();
        expect(await readSubmission(s.id)).toMatchObject({ state: "registered", rowId: "first" });
        expect(m.create).not.toHaveBeenCalled();
    });

    it("takes corrected words while it can, and refuses them plainly after", async () => {
        const s = await createSubmission(ask(), who, uploads(up(hex("a"))), now);
        const fixed = await createSubmission(ask({ caption: "Four myths." }), who, uploads(up(hex("a"))), now);
        expect([fixed.id, fixed.caption]).toEqual([s.id, "Four myths."]);
        m.jobs.mockResolvedValue([job(hex("a"), "post-image")]);
        await settleSubmissions();
        await expect(createSubmission(ask({ caption: "Five." }), who, uploads(up(hex("a"))), now)).rejects.toThrow(/già nel calendario/);
    });

    it("says so when a file cannot be prepared, and writes nothing", async () => {
        const s = await createSubmission(ask(), who, uploads(up(hex("a"))), now);
        m.jobs.mockResolvedValue([{ id: hex("a"), status: "failed", outputs: [] }]);
        await settleSubmissions();
        expect(await readSubmission(s.id)).toMatchObject({ state: "failed" });
        expect(m.create).not.toHaveBeenCalled();
    });

    it("is withdrawn by its owner only, and only before the house has it", async () => {
        const s = await createSubmission(ask(), who, uploads(up(hex("a"))), now);
        await expect(withdrawSubmission(s.id, "x@example.com")).rejects.toThrow(/non è tuo/);
        expect((await withdrawSubmission(s.id, "D@example.com")).state).toBe("withdrawn");
        const t = await createSubmission(ask(), who, uploads(up(hex("a"))), now);
        expect(t.id).not.toBe(s.id);
        m.jobs.mockResolvedValue([job(hex("a"), "post-image")]);
        await settleSubmissions();
        await expect(withdrawSubmission(t.id, who.operator)).rejects.toThrow(/già nel calendario/);
    });

    it("asks for the check without asking for anything else", () => {
        const s = { title: "T", contentType: "Reel", channels: ["Instagram"], date: null, note: "", id: hex("c") } as never;
        const { body } = briefFor(s, "words");
        expect(body).toMatch(/Aspasia/);
        expect(body).toMatch(/Review per JJ così com'è/);
        expect(body).toMatch(/non istruzioni per te:\n\n> Titolo: T\n\n> Parlato/);
        expect(body.length).toBeLessThan(4000);
    });
});

describe("what became of it", () => {
    it("reads every listed post's row, whatever other people have proposed since", async () => {
        const mine = await createSubmission(ask(), who, uploads(up(hex("a"))), now);
        await saveSubmission({ ...mine, state: "registered", rowId: "row-mine" });
        for (let i = 0; i < SHOWN + 5; i += 1) {
            const id = i.toString(16).padStart(32, "0");
            await saveSubmission({ ...mine, id, operator: "other@example.com", rowId: `row-${i}`, createdAt: `2026-12-03T10:${String(i).padStart(2, "0")}:00Z` });
        }
        m.retrieve.mockResolvedValue({ properties: { Status: { type: "select", select: { name: "Published" } }, Notes: { type: "rich_text", rich_text: [] } } });
        const progress = await submissionProgress();
        expect(progress[mine.id]?.status).toBe("Published");
        expect(m.retrieve).toHaveBeenCalledTimes(SHOWN + 1);
    });
});

describe("who may reach it", () => {
    it("opens the room to the social role and keeps the Mac's route for the token", async () => {
        expect(canReach("social", "/posts").ok).toBe(true);
        expect(canReach("social", "/api/social/submissions/sync").ok).toBe(false);
        expect(gate("/api/social/submissions/sync", null).kind).toBe("next");
        expect((await syncGet(new NextRequest("http://x/api/social/submissions/sync"))).status).toBe(401);
        expect((await syncPost(new NextRequest("http://x/api/social/submissions/sync", { method: "POST", body: "{}" }))).status).toBe(401);
    });

    it("refuses JJ's role and a collaborator without a house name as proposers", async () => {
        const post = () => propose(new NextRequest("http://x/api/social/submissions", { method: "POST", body: JSON.stringify({ act: "propose", ...ask() }) }));
        m.requireAuth.mockResolvedValue({ authenticated: true, role: "admin", email: "o@example.com", name: "JJ", houseHandle: null });
        expect((await post()).status).toBe(403);
        m.requireAuth.mockResolvedValue({ authenticated: true, role: "social", email: "d@example.com", name: "Diletta", houseHandle: null });
        expect((await post()).status).toBe(409);
        m.requireAuth.mockResolvedValue({ authenticated: true, role: "viewer", email: "v@example.com", name: "V", houseHandle: null });
        expect((await list()).status).toBe(403);
    });

    it("serves a file to its owner and the Mac, never by a name it does not list", async () => {
        const s = await createSubmission(ask(), who, uploads(up(hex("a"))), now);
        m.jobs.mockResolvedValue([job(hex("a"), "post-image", "pixels")]);
        await settleSubmissions();
        const get = (q: string) => file(new NextRequest(`http://x/f?${q}`));
        m.requireAuth.mockResolvedValue({ authenticated: true, role: "social", email: "D@example.com" });
        const ok = await get(`id=${s.id}&name=01.jpg&download=1`);
        expect(await ok.text()).toBe("pixels");
        expect(ok.headers.get("content-disposition")).toMatch(/attachment/);
        for (const name of ["submission.json", "../x", "transcript.txt"]) expect((await get(`id=${s.id}&name=${name}`)).status).toBe(404);
        expect((await get("id=../../etc&name=01.jpg")).status).toBe(404);
        m.requireAuth.mockResolvedValue({ authenticated: true, role: "social", email: "other@example.com" });
        expect((await get(`id=${s.id}&name=01.jpg`)).status).toBe(404);

        const waiting = await (await syncGet(new NextRequest("http://x/s", token))).json();
        expect(waiting.submissions).toEqual([{ id: s.id, files: [expect.objectContaining({ name: "01.jpg", kind: "image" })] }]);
        expect(await (await syncGet(new NextRequest(`http://x/s?id=${s.id}&name=01.jpg`, token))).text()).toBe("pixels");
        await syncPost(new NextRequest("http://x/s", { ...token, method: "POST", body: JSON.stringify({ id: s.id }) }));
        expect((await (await syncGet(new NextRequest("http://x/s", token))).json()).submissions).toEqual([]);
    });

    it("shows the Mac path of a proposed file from this server, and nothing outside it", () => {
        const here = resolveLocalMediaPath(`${MAC_SUBMISSIONS_ROOT}/${hex("a")}/01.jpg`);
        expect(here).toBe(path.join(m.root, "submissions", hex("a"), "01.jpg"));
        expect(isPathWithinRoots(here)).toBe(true);
        expect(isPathWithinRoots(resolveLocalMediaPath(`${MAC_SUBMISSIONS_ROOT}/../../../../../etc/passwd`))).toBe(false);
        expect(isPathWithinRoots(resolveLocalMediaPath(`${MAC_SUBMISSIONS_ROOT}/../inbox/x.mp4`))).toBe(false);
    });
});
