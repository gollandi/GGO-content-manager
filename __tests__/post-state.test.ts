// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const { fetch } = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("../lib/sanity/clients", () => ({ ggomedRawClient: { fetch } }));

import { isHeld, isRefusal, otherFormatIds, platformLabel, restagePlan } from "../lib/cancello/post-state";
import { heldPosts, readHeld } from "../lib/cancello/state";

const ID = "social-2f0e-11-instagram-carousel";
const draft = (buffer: object | null, status = "approved") => ({ _id: `drafts.${ID}`, status, buffer });
const twin = (buffer: object | null, status = "approved") => ({ _id: ID, status, buffer });

describe("post state", () => {
    it("a post is held only while its own record says handed over and nothing else is known", () => {
        expect(isHeld(draft({ status: "sending" }), undefined)).toBe(true);
        expect(isHeld(undefined, twin({ status: "sending" }))).toBe(true);
        expect(isHeld(draft({ status: "failed" }), twin({ status: "sending" }))).toBe(false);
        expect(isHeld(draft({ status: "sending", postId: "b" }), undefined)).toBe(false);
        expect(isHeld(draft({ status: "sending" }), twin(null, "published"))).toBe(false);
        expect(isHeld(draft(null), undefined)).toBe(false);
        expect(isHeld(undefined, undefined)).toBe(false);
    });

    it("only a 4xx other than a timeout is a refusal", () => {
        expect([400, 401, 403, 404, 422, 429].every(isRefusal)).toBe(true);
        expect([0, 200, 302, 408, 500, 502, 503, 504].some(isRefusal)).toBe(false);
    });

    it("names the platform and the row's other formats, and leaves foreign ids alone", () => {
        expect(platformLabel(ID)).toBe("Instagram");
        expect(otherFormatIds(ID)).toEqual(["post", "reel", "story"].map((f) => `social-2f0e-11-instagram-${f}`));
        expect(otherFormatIds("social-abc")).toEqual([]);
        expect(platformLabel("social-abc")).toBe("social-abc");
        expect(platformLabel("social-2f0e-11-youtube-reel")).toBe("YouTube");
        expect(otherFormatIds("social-2f0e-11-youtube-reel")).toContain("social-2f0e-11-youtube-post");
    });

    it("a held post blocks the plan whatever its sisters are", () => {
        const other = "social-2f0e-11-facebook-carousel";
        const plan = restagePlan([other, ID], [{ _id: other, status: "published" }, draft({ status: "sending" })]);
        expect(plan).toEqual({ kind: "blocked", reason: expect.stringMatching(/^Instagram/) });
    });

    it("a twin still marked as being sent blocks the plan even after its draft was settled as not sent", () => {
        const plan = restagePlan([ID], [draft({ status: "failed" }), twin({ status: "sending" })]);
        expect(plan).toEqual({ kind: "blocked", reason: expect.stringMatching(/Pubblica in Studio/) });
    });

    it("a post held under another format blocks the plan and is listed", () => {
        const now = "social-2f0e-11-instagram-post";
        expect(restagePlan([now], [draft({ status: "sending" })]).kind).toBe("blocked");
        expect(heldPosts(now, [draft({ status: "sending" })])).toHaveLength(1);
    });

    it("with every post out, restages only for a platform that has none, and never guesses at foreign ids", () => {
        expect(restagePlan([ID], [twin(null, "published")], ["Instagram", "YouTube"]).kind).toBe("none");
        // YouTube is staged for a reel only: added to a reel row, it is a platform waiting for its post.
        const reelId = "social-2f0e-11-instagram-reel";
        expect(restagePlan([reelId], [{ ...twin(null, "published"), _id: reelId }], ["Instagram", "YouTube"]).kind).toBe("unsent");
        expect(restagePlan([ID], [twin(null, "published")], ["Instagram", "LinkedIn"]).kind).toBe("unsent");
        expect(restagePlan([ID], [draft({ postId: "b", status: "queued" })], ["Facebook"]).kind).toBe("blocked");
        expect(restagePlan(["social-abc"], [{ _id: "social-abc", status: "published" }], ["Facebook"]).kind).toBe("none");
    });

    it("says the delivery state is unreadable rather than clean when Sanity fails", async () => {
        fetch.mockRejectedValueOnce(new Error("down"));
        expect(await readHeld(ID)).toEqual({ heldUnreadable: true });
        fetch.mockResolvedValueOnce([draft({ status: "sending" })]);
        expect((await readHeld(ID)).held).toHaveLength(1);
        fetch.mockResolvedValueOnce([]);
        expect(await readHeld(ID)).toEqual({});
        fetch.mockClear();
        expect(await readHeld("")).toEqual({});
        expect(fetch).not.toHaveBeenCalled();
    });

    it("lists what JJ must check, with the answer that came back", () => {
        expect(heldPosts(`${ID}, drafts.social-x`, [draft({ status: "sending", lastError: "HTTP 504" })]))
            .toEqual([{ sanityId: ID, platform: "Instagram", message: expect.any(String), reason: "HTTP 504" }]);
        expect(heldPosts(ID, [draft({ status: "failed", lastError: "no" })])).toEqual([]);
    });
});
