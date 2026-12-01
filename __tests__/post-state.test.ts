// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isHeld, isRefusal, otherFormatIds, platformLabel, restagePlan } from "../lib/cancello/post-state";
import { heldPosts } from "../lib/cancello/state";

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
    });

    it("a held post blocks the plan whatever its sisters are", () => {
        const other = "social-2f0e-11-facebook-carousel";
        const plan = restagePlan([other, ID], [{ _id: other, status: "published" }, draft({ status: "sending" })]);
        expect(plan).toEqual({ kind: "blocked", reason: expect.stringMatching(/^Instagram/) });
    });

    it("lists what JJ must check, with the answer that came back", () => {
        expect(heldPosts(`${ID}, drafts.social-x`, [draft({ status: "sending", lastError: "HTTP 504" })]))
            .toEqual([{ sanityId: ID, platform: "Instagram", message: expect.any(String), reason: "HTTP 504" }]);
        expect(heldPosts(ID, [draft({ status: "failed", lastError: "no" })])).toEqual([]);
    });
});
