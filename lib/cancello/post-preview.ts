import type { MediaRef } from "./state";

/**
 * What a Content Calendar row will actually say and show once it goes out —
 * the same text and the same media, composed the way the pipeline composes
 * them, so the person judging it sees the post and nothing about the
 * machinery around it.
 *
 * The chain this mirrors (keep it in step if either end changes):
 *  - staging, ernesto-agents-house `operations/notion-to-sanity-sync.js`:
 *    Platform → Instagram / Facebook / LinkedIn / YouTube; Content Type →
 *    format (Carousel → carousel, Reel and Short → reel, Static and LinkedIn
 *    Post → post, Story → story). YouTube is staged for a reel only: on any
 *    other format it is dropped, not refused, so here it stays on the
 *    "elsewhere" line. A YouTube post carries a title, the row's Topic Title
 *    trimmed, which staging refuses when empty or over 100 characters
 *    (`youtubeTitleFor`);
 *    Hashtags split on spaces and commas, leading `#` removed, duplicates
 *    dropped; a reel carries its first video only, every other format its
 *    images in the order registered; a story carries its card and a link
 *    sticker to the Source URL.
 *  - publishing, ggomed.co.uk `lib/social/buffer.ts` `buildBufferText`: the
 *    caption trimmed, then — if there are hashtags — a blank line and the
 *    hashtags as `#tag` separated by single spaces. The same text goes to
 *    every channel. YouTube goes through RobinReach with that text and the
 *    title (`platform_options.youtube`).
 */

export type Channel = "Instagram" | "Facebook" | "LinkedIn" | "YouTube";
export type PostFormat = "carousel" | "reel" | "post" | "story";
export type Problem =
    | { code: "no-text" } | { code: "no-kind" } | { code: "no-channel" }
    | { code: "kind-not-published"; kind: string } | { code: "channel-refuses"; channel: Channel }
    | { code: "reel-no-video" } | { code: "story-no-card" } | { code: "story-no-link" }
    | { code: "carousel-count"; count: number } | { code: "post-too-many"; count: number } | { code: "post-no-image" } | { code: "platform-no-media"; channel: Channel }
    | { code: "story-one-frame"; count: number } | { code: "video-unused" }
    | { code: "assets-unavailable"; count: number } | { code: "assets-ignored"; count: number }
    | { code: "staged-unreadable" }
    | { code: "youtube-no-title" } | { code: "youtube-title-too-long"; length: number };

export interface PostPreview {
    /** Where the post goes, in the order the row lists them. */
    channels: Channel[];
    /** Listed on the row but not published from here (YouTube on anything but a reel). */
    elsewhere: string[];
    /** The YouTube title, exactly as it goes out; null on a post that does not go to YouTube. */
    title: string | null;
    /** YouTube will label the video as altered or synthetic content (a realistic AI-generated reel). */
    synthetic: boolean;
    format: PostFormat | null;
    /** The exact text of the post. Empty when there is no caption yet. */
    text: string;
    /** The stills, in the order they will appear (carousel slides, post image, story card). */
    images: MediaRef[];
    /** The reel's video. */
    video: MediaRef | null;
    /** A story's link sticker destination. */
    storyLink: string | null;
    /** What would stop the post going out as it stands, or what the reviewer should know (worded by the page). */
    problems: Problem[];
}

const CHANNELS: Record<string, Channel> = { Instagram: "Instagram", Facebook: "Facebook", LinkedIn: "LinkedIn", YouTube: "YouTube" };
const FORMATS: Record<string, PostFormat> = {
    Carousel: "carousel", Reel: "reel", Short: "reel", "LinkedIn Post": "post", Static: "post", Story: "story",
};
const ALLOWED: Record<Channel, PostFormat[]> = {
    Instagram: ["post", "reel", "carousel", "story"],
    Facebook: ["post", "reel", "carousel"],
    LinkedIn: ["post"],
    YouTube: ["reel"],
};

/** YouTube's own limit on a video title, as staging and RobinReach enforce it. */
export const YOUTUBE_TITLE_MAX = 100;

/**
 * The channel a listed platform publishes to for this format, or null when it
 * is not published from here. YouTube on anything but a reel is dropped by
 * staging (`stagedPlatforms`), so it is "elsewhere", not a refusal.
 */
function channelFor(platform: string, format: PostFormat | null): Channel | null {
    const channel = CHANNELS[platform];
    if (!channel) return null;
    if (channel === "YouTube" && format !== "reel") return null;
    return channel;
}

/** Staging's `youtubeTitleFor`, as problems: trimmed, counted in code points. */
function titleProblems(title: string | null): Problem[] {
    const clean = (title ?? "").trim();
    if (!clean) return [{ code: "youtube-no-title" }];
    const length = Array.from(clean).length;
    return length > YOUTUBE_TITLE_MAX ? [{ code: "youtube-title-too-long", length }] : [];
}

/** Staging's `parseHashtags`: split on whitespace and commas, strip leading `#`, keep the first of each. */
export function parseHashtags(raw: string | null | undefined): string[] {
    if (typeof raw !== "string") return [];
    return Array.from(new Set(raw.split(/[\s,]+/).map((t) => t.trim().replace(/^#+/, "")).filter(Boolean)));
}

/** The site's `buildBufferText`. */
export function buildPostText(caption: string, hashtags: string[]): string {
    const clean = caption.trim();
    const tags = Array.from(new Set(hashtags.map((t) => t.trim().replace(/^#+/, "")).filter(Boolean)));
    return tags.length === 0 ? clean : `${clean}\n\n${tags.map((t) => `#${t}`).join(" ")}`;
}

/** Buffer's own asset rules (ggomed.co.uk lib/social/buffer.ts `buildBufferAssets`). */
function assetProblems(format: PostFormat | null, images: MediaRef[], video: MediaRef | null): Problem[] {
    const out: Problem[] = [];
    if (format === "reel" && !video) out.push({ code: "reel-no-video" });
    if (format === "carousel" && (images.length < 2 || images.length > 10)) out.push({ code: "carousel-count", count: images.length });
    if (format === "post" && images.length > 1) out.push({ code: "post-too-many", count: images.length });
    if (format === "story" && images.length !== 1) {
        out.push(images.length === 0 ? { code: "story-no-card" } : { code: "story-one-frame", count: images.length });
    }
    return out;
}

const STAGED_CHANNEL: Record<string, Channel> = { instagram: "Instagram", facebook: "Facebook", linkedin: "LinkedIn", youtube: "YouTube" };

type RowInput = {
    contentType: string | null; platforms: string | null; caption: string; hashtags: string;
    media: MediaRef[]; sourceUrl?: string | null;
    /** The Notion `Topic Title`, raw: a YouTube post's title. */
    topicTitle?: string | null;
    /** The displayed title; read only when `topicTitle` is absent (an older cached row). */
    title?: string;
    staged?: { platform: string; format: string | null; caption: string; hashtags: string[];
        storyLinkUrl: string | null; images: MediaRef[]; video: MediaRef | null;
        youtubeTitle?: string | null; containsSyntheticMedia?: boolean }[];
    mediaUnavailable?: number; mediaIgnored?: number; stagedUnreadable?: boolean;
};

/**
 * The post or posts a row will send. A row in Review is composed from its
 * Notion fields, as staging will compose it. An approved, staged row is read
 * from the staged posts themselves — the text and media the publish route
 * will send, even if the Notion row was edited after staging. Platforms whose
 * staged posts are identical are shown once; if they differ, each is shown.
 */
export function composePosts(row: RowInput): PostPreview[] {
    if (row.staged && row.staged.length > 0) return composeStaged(row.staged, row.platforms);
    return composeByPlatform(row);
}

/**
 * A Review row whose media carry a platform (an Instagram close and a Facebook
 * close side by side) is composed once per platform, as staging composes it
 * (ernesto-agents-house `mediaForPlatform`): each platform takes the untagged
 * media plus those tagged for it. Platforms that end up identical are shown
 * once. A row with no tagged media is one post, as before.
 */
function composeByPlatform(row: RowInput): PostPreview[] {
    const format = row.contentType ? FORMATS[row.contentType] ?? null : null;
    const listed = (row.platforms ?? "").split(",").map((p) => p.trim()).filter(Boolean);
    const channelled = listed.filter((p) => channelFor(p, format));
    // A YouTube post carries a title the others lack, so it is shown apart,
    // as it will be once staged; otherwise untagged media make one post.
    const toYouTube = channelled.includes("YouTube") && channelled.length > 1;
    if (!toYouTube && !row.media.some((m) => m.platform)) return [composePost(row)];
    // Platforms the pipeline does not publish to (YouTube on anything but a
    // reel) stay on the first post's "elsewhere" line, as composePost lists them.
    const elsewhere = listed.filter((p) => !channelFor(p, format));
    if (channelled.length === 0) return [composePost(row)];
    const groups = new Map<string, PostPreview>();
    for (const platform of channelled) {
        const own = row.media.filter((m) => !m.platform || m.platform === platform);
        const post = composePost({ ...row, platforms: platform, media: own });
        // Every asset is reserved for another platform: staging refuses the
        // row ("no media asset serves …"), so the gate says so before approval.
        if (own.length === 0) post.problems.push({ code: "platform-no-media", channel: CHANNELS[platform] });
        // Problems are part of the key: a platform that refuses the format
        // (LinkedIn and a reel) must keep its warning, not vanish into a
        // sibling with the same media.
        const key = JSON.stringify([post.images.map((m) => m.url), post.video?.url ?? null, post.problems, post.title, post.synthetic]);
        const existing = groups.get(key);
        if (existing) {
            for (const c of post.channels) if (!existing.channels.includes(c)) existing.channels.push(c);
            continue;
        }
        groups.set(key, post);
    }
    const posts = [...groups.values()];
    posts[0].elsewhere = Array.from(new Set(elsewhere));
    return posts;
}

function composeStaged(staged: NonNullable<RowInput["staged"]>, platforms: string | null): PostPreview[] {
    const listed = (platforms ?? "").split(",").map((p) => p.trim()).filter(Boolean);
    // YouTube listed but not staged (a row that is not a reel, or staged before
    // YouTube was) is not published from here: the staged posts are what goes.
    const stagedYouTube = staged.some((doc) => doc.platform === "youtube");
    const elsewhere = Array.from(new Set(listed.filter((p) => !CHANNELS[p] || (CHANNELS[p] === "YouTube" && !stagedYouTube))));
    const groups = new Map<string, PostPreview>();
    for (const doc of staged) {
        // The publish route treats a missing format as a plain post.
        const format = (["carousel", "reel", "post", "story"] as const).find((f) => f === (doc.format || "post")) ?? null;
        const text = doc.caption.trim() ? buildPostText(doc.caption, doc.hashtags) : "";
        const images = format === "reel" ? [] : doc.images;
        const video = format === "reel" ? doc.video : null;
        const storyLink = format === "story" ? doc.storyLinkUrl : null;
        const channel = STAGED_CHANNEL[doc.platform];
        const toYouTube = channel === "YouTube";
        const title = toYouTube ? (doc.youtubeTitle ?? "").trim() : null;
        // Only YouTube reads the flag today (the publish route's platform_options.youtube).
        const synthetic = toYouTube && doc.containsSyntheticMedia === true;
        const key = JSON.stringify([format, text, images.map((m) => m.url), video?.url ?? null, storyLink, title, synthetic]);
        const existing = groups.get(key);
        if (existing) {
            if (channel && !existing.channels.includes(channel)) existing.channels.push(channel);
            continue;
        }
        const problems: Problem[] = [];
        if (!text) problems.push({ code: "no-text" });
        if (!channel) problems.push({ code: "no-channel" });
        problems.push(...assetProblems(format, images, video));
        if (format === "story" && !storyLink) problems.push({ code: "story-no-link" });
        if (toYouTube) {
            if (format !== "reel") problems.push({ code: "channel-refuses", channel: "YouTube" });
            problems.push(...titleProblems(title));
        }
        groups.set(key, { channels: channel ? [channel] : [], elsewhere, title, synthetic, format, text, images, video, storyLink, problems });
    }
    return [...groups.values()];
}

export function composePost(row: RowInput): PostPreview {
    const listed = (row.platforms ?? "").split(",").map((p) => p.trim()).filter(Boolean);
    const format = row.contentType ? FORMATS[row.contentType] ?? null : null;
    const channels = Array.from(new Set(listed.map((p) => channelFor(p, format)).filter((c): c is Channel => Boolean(c))));
    const elsewhere = Array.from(new Set(listed.filter((p) => !channelFor(p, format))));
    const toYouTube = channels.includes("YouTube");
    const title = toYouTube ? (row.topicTitle ?? (row.title === "(untitled)" ? "" : row.title ?? "")).trim() : null;

    const caption = row.caption ?? "";
    const text = caption.trim() ? buildPostText(caption, parseHashtags(row.hashtags)) : "";
    const video = format === "reel" ? row.media.find((m) => m.kind === "video") ?? null : null;
    // Staging's isSyntheticVideo, on the video this post carries.
    const synthetic = toYouTube && video?.synthetic === true;
    const images = format === "reel" ? [] : row.media.filter((m) => m.kind === "image");
    const storyLink = format === "story" && row.sourceUrl ? row.sourceUrl : null;

    const problems: Problem[] = [];
    if (!caption.trim()) problems.push({ code: "no-text" });
    if (row.contentType && !format) problems.push({ code: "kind-not-published", kind: row.contentType });
    if (!row.contentType) problems.push({ code: "no-kind" });
    if (channels.length === 0) problems.push({ code: "no-channel" });
    for (const c of channels) {
        if (format && !ALLOWED[c].includes(format)) problems.push({ code: "channel-refuses", channel: c });
    }
    problems.push(...assetProblems(format, images, video));
    if (toYouTube) problems.push(...titleProblems(title));
    if (format === "story" && !storyLink) problems.push({ code: "story-no-link" });
    if (format && format !== "reel" && row.media.some((m) => m.kind === "video")) problems.push({ code: "video-unused" });
    // Staging refuses a post that has media but no image of its own
    // (ernesto-agents-house notion-to-sanity-sync.js); say so before approval.
    if (format === "post" && images.length === 0 && (row.media.length > 0 || row.mediaIgnored)) problems.push({ code: "post-no-image" });
    if (row.mediaUnavailable) problems.push({ code: "assets-unavailable", count: row.mediaUnavailable });
    if (row.mediaIgnored) problems.push({ code: "assets-ignored", count: row.mediaIgnored });
    if (row.stagedUnreadable) problems.unshift({ code: "staged-unreadable" });

    return { channels, elsewhere, title, synthetic, format, text, images, video, storyLink, problems };
}
