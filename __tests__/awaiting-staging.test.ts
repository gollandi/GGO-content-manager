// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/sanity/clients", () => ({ ggomedRawClient: { fetch: vi.fn() } }));
vi.mock("../lib/notion/client", () => ({ notion: {} }));

import { isAwaitingStaging } from "../lib/cancello/state";
import { viewFor } from "../lib/cancello/view";
import { referencedPaths } from "../tools/media-sync/referenced-paths.mjs";

const row = (status: string, sanitySync = "") => ({
    properties: {
        Status: { type: "select", select: { name: status } },
        "Sanity Sync": { type: "rich_text", rich_text: sanitySync ? [{ plain_text: sanitySync }] : [] },
    },
}) as unknown as Parameters<typeof isAwaitingStaging>[0];

const media = (p: string) => [{ kind: "image", url: `/media?path=${encodeURIComponent(p)}` }];

describe("media of approved rows not staged yet", () => {
    it("is wanted only while the row is approved and unstaged", () => {
        expect(isAwaitingStaging(row("Approved"))).toBe(true);
        expect(isAwaitingStaging(row("Approved", "social-x-instagram-post"))).toBe(false);
        for (const status of ["Review", "Draft", "Scheduled", "Published"]) {
            expect(isAwaitingStaging(row(status))).toBe(false);
        }
    });

    it("is shipped with everything the register refers to", () => {
        const paths = referencedPaths({
            wall: [{ videos: [{ path: "/Users/jj/a.mp4" }] }],
            desk: [{ videos: [{ url: "/video?path=%2FUsers%2Fjj%2Fb.mp4" }], media: media("/Users/jj/c.png") }],
            calendar: [{ media: media("/Users/jj/d d.png") }],
            awaitingStaging: [{ rowId: "r", media: media("/Users/jj/e.png") }],
        });
        expect([...paths]).toEqual(["/Users/jj/a.mp4", "/Users/jj/b.mp4", "/Users/jj/c.png", "/Users/jj/d d.png", "/Users/jj/e.png"]);
    });

    it("tolerates a snapshot stored before the field existed, and hosted media", () => {
        expect([...referencedPaths({ calendar: [{ media: [{ url: "https://cdn.sanity.io/a.png" }] }] })]).toEqual([]);
    });

    it("is not part of a collaborator's view", () => {
        const state = {
            wall: [], desk: [], calendar: [], website: [], warnings: [], generatedAt: "", cached: false,
            awaitingStaging: [{ rowId: "r", media: media("/Users/jj/e.png") }],
        } as unknown as Parameters<typeof viewFor>[0];
        expect(JSON.stringify(viewFor(state, "social"))).not.toContain("e.png");
    });
});
