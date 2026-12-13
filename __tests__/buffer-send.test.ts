// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const { recordSendOrder, withdrawSendOrder } = vi.hoisted(() => ({ recordSendOrder: vi.fn(), withdrawSendOrder: vi.fn() }));
vi.mock("../lib/cancello/send-orders", () => ({
    recordSendOrder, withdrawSendOrder, sendOrderIds: () => new Set<string>(), sendOrderKey: (id: string) => id.replace(/-/g, "").toLowerCase(),
}));
vi.mock("../lib/notion/client", () => ({ notion: { pages: {}, databases: {} } }));
vi.mock("../lib/sanity/write-client", () => ({
    fetchByIds: vi.fn(), patchDraft: vi.fn(), patchDraftIfRevision: vi.fn(),
}));
vi.mock("../lib/sanity/social-publish", () => ({ publishSocialPost: vi.fn() }));

import {
    alreadySent, calendarFactsFromPage, liveDeps, pickIntent, rowChangedState, sendRow, settlePost, sweepOrderedRows,
    type CalendarRowFacts, type SendDeps, type SiteResult, type SocialDoc,
} from "../lib/cancello/buffer-send";

const NOW = new Date("2026-09-26T12:00:00Z");
const FUTURE = "2026-09-29T00:00:00.000Z";
const PAST = "2026-09-26T00:00:00.000Z";

function row(over: Partial<CalendarRowFacts> = {}): CalendarRowFacts {
    return {
        rowId: "row-1", title: "Carousel", status: "Approved", orderedBy: "Team",
        platforms: ["Instagram", "Facebook"],
        sanityIds: ["social-row-1-instagram-carousel", "social-row-1-facebook-carousel"],
        topicIds: ["topic-1"], ...over,
    };
}

function draft(id: string, over: Partial<SocialDoc> = {}): SocialDoc {
    return { _id: `drafts.${id}`, _rev: `rev-${id}`, status: "draft", scheduledFor: FUTURE, buffer: null, ...over };
}

function harness(facts: CalendarRowFacts, docs: SocialDoc[], site: (id: string) => SiteResult = () => ({
    kind: "ok", payload: { status: "scheduled", postId: "buf-1", shareMode: "customScheduled", dueAt: FUTURE },
})) {
    const calls = {
        lock: [] as string[], site: [] as { id: string; action: string }[],
        writeBack: [] as { id: string; set: Record<string, unknown> }[],
        rowStatus: [] as string[], topics: [] as string[], publish: [] as string[],
    };
    const deps: SendDeps = {
        getRow: async () => facts,
        fetchDocs: async () => docs,
        lock: async (id) => { calls.lock.push(id); return {}; },
        writeBack: async (id, set) => { calls.writeBack.push({ id, set }); return {}; },
        postToSite: async (id, action) => { calls.site.push({ id, action }); return site(id); },
        setRowStatus: async (_rowId, status) => { calls.rowStatus.push(status); return {}; },
        publish: async (id) => { calls.publish.push(id); return {}; },
        getTopicStatus: async () => "Approved",
        setTopicStatus: async (id, status) => { calls.topics.push(`${id}:${status}`); return {}; },
        now: () => NOW,
    };
    return { deps, calls };
}

describe("Buffer hand-off", () => {
    it("sends one selected Meta destination after staging, not both", async () => {
        const id = "social-row-1-facebook-carousel";
        const { deps, calls } = harness(row({ platforms: ["Facebook"], sanityIds: [id] }), [draft(id)]);
        deps.metaDestinations = () => ["Facebook"];
        expect((await sendRow("row-1", deps)).outcome).toBe("handed-off");
        expect(calls.site).toEqual([{ id, action: "queue" }]);
    });

    it("holds both sends on stale staging or when the approved Meta pair is incomplete", async () => {
        const stale = row({ platforms: ["Instagram"] });
        const left = harness(stale, stale.sanityIds.map((id) => draft(id)));
        const incomplete = row({ sanityIds: [stale.sanityIds[0]] });
        const right = harness(incomplete, incomplete.sanityIds.map((id) => draft(id)));
        right.deps.metaDestinations = () => ["Instagram", "Facebook"];
        for (const { deps, calls } of [left, right]) {
            expect((await sendRow("row-1", deps)).outcome).toBe("partial");
            expect(calls.lock).toEqual([]);
            expect(calls.site).toEqual([]);
            expect(calls.rowStatus).toEqual([]);
        }
    });

    it("defers an unselected LinkedIn post and sends a saved approval choice after staging", async () => {
        const id = "social-row-1-linkedin-post";
        const facts = row({ sanityIds: [id], platforms: ["LinkedIn"] });
        const { deps, calls } = harness(facts, [draft(id)]);
        const postToSite = vi.spyOn(deps, "postToSite");
        expect((await sendRow("row-1", deps)).posts[0]).toMatchObject({ outcome: "deferred" });
        expect(calls.lock).toHaveLength(0);
        expect(postToSite).not.toHaveBeenCalled();

        deps.linkedinDestination = () => "personal";
        expect((await sendRow("row-1", deps)).outcome).toBe("handed-off");
        expect(postToSite).toHaveBeenCalledWith(id, "queue", "personal");
    });

    it("queues future posts, writes the Buffer fields back, and closes row and topic", async () => {
        const facts = row();
        const { deps, calls } = harness(facts, facts.sanityIds.map((id) => draft(id)));

        const result = await sendRow("row-1", deps);

        expect(result.outcome).toBe("handed-off");
        expect(calls.site).toEqual(facts.sanityIds.map((id) => ({ id, action: "queue" })));
        expect(calls.lock).toEqual(facts.sanityIds.map((id) => `drafts.${id}`));
        expect(calls.writeBack[0].set).toEqual(expect.objectContaining({
            "buffer.status": "scheduled", "buffer.postId": "buf-1", "buffer.dueAt": FUTURE,
        }));
        expect(calls.rowStatus).toEqual(["Scheduled"]);
        expect(calls.topics).toEqual(["topic-1:Done"]);
    });

    it("publishes each post in Studio once Buffer has it, whatever Buffer's own delivery state", async () => {
        const facts = row();
        const { deps, calls } = harness(facts, facts.sanityIds.map((id) => draft(id)));

        await sendRow("row-1", deps);

        expect(calls.writeBack.every((w) => w.set.status === "published")).toBe(true);
        expect(calls.writeBack[0].set["buffer.status"]).toBe("scheduled");
        expect(calls.publish).toEqual(facts.sanityIds);
    });

    it("a Studio publish that fails does not undo or repeat the hand-off; it is reported", async () => {
        const facts = row();
        const { deps, calls } = harness(facts, facts.sanityIds.map((id) => draft(id)));
        deps.publish = async () => { throw new Error("token lacks publish"); };

        const result = await sendRow("row-1", deps);

        expect(result.outcome).toBe("handed-off");
        expect(calls.site).toHaveLength(2);
        expect(result.posts[0].detail).toMatch(/not published in Studio: token lacks publish/);
    });

    it("publishes in Studio a post Buffer already has whose earlier Studio publish failed, without sending again", async () => {
        const facts = row({ sanityIds: ["social-row-1-instagram-carousel"] });
        const { deps, calls } = harness(facts, [draft("social-row-1-instagram-carousel", { status: "published", buffer: { postId: "buf-1", status: "scheduled" } })]);

        const result = await sendRow("row-1", deps);

        expect(calls.site).toEqual([]);
        expect(calls.publish).toEqual(["social-row-1-instagram-carousel"]);
        expect(result.posts[0]).toEqual(expect.objectContaining({ outcome: "already-sent", detail: "published in Studio now" }));
    });

    it("publishes nothing when Buffer refused the post", async () => {
        const facts = row();
        const { deps, calls } = harness(facts, facts.sanityIds.map((id) => draft(id)), () => ({ kind: "error", status: 500, message: "boom" }));

        await sendRow("row-1", deps);

        expect(calls.publish).toEqual([]);
    });

    it("never sends a post that already carries a Buffer id or is published", async () => {
        const facts = row();
        const [ig, fb] = facts.sanityIds;
        const { deps, calls } = harness(facts, [
            draft(ig, { buffer: { postId: "existing", status: "scheduled" } }),
            draft(fb, { status: "published" }),
        ]);

        const result = await sendRow("row-1", deps);

        expect(calls.site).toEqual([]);
        expect(calls.lock).toEqual([]);
        expect(result.posts.map((p) => p.outcome)).toEqual(["already-sent", "already-sent"]);
        expect(result.outcome).toBe("handed-off");
    });

    it("also treats the published twin of a draft as already sent", async () => {
        const facts = row({ sanityIds: ["social-row-1-instagram-carousel"] });
        const id = facts.sanityIds[0];
        const { deps, calls } = harness(facts, [
            draft(id),
            { _id: id, _rev: "p", status: "approved", buffer: { postId: "live", status: "queued" } },
        ]);

        await sendRow("row-1", deps);

        expect(calls.site).toEqual([]);
    });

    it("refuses to resend a post left in 'sending' and does not close the row", async () => {
        const facts = row({ sanityIds: ["social-row-1-instagram-carousel"] });
        const { deps, calls } = harness(facts, [draft(facts.sanityIds[0], { buffer: { status: "sending" } })]);

        const result = await sendRow("row-1", deps);

        expect(result.posts[0].outcome).toBe("stuck");
        expect(result.outcome).toBe("partial");
        expect(calls.site).toEqual([]);
        expect(calls.rowStatus).toEqual([]);
        expect(calls.topics).toEqual([]);
    });

    it("does not call the site when the revision lock is lost", async () => {
        const facts = row({ sanityIds: ["social-row-1-instagram-carousel"] });
        const { deps, calls } = harness(facts, [draft(facts.sanityIds[0])]);
        deps.lock = async () => { throw new Error("409 revision mismatch"); };

        const result = await sendRow("row-1", deps);

        expect(result.posts[0].outcome).toBe("concurrent");
        expect(calls.site).toEqual([]);
    });

    it("records a site failure on the draft and keeps the row open", async () => {
        const facts = row({ sanityIds: ["social-row-1-instagram-carousel"] });
        const { deps, calls } = harness(facts, [draft(facts.sanityIds[0])],
            () => ({ kind: "error", status: 401, message: "Unauthorized" }));

        const result = await sendRow("row-1", deps);

        expect(result.outcome).toBe("partial");
        expect(calls.writeBack[0].set).toEqual(expect.objectContaining({
            "buffer.status": "failed", "buffer.lastError": "Unauthorized",
        }));
        expect(calls.rowStatus).toEqual([]);
    });

    it.each([
        { status: 0, message: "The operation was aborted due to timeout" },
        { status: 408, message: "HTTP 408" },
        { status: 502, message: "HTTP 502" },
        { status: 504, message: "HTTP 504" },
        { status: 200, message: "HTTP 200" },
    ])("holds a post whose send has no certain answer (HTTP $status) instead of calling it failed", async ({ status, message }) => {
        const facts = row({ sanityIds: ["social-row-1-instagram-carousel"] });
        const { deps, calls } = harness(facts, [draft(facts.sanityIds[0])], () => ({ kind: "error", status, message }));

        const result = await sendRow("row-1", deps);

        expect(result.outcome).toBe("partial");
        expect(result.posts[0].outcome).toBe("stuck");
        expect(result.posts[0].detail).toMatch(/Controlla su Buffer e RobinReach/);
        expect(rowChangedState(result)).toBe(true);
        // The lock stays; only the reason is recorded.
        expect(calls.writeBack).toEqual([{ id: "drafts.social-row-1-instagram-carousel", set: expect.objectContaining({ "buffer.lastError": message }) }]);
        expect(calls.writeBack[0].set).not.toHaveProperty("buffer.status");
        expect(calls.rowStatus).toEqual([]);
    });

    it.each([400, 401, 404, 429])("keeps calling a refusal (HTTP %i) failed", async (status) => {
        const facts = row({ sanityIds: ["social-row-1-instagram-carousel"] });
        const { deps, calls } = harness(facts, [draft(facts.sanityIds[0])], () => ({ kind: "error", status, message: "no" }));

        expect((await sendRow("row-1", deps)).posts[0].outcome).toBe("failed");
        expect(calls.writeBack[0].set["buffer.status"]).toBe("failed");
    });

    it("never sends a held post again, on the sweep or on JJ's click, and still sends its sister", async () => {
        const facts = row();
        const docs = [
            draft(facts.sanityIds[0], { buffer: { status: "sending", lastError: "timeout" } }),
            draft(facts.sanityIds[1]),
        ];
        for (const retryFailed of [true, false]) {
            const { deps, calls } = harness(facts, docs);
            const result = await sendRow("row-1", deps, { retryFailed });
            expect(result.posts.map((p) => p.outcome)).toEqual(["stuck", "sent"]);
            expect(calls.site.map((c) => c.id)).toEqual([facts.sanityIds[1]]);
            expect(calls.rowStatus).toEqual([]);
        }
    });

    it("holds a post published by hand in Studio while its send was in doubt", async () => {
        const facts = row({ sanityIds: ["social-row-1-instagram-carousel"] });
        const twin = { _id: facts.sanityIds[0], _rev: "p", status: "approved", buffer: { status: "sending" } };
        for (const docs of [[twin], [twin, draft(facts.sanityIds[0])]]) {
            const { deps, calls } = harness(facts, docs);
            expect((await sendRow("row-1", deps)).posts[0].outcome).toBe("stuck");
            expect(calls.site).toEqual([]);
        }
    });

    it("never sends a platform twice when a rework changed the format and so the post's id", async () => {
        const facts = row({ sanityIds: ["social-row-1-instagram-post", "social-row-1-facebook-post"] });
        for (const buffer of [{ postId: "b1", status: "scheduled" }, { status: "sending" }]) {
            const { deps, calls } = harness(facts, [
                ...facts.sanityIds.map((id) => draft(id)),
                { _id: "drafts.social-row-1-instagram-carousel", _rev: "s", status: "approved", buffer },
            ]);
            const asked: string[] = [];
            const fetch = deps.fetchDocs;
            deps.fetchDocs = async (ids) => { asked.push(...ids); return fetch(ids); };

            const result = await sendRow("row-1", deps);

            expect(asked).toContain("drafts.social-row-1-instagram-carousel");
            expect(asked).toContain("social-row-1-instagram-carousel");
            expect(result.posts.map((p) => p.outcome)).toEqual(["stuck", "sent"]);
            expect(result.posts[0].detail).toMatch("postId" in buffer ? /togli Instagram/ : /Controlla su Buffer e RobinReach/);
            expect(calls.site.map((c) => c.id)).toEqual(["social-row-1-facebook-post"]);
            expect(calls.rowStatus).toEqual([]);
        }
    });

    it("treats two formats the row itself lists as two posts", async () => {
        const facts = row({ sanityIds: ["social-row-1-instagram-post", "social-row-1-instagram-story"] });
        const { deps, calls } = harness(facts, [
            { _id: facts.sanityIds[0], _rev: "p", status: "published" }, draft(facts.sanityIds[1]),
        ]);
        expect((await sendRow("row-1", deps)).outcome).toBe("handed-off");
        expect(calls.site.map((c) => c.id)).toEqual([facts.sanityIds[1]]);
    });

    it("reads a sent post's delivery state from its published document, not from a draft made again over it", async () => {
        const facts = row({ sanityIds: ["social-row-1-instagram-post"] });
        const { deps, calls } = harness(facts, [
            draft(facts.sanityIds[0]), { _id: facts.sanityIds[0], _rev: "p", status: "published", buffer: { status: "published", postId: "b" } },
        ]);
        await sendRow("row-1", deps);
        expect(calls.site).toEqual([]);
        expect(calls.rowStatus).toEqual(["Published"]);
    });

    it("a format sister that never left does not stop the send", async () => {
        const facts = row({ sanityIds: ["social-row-1-instagram-post"] });
        const { deps } = harness(facts, [draft(facts.sanityIds[0]), draft("social-row-1-instagram-carousel", { buffer: { status: "failed" } })]);
        expect((await sendRow("row-1", deps)).outcome).toBe("handed-off");
    });

    it("waits for staging instead of sending nothing and calling it done", async () => {
        const { deps, calls } = harness(row({ sanityIds: [] }), []);

        const result = await sendRow("row-1", deps);

        expect(result.outcome).toBe("awaiting-staging");
        expect(calls.rowStatus).toEqual([]);
    });

    it("sends nothing for a row that is not approved", async () => {
        const facts = row({ status: "Review" });
        const { deps, calls } = harness(facts, facts.sanityIds.map((id) => draft(id)));

        expect((await sendRow("row-1", deps)).outcome).toBe("not-approved");
        expect(calls.site).toEqual([]);
    });

    it("lets one row's platforms go out together but holds a second immediate row", async () => {
        const first = row();
        const docs = first.sanityIds.map((id) => draft(id, { scheduledFor: PAST }));
        const { deps, calls } = harness(first, docs);
        const budget = { immediate: 1 };

        const a = await sendRow("row-1", deps, { budget });
        expect(a.outcome).toBe("handed-off");
        expect(calls.site.map((c) => c.action)).toEqual(["publishNow", "publishNow"]);

        const b = await sendRow("row-1", { ...deps, fetchDocs: async () => docs.map((d) => ({ ...d, buffer: null })) }, { budget });
        expect(b.posts.map((p) => p.outcome)).toEqual(["deferred", "deferred"]);
    });

    it("the sweep sends rows JJ ordered or holding his send order, withdraws the order once out, and never retries a failed post", async () => {
        const jj = row({ rowId: "jj", orderedBy: "JJ", sanityIds: ["social-jj-instagram-story"] });
        const team = row({ rowId: "team", orderedBy: "Team", sanityIds: ["social-team-instagram-story"] });
        const unset = row({ rowId: "unset", orderedBy: null, sanityIds: ["social-unset-instagram-story"] });
        // Approved by JJ under the new rule: the click recorded an order.
        const approved = row({ rowId: "appr-oved", orderedBy: null, sanityIds: ["social-approved-instagram-story"] });
        const all = [jj, team, unset, approved];
        const { deps, calls } = harness(jj, all.flatMap((r) => r.sanityIds.map((id) => draft(id))));
        deps.getRow = async (id) => all.find((r) => r.rowId === id)!;
        const withdrawn: string[] = [];
        // Ids compare without dashes, as Notion gives them either way.
        const orders = { ids: () => new Set(["approved"]), withdraw: (id: string) => { withdrawn.push(id); } };

        const sweep = await sweepOrderedRows(deps, async () => all, orders);

        expect(sweep.considered).toBe(2);
        expect(calls.site).toEqual([
            { id: "social-jj-instagram-story", action: "queue" },
            { id: "social-approved-instagram-story", action: "queue" },
        ]);
        expect(withdrawn).toEqual(["jj", "appr-oved"]);

        const failed = harness(jj, [draft("social-jj-instagram-story", { buffer: { status: "failed", lastError: "x" } })]);
        await sweepOrderedRows(failed.deps, async () => [jj], { ids: () => new Set(), withdraw: () => {} });
        expect(failed.calls.site).toEqual([]);
    });

    it("the sweep reports a change only when it wrote something", async () => {
        const jj = row({ rowId: "jj", orderedBy: "JJ", sanityIds: ["social-jj-instagram-story"] });
        const id = jj.sanityIds[0];

        // A post that failed before, one stuck in 'sending', a row half sent:
        // the sweep reads them every 15 minutes and writes nothing.
        for (const buffer of [{ status: "failed", lastError: "x" }, { status: "sending" }]) {
            const idle = harness(jj, [draft(id, { buffer })]);
            const sweep = await sweepOrderedRows(idle.deps, async () => [jj]);
            expect(sweep.rows).toHaveLength(1);
            expect(sweep.changed).toBe(false);
            expect(idle.calls.lock).toEqual([]);
        }
        const half = row({ rowId: "half", orderedBy: "JJ", sanityIds: ["social-half-a", "social-half-b"] });
        const halfSent = harness(half, [
            draft("social-half-a", { buffer: { status: "scheduled", postId: "buf-1" } }),
            draft("social-half-b", { buffer: { status: "failed", lastError: "x" } }),
        ]);
        const halfSweep = await sweepOrderedRows(halfSent.deps, async () => [half]);
        expect(halfSweep.rows[0].outcome).toBe("partial");
        expect(halfSweep.changed).toBe(false);

        // A post deferred by the one-immediate-row budget writes nothing either.
        expect(rowChangedState({ rowId: "jj", title: "", outcome: "partial",
            posts: [{ sanityId: id, outcome: "deferred", intent: "publishNow" }] })).toBe(false);
        expect(rowChangedState({ rowId: "jj", title: "", outcome: "awaiting-staging", posts: [] })).toBe(false);
        // The draft changed under the hand-off: the lock failed, nothing written.
        const raced = harness(jj, [draft(id)]);
        raced.deps.lock = async () => { throw new Error("revision mismatch"); };
        const racedSweep = await sweepOrderedRows(raced.deps, async () => [jj]);
        expect(racedSweep.rows[0].posts.map((p) => p.outcome)).toEqual(["concurrent"]);
        expect(racedSweep.changed).toBe(false);

        // A hand-off attempted in this run changes state, whatever its result.
        const sent = harness(jj, [draft(id)]);
        expect((await sweepOrderedRows(sent.deps, async () => [jj])).changed).toBe(true);
        const refused = harness(jj, [draft(id)], () => ({ kind: "error", status: 500, message: "boom" }));
        expect((await sweepOrderedRows(refused.deps, async () => [jj])).changed).toBe(true);
    });

    it("does not reopen a topic that is already closed", async () => {
        const facts = row({ sanityIds: ["social-row-1-instagram-carousel"] });
        const { deps, calls } = harness(facts, [draft(facts.sanityIds[0])]);
        deps.getTopicStatus = async () => "Done";

        await sendRow("row-1", deps);

        expect(calls.topics).toEqual([]);
    });
});

describe("helpers", () => {
    it("picks queue for a future slot and publishNow otherwise", () => {
        expect(pickIntent(FUTURE, NOW)).toBe("queue");
        expect(pickIntent(PAST, NOW)).toBe("publishNow");
        expect(pickIntent(null, NOW)).toBe("publishNow");
    });

    it("treats a failed hand-off as not sent", () => {
        expect(alreadySent({ _id: "x", _rev: "r", buffer: { postId: "p", status: "failed" } })).toBe(false);
    });

    it("reads Sanity Sync ids with or without the drafts prefix", () => {
        const facts = calendarFactsFromPage({
            id: "page",
            properties: {
                "Topic Title": { type: "title", title: [{ plain_text: "T" }] },
                Status: { type: "select", select: { name: "Approved" } },
                "Ordered By": { type: "select", select: { name: "JJ" } },
                Platform: { type: "multi_select", multi_select: [{ name: "Instagram" }] },
                "Sanity Sync": { type: "rich_text", rich_text: [{ plain_text: "social-a-instagram-story, drafts.social-b-facebook-post" }] },
                Topic: { type: "relation", relation: [{ id: "t1" }] },
            } as never,
        });
        expect(facts.sanityIds).toEqual(["social-a-instagram-story", "social-b-facebook-post"]);
        expect(facts.orderedBy).toBe("JJ");
        expect(facts.topicIds).toEqual(["t1"]);
    });
});

describe("JJ settles a post whose send had no certain answer", () => {
    const ID = "social-row-1-instagram-carousel";
    const held = (over = {}) => draft(ID, { status: "approved", buffer: { status: "sending", lastError: "timeout", lastAttemptedAt: "2026-09-26T11:00:00Z", ...over } });
    function settling(docs: SocialDoc[], facts = row({ sanityIds: [ID] })) {
        const h = harness(facts, docs);
        const locks: { id: string; rev: string; set: Record<string, unknown> }[] = [];
        h.deps.lock = async (id, rev, set) => { locks.push({ id, rev, set }); return {}; };
        return { ...h, locks };
    }

    it("'sent' records the post as out, publishes it in Studio and never calls the site", async () => {
        const { deps, calls, locks } = settling([held()]);
        await settlePost("row-1", ID, "sent", deps);
        expect(locks).toEqual([{ id: `drafts.${ID}`, rev: `rev-${ID}`, set: { status: "published", "buffer.status": "queued" } }]);
        expect(calls.publish).toEqual([ID]);
        expect(calls.site).toEqual([]);
    });

    it("'not-sent' frees the post for a retry and sends nothing", async () => {
        const { deps, calls, locks } = settling([held()]);
        await settlePost("row-1", ID, "not-sent", deps);
        expect(locks[0].set).toEqual({ "buffer.status": "failed" });
        expect(calls.publish).toEqual([]);
        expect(calls.site).toEqual([]);
    });

    it("refuses while a send may still be running, then accepts it as interrupted", async () => {
        const at = (minutes: number, lastError: string | null = null) => ({ lastError, lastAttemptedAt: new Date(NOW.getTime() - minutes * 60_000).toISOString() });
        // A call the cockpit gave up on may still be running on the site.
        for (const over of [at(1), at(1, "timeout")]) {
            const fresh = settling([held(over)]);
            await expect(settlePost("row-1", ID, "not-sent", fresh.deps)).rejects.toThrow(/in corso/);
            expect(fresh.locks).toEqual([]);
        }
        for (const old of [at(6), at(6, "timeout"), { lastError: null, lastAttemptedAt: null }]) {
            const { deps, locks } = settling([held(old)]);
            await settlePost("row-1", ID, "not-sent", deps);
            expect(locks).toHaveLength(1);
        }
    });

    it("refuses a post that is not held, is not the row's, carries a Buffer id, or has no draft", async () => {
        const cases: [SocialDoc[], string][] = [
            [[draft(ID)], ID],
            [[draft(ID, { buffer: { status: "failed" } })], ID],
            [[held({ postId: "b1" })], ID],
            [[held()], "social-other-instagram-post"],
            [[{ _id: ID, _rev: "p", status: "approved", buffer: { status: "sending" } }], ID],
        ];
        for (const [docs, id] of cases) {
            const { deps, locks, calls } = settling(docs);
            await expect(settlePost("row-1", id, "not-sent", deps)).rejects.toThrow();
            expect(locks).toEqual([]);
            expect(calls.publish).toEqual([]);
        }
    });

    it("settles a post of the row still held under the format it had before a rework", async () => {
        const { deps, locks } = settling([held()], row({ sanityIds: ["social-row-1-instagram-post"] }));
        await settlePost("row-1", ID, "not-sent", deps);
        expect(locks[0].id).toBe(`drafts.${ID}`);
    });

    it("says so when Studio could not be updated, and the next pass publishes without sending", async () => {
        const { deps } = settling([held()]);
        deps.publish = async () => { throw new Error("Sanity down"); };
        expect((await settlePost("row-1", ID, "sent", deps)).detail).toMatch(/Studio/);

        const facts = row({ sanityIds: [ID] });
        const next = harness(facts, [draft(ID, { status: "published", buffer: { status: "queued" } })]);
        const result = await sendRow("row-1", next.deps);
        expect(next.calls.publish).toEqual([ID]);
        expect(next.calls.site).toEqual([]);
        expect(result.outcome).toBe("handed-off");
    });

    it("closes the row once everything is out, and leaves it alone while a post is not", async () => {
        const done = settling([held()]);
        let published = false;
        done.deps.publish = async () => { published = true; return {}; };
        const before = done.deps.fetchDocs;
        done.deps.fetchDocs = async (ids) => published ? [{ _id: ID, _rev: "p", status: "published", buffer: { status: "queued" } }] : before(ids);
        expect((await settlePost("row-1", ID, "sent", done.deps)).send?.outcome).toBe("handed-off");
        expect(done.calls.rowStatus).toEqual(["Scheduled"]);

        const two = row();
        const open = settling([held(), draft(two.sanityIds[1])], two);
        expect((await settlePost("row-1", ID, "sent", open.deps)).send).toBeUndefined();
        expect(open.calls.site).toEqual([]);
        expect(open.calls.rowStatus).toEqual([]);
    });
});

describe("Cockpit publisher request", () => {
    it("identifies the Cockpit caller and holds an unusable success response", async () => {
        const fetchMock = vi.fn(async () => Response.json({ status: "queued" }));
        vi.stubGlobal("fetch", fetchMock);
        vi.stubEnv("GGOMED_PUBLISH_BEARER", "test-bearer");
        try {
            await expect(liveDeps.postToSite("social-1", "publishNow"))
                .resolves.toMatchObject({ kind: "error", status: 502 });
            expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/api/social-posts/publish"), expect.objectContaining({
                body: JSON.stringify({ action: "publishNow", sanityId: "social-1", caller: "cockpit" }),
            }));
        } finally {
            vi.unstubAllGlobals();
            vi.unstubAllEnvs();
        }
    });
});
