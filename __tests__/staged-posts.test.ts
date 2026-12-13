// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const { fetch } = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("../lib/sanity/clients", () => ({ ggomedRawClient: { fetch } }));
import { classifyMediaFormat, isSyntheticAsset, preferDrafts, stagedPosts } from "../lib/cancello/state";

describe("one version per staged post", () => {
    it("takes the draft where there is one, else the published document, never both, in Sanity Sync order", () => {
        const docs = [{ _id: "a", v: "old" }, { _id: "drafts.a", v: "new" }, { _id: "b", v: "only" }];
        expect(preferDrafts(docs, ["b", "a"]).map((d) => d.v)).toEqual(["only", "new"]);
        expect(preferDrafts(docs, ["missing"])).toEqual([]);
    });
});

describe("media kept as staging keeps them", () => {
    it("classifies by the Media Asset's Format, as classifyMediaFormat does", () => {
        expect(classifyMediaFormat(".PNG")).toBe("image");
        expect(classifyMediaFormat(".svg")).toBe("image");
        expect(classifyMediaFormat(".webp")).toBe("other");
        expect(classifyMediaFormat(".mov")).toBe("video");
        expect(classifyMediaFormat(null)).toBe("other");
    });
});

describe("a staged YouTube post", () => {
    it("is read with its title and its synthetic-media flag", async () => {
        fetch.mockResolvedValueOnce([
            { _id: "drafts.social-r-youtube-reel", platform: "youtube", format: "reel", caption: "Words.", hashtags: [], storyLinkUrl: null,
                images: null, video: "https://cdn.sanity.io/files/x/y/v.mp4", youtubeTitle: "Varicocele: three signs", containsSyntheticMedia: true },
            { _id: "social-r-instagram-reel", platform: "instagram", format: "reel", caption: "Words.", hashtags: [], storyLinkUrl: null,
                images: null, video: "https://cdn.sanity.io/files/x/y/v.mp4", youtubeTitle: null, containsSyntheticMedia: null },
        ]);
        const posts = await stagedPosts("social-r-instagram-reel, social-r-youtube-reel");
        expect(fetch.mock.calls[0][0]).toMatch(/youtubeTitle, containsSyntheticMedia/);
        expect(posts.map((p) => [p.platform, p.youtubeTitle, p.containsSyntheticMedia])).toEqual([
            ["instagram", null, false],
            ["youtube", "Varicocele: three signs", true],
        ]);
    });
    it("marks a generative reel as staging's isSyntheticVideo does", () => {
        expect(isSyntheticAsset({ assetType: "Generative Reel", sourceSkill: null })).toBe(true);
        expect(isSyntheticAsset({ assetType: null, sourceSkill: "ginevra-la-generativa" })).toBe(true);
        expect(isSyntheticAsset({ assetType: null, sourceSkill: "Ginevra" })).toBe(true);
        expect(isSyntheticAsset({ assetType: "Reel", sourceSkill: "Greta" })).toBe(false);
    });
});
