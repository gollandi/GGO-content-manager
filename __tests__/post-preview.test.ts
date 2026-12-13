// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildPostText, composePost, composePosts, parseHashtags } from "../lib/cancello/post-preview";

const img = (n: number) => ({ kind: "image" as const, url: `/media?path=%2Fsrv%2Fggomed-media%2Fslide-${n}.png` });
const vid = { kind: "video" as const, url: "/video?path=%2Fsrv%2Fggomed-media%2Freel.mp4" };
const row = (over: Partial<Parameters<typeof composePost>[0]>) => ({
    contentType: "Carousel", platforms: "Instagram, Facebook", caption: "Three signs worth a check.\nSee a specialist.",
    hashtags: "#varicocele, menshealth #urology #varicocele", media: [img(1), img(2), img(3)], sourceUrl: null, ...over,
});

describe("the text that goes out", () => {
    it("is the trimmed caption, a blank line, then the hashtags — as the site's buildBufferText writes it", () => {
        expect(composePost(row({ caption: "  Three signs.\nSee a specialist.  " })).text)
            .toBe("Three signs.\nSee a specialist.\n\n#varicocele #menshealth #urology");
    });
    it("is the caption alone when there are no hashtags", () => {
        expect(buildPostText("Just this.", [])).toBe("Just this.");
    });
    it("splits hashtags as staging does: spaces and commas, leading # removed, first of each kept", () => {
        expect(parseHashtags("#a, b  ##c #a,,d")).toEqual(["a", "b", "c", "d"]);
        expect(parseHashtags(null)).toEqual([]);
    });
});

describe("what it shows", () => {
    it("a carousel shows its images in the registered order and no video", () => {
        const p = composePost(row({ media: [img(1), vid, img(2)] }));
        expect(p.images.map((m) => m.url)).toEqual([img(1).url, img(2).url]);
        expect(p.video).toBeNull();
        // The video is not carried by a carousel, and the reviewer is told so.
        expect(p.problems).toEqual([{ code: "video-unused" }]);
    });
    it("a reel shows its first video only", () => {
        const p = composePost(row({ contentType: "Reel", media: [img(1), vid] }));
        expect(p.video).toEqual(vid);
        expect(p.images).toEqual([]);
    });
    it("a story shows its card and its link", () => {
        const p = composePost(row({ contentType: "Story", platforms: "Instagram", media: [img(9)], sourceUrl: "https://ggomed.co.uk/varicocele" }));
        expect(p.images).toHaveLength(1);
        expect(p.storyLink).toBe("https://ggomed.co.uk/varicocele");
        expect(p.problems).toEqual([]);
    });
});

describe("where it goes, and what would stop it", () => {
    it("lists the channels this pipeline publishes to, and a platform it does not apart", () => {
        const p = composePost(row({ contentType: "Reel", platforms: "Instagram, TikTok", media: [vid] }));
        expect(p.channels).toEqual(["Instagram"]);
        expect(p.elsewhere).toEqual(["TikTok"]);
    });
    it("says plainly what is missing", () => {
        expect(composePost(row({ caption: "  " })).problems).toContainEqual({ code: "no-text" });
        expect(composePost(row({ caption: "  " })).text).toBe("");
        expect(composePost(row({ contentType: "Reel", media: [img(1)] })).problems).toContainEqual({ code: "reel-no-video" });
        expect(composePost(row({ media: [img(1)] })).problems).toContainEqual({ code: "carousel-count", count: 1 });
        expect(composePost(row({ media: Array.from({ length: 11 }, (_, i) => img(i)) })).problems).toContainEqual({ code: "carousel-count", count: 11 });
        expect(composePost(row({ contentType: "Static", media: [img(1), img(2)] })).problems).toContainEqual({ code: "post-too-many", count: 2 });
        expect(composePost(row({ contentType: "Static", media: [] })).problems).toEqual([]);
        expect(composePost(row({ contentType: "Story", platforms: "Instagram", media: [img(1), img(2)], sourceUrl: "https://ggomed.co.uk/x" })).problems)
            .toContainEqual({ code: "story-one-frame", count: 2 });
        expect(composePost(row({ media: [img(1), img(2), vid] })).problems).toContainEqual({ code: "video-unused" });
        expect(composePost(row({ mediaUnavailable: 2, mediaIgnored: 1 })).problems)
            .toEqual(expect.arrayContaining([{ code: "assets-unavailable", count: 2 }, { code: "assets-ignored", count: 1 }]));
        expect(composePost(row({ contentType: "Story", platforms: "Instagram", media: [] })).problems)
            .toEqual(expect.arrayContaining([{ code: "story-no-card" }, { code: "story-no-link" }]));
        expect(composePost(row({ platforms: "LinkedIn" })).problems).toContainEqual({ code: "channel-refuses", channel: "LinkedIn" });
        expect(composePost(row({ contentType: "Explainer" })).problems).toContainEqual({ code: "kind-not-published", kind: "Explainer" });
        expect(composePost(row({ platforms: null })).problems).toContainEqual({ code: "no-channel" });
    });
});

describe("an approved row shows what was staged, not what Notion says now", () => {
    const staged = (over: Record<string, unknown> = {}) => ({
        platform: "instagram", format: "carousel", caption: "Staged words.", hashtags: ["a", "b"], storyLinkUrl: null,
        images: [img(1), img(2)], video: null, ...over,
    });
    it("composes from the staged post even when the Notion caption was edited later", () => {
        const posts = composePosts(row({ caption: "Edited in Notion after staging.", staged: [staged()] }));
        expect(posts).toHaveLength(1);
        expect(posts[0].text).toBe("Staged words.\n\n#a #b");
        expect(posts[0].channels).toEqual(["Instagram"]);
    });
    it("shows identical platforms once and different ones apart", () => {
        expect(composePosts(row({ staged: [staged(), staged({ platform: "facebook" })] }))[0].channels).toEqual(["Instagram", "Facebook"]);
        expect(composePosts(row({ staged: [staged(), staged({ platform: "facebook", caption: "Other." })] }))).toHaveLength(2);
    });
});

describe("when the staged version cannot be read", () => {
    it("says the preview is the calendar's version, first", () => {
        expect(composePost(row({ stagedUnreadable: true })).problems[0]).toEqual({ code: "staged-unreadable" });
    });
    it("treats a staged post with no format as a plain post, as the publish route does", () => {
        const p = composePosts(row({ staged: [{ platform: "", format: null, caption: "x", hashtags: [], storyLinkUrl: null, images: [img(1), img(2)], video: null }] }))[0];
        expect(p.format).toBe("post");
        expect(p.problems).toEqual(expect.arrayContaining([{ code: "no-channel" }, { code: "post-too-many", count: 2 }]));
    });
});

describe("media made for one platform", () => {
    const tagged = (n: number, platform: string) => ({ ...img(n), platform });
    it("shows each platform its own media, as staging sends them", () => {
        const posts = composePosts(row({ media: [tagged(1, "Instagram"), tagged(2, "Instagram"), tagged(3, "Facebook"), tagged(4, "Facebook")] }));
        expect(posts.map((p) => p.channels)).toEqual([["Instagram"], ["Facebook"]]);
        expect(posts[0].images.map((m) => m.url)).toEqual([img(1).url, img(2).url]);
        expect(posts[1].images.map((m) => m.url)).toEqual([img(3).url, img(4).url]);
        expect(posts.flatMap((p) => p.problems)).toEqual([]);
    });
    it("adds the untagged media to every platform and merges platforms that end up the same", () => {
        const posts = composePosts(row({ media: [img(1), img(2), tagged(3, "YouTube")], platforms: "Instagram, Facebook, YouTube" }));
        expect(posts).toHaveLength(1);
        expect(posts[0].channels).toEqual(["Instagram", "Facebook"]);
        expect(posts[0].elsewhere).toEqual(["YouTube"]);
        expect(posts[0].images.map((m) => m.url)).toEqual([img(1).url, img(2).url]);
    });
    it("keeps a platform's own warning instead of merging it into a sibling with the same media", () => {
        const posts = composePosts(row({ contentType: "Reel", platforms: "Instagram, LinkedIn", media: [vid, { ...img(1), platform: "Facebook" }] }));
        expect(posts.flatMap((p) => p.problems.map((q) => q.code))).toContain("channel-refuses");
    });
    it("flags a post left with no image of its own, as staging refuses it", () => {
        const posts = composePosts(row({ contentType: "Static", media: [{ ...img(1), platform: "Instagram" }, vid] }));
        expect(posts.find((p) => p.channels.includes("Facebook"))?.problems.map((q) => q.code)).toContain("post-no-image");
    });
    it("flags Facebook when the only image is reserved for Instagram", () => {
        const posts = composePosts(row({ contentType: "Static", media: [{ ...img(1), platform: "Instagram" }] }));
        const fb = posts.find((p) => p.channels.includes("Facebook"));
        expect(fb?.problems).toContainEqual({ code: "platform-no-media", channel: "Facebook" });
        expect(posts.find((p) => p.channels.includes("Instagram"))?.problems).toEqual([]);
    });
    it("a reel takes the video tagged for its platform", () => {
        const fbVid = { ...vid, url: "/video?path=fb.mp4", platform: "Facebook" };
        const posts = composePosts(row({ contentType: "Reel", media: [{ ...vid, platform: "Instagram" }, fbVid] }));
        expect(posts.map((p) => p.video?.url)).toEqual([vid.url, fbVid.url]);
    });
});

describe("YouTube", () => {
    const title = "Varicocele: three signs worth a check";
    const yt = (over: Partial<Parameters<typeof composePost>[0]>) =>
        row({ contentType: "Reel", platforms: "Instagram, YouTube", media: [vid], topicTitle: title, ...over });

    it("a reel goes to YouTube with the row's Topic Title, shown apart from Instagram", () => {
        const posts = composePosts(yt({}));
        expect(posts.map((p) => p.channels)).toEqual([["Instagram"], ["YouTube"]]);
        const [ig, tube] = posts;
        expect(ig.title).toBeNull();
        expect(tube.title).toBe(title);
        expect(tube.video).toEqual(vid);
        expect(tube.text).toBe(ig.text);
        expect(tube.problems).toEqual([]);
        expect(posts[0].elsewhere).toEqual([]);
    });
    it("trims the title as staging does", () => {
        expect(composePost(yt({ platforms: "YouTube", topicTitle: `  ${title}  ` })).title).toBe(title);
    });
    it("on a static or a carousel, YouTube stays on the elsewhere line and stops nothing", () => {
        for (const contentType of ["Static", "Carousel"]) {
            const media = contentType === "Static" ? [img(1)] : [img(1), img(2)];
            const posts = composePosts(yt({ contentType, media, topicTitle: "" }));
            expect(posts).toHaveLength(1);
            expect(posts[0].channels).toEqual(["Instagram"]);
            expect(posts[0].elsewhere).toEqual(["YouTube"]);
            expect(posts[0].title).toBeNull();
            expect(posts[0].problems).toEqual([]);
        }
    });
    it("says when the title is missing", () => {
        expect(composePost(yt({ platforms: "YouTube", topicTitle: "   " })).problems).toEqual([{ code: "youtube-no-title" }]);
        // An older cached row has no topicTitle; its display placeholder is not a title.
        expect(composePost(yt({ platforms: "YouTube", topicTitle: undefined, title: "(untitled)" })).problems).toEqual([{ code: "youtube-no-title" }]);
        expect(composePost(yt({ platforms: "YouTube", topicTitle: undefined, title })).title).toBe(title);
    });
    it("says when the title is longer than YouTube takes, counting characters, not bytes", () => {
        expect(composePost(yt({ platforms: "YouTube", topicTitle: "a".repeat(101) })).problems)
            .toEqual([{ code: "youtube-title-too-long", length: 101 }]);
        expect(composePost(yt({ platforms: "YouTube", topicTitle: "a".repeat(100) })).problems).toEqual([]);
        // 100 emoji: 200 UTF-16 units, 100 characters.
        expect(composePost(yt({ platforms: "YouTube", topicTitle: "\u{1F600}".repeat(100) })).problems).toEqual([]);
    });
    it("a YouTube reel without a video says so", () => {
        const tube = composePosts(yt({ media: [img(1)] })).find((p) => p.channels.includes("YouTube"));
        expect(tube?.problems).toContainEqual({ code: "reel-no-video" });
    });
    it("media tagged YouTube serve YouTube only", () => {
        const ytVid = { ...vid, url: "/video?path=yt.mp4", platform: "YouTube" };
        const posts = composePosts(yt({ media: [ytVid] }));
        const ig = posts.find((p) => p.channels.includes("Instagram"));
        const tube = posts.find((p) => p.channels.includes("YouTube"));
        expect(tube?.video?.url).toBe(ytVid.url);
        expect(tube?.problems).toEqual([]);
        expect(ig?.video).toBeNull();
        expect(ig?.problems).toEqual(expect.arrayContaining([{ code: "reel-no-video" }, { code: "platform-no-media", channel: "Instagram" }]));
    });
    it("Instagram and Facebook still merge beside YouTube", () => {
        const posts = composePosts(yt({ platforms: "Instagram, Facebook, YouTube" }));
        expect(posts.map((p) => p.channels)).toEqual([["Instagram", "Facebook"], ["YouTube"]]);
    });
    it("notes a realistic AI-generated video on YouTube only", () => {
        const posts = composePosts(yt({ media: [{ ...vid, synthetic: true as const }] }));
        expect(posts.find((p) => p.channels.includes("YouTube"))?.synthetic).toBe(true);
        expect(posts.find((p) => p.channels.includes("Instagram"))?.synthetic).toBe(false);
    });
    it("an approved row shows the staged YouTube title and label", () => {
        const doc = { platform: "youtube", format: "reel", caption: "Staged.", hashtags: [], storyLinkUrl: null, images: [], video: vid,
            youtubeTitle: "Staged title", containsSyntheticMedia: true };
        const ig = { ...doc, platform: "instagram", youtubeTitle: null };
        const posts = composePosts(row({ platforms: "Instagram, YouTube", staged: [ig, doc] }));
        expect(posts.map((p) => p.channels)).toEqual([["Instagram"], ["YouTube"]]);
        expect(posts[1]).toMatchObject({ title: "Staged title", synthetic: true, problems: [] });
        expect(posts[0]).toMatchObject({ title: null, synthetic: false });
        // A carousel row staging staged without YouTube keeps YouTube on the elsewhere line.
        const carousel = { ...ig, format: "carousel", video: null, images: [img(1), img(2)] };
        expect(composePosts(row({ platforms: "Instagram, YouTube", staged: [carousel] }))[0]).toMatchObject({ channels: ["Instagram"], elsewhere: ["YouTube"], problems: [] });
        const bad = composePosts(row({ staged: [{ ...doc, youtubeTitle: null }] }))[0];
        expect(bad.problems).toContainEqual({ code: "youtube-no-title" });
        expect(composePosts(row({ staged: [{ ...doc, youtubeTitle: "b".repeat(101) }] }))[0].problems)
            .toContainEqual({ code: "youtube-title-too-long", length: 101 });
    });
});
