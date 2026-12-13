/**
 * Il Cancello's state, read natively — the port of ernesto-agents-house
 * tools/review-dashboard/server.js `loadState`, byte-compatible in response
 * shape so the register page did not have to change its reading habits.
 *
 * Truth stays where it lives: workflow state in Notion, prepared patches on
 * the house's disk, patch progress in Sanity. This module only assembles the
 * snapshot; decisions live in ./decision.ts.
 */
import { readableDetails } from "./need-details";
import { DESK_BODY_PREVIEW_LENGTH } from "./gate-types";
import { deskFamily } from "../house/families";
import {
    snapshot, snapshotsEnabled, invalidateSnapshots, SnapshotInvalidatedError, type SnapshotFreshness,
} from "../cockpit/snapshots";
import fs from "node:fs";
import path from "node:path";
import { notion } from "../notion/client";
import { notionConfig } from "../config";
import { ggomedRawClient } from "../sanity/clients";
import { heldMessage, isHeld, platformLabel, recordIds, withOtherFormats, type PostRecord } from "./post-state";
import { selectCalendarRowsForGate } from "../notion/story-policy";
import { createBodyCache, type BodyRead } from "./body-cache";
import { forgetCrawl, readCrawl, writeCrawl } from "./crawl-store";
import { createPageCache, type PageCacheReader } from "./page-cache";
import {
    extractVideoPaths, isPathWithinRoots, resolveLocalMediaPath, IMAGE_EXTS, VIDEO_EXTS,
} from "./paths";
import {
    findPatchForAsset, patchAlreadyApplied, staleOperations, operationViews,
    type PreparedPatch, type PatchOperationView,
} from "./patches";
import type {
    PageObjectResponse, QueryDatabaseResponse,
} from "@notionhq/client/build/src/api-endpoints";

/* ── Response shapes (mirror the old server exactly) ─────────────────── */

export interface VideoRef { url: string; name: string; path: string; ageDays: number }
/**
 * `platform`: the one Notion platform a render is for (Media Assets "Platform"); absent, it serves every platform.
 * `synthetic`: a realistic AI-generated video (staging's `isSyntheticVideo`), which YouTube labels.
 */
export interface MediaRef { kind: "image" | "video"; url: string; platform?: string; synthetic?: true }
export interface DeskRow {
    rowId: string; url: string; title: string; type: string; status: string | null;
    priority: string; due: string | null; correction: string; body: string;
    /** Pending questions carry their full read text. A failed read is explicit. */
    bodyComplete?: boolean;
    bodyLinks?: BodyRead["links"];
    /** Local clips (body + Media Assets): the wall's freshness reads their age. */
    videos: VideoRef[];
    /** Everything else the row points at: local stills, the Calendar Row's
     *  own assets, and hosted copies when nothing local is on this machine. */
    media: MediaRef[];
    /** Content Calendar rows this desk row points at (bare ids, verified to
     *  live in the Calendar). Optional: older cached snapshots lack it. */
    calendarRowIds?: string[];
}
export interface CalendarRow {
    rowId: string; title: string; contentType: string | null; status: string | null;
    platforms: string | null; date: string | null; variant: string | null;
    caption: string; hashtags: string; notes: string; canva: string | null;
    hasAssets: boolean; media: MediaRef[]; url: string; sourceUrl: string | null; createdAt: string;
    /** `Topic Title` as written (empty when unset): a YouTube post's title. Optional: older cached snapshots lack it. */
    topicTitle?: string;
    /** `Ordered By`. Since 27 November 2026 every approval is final; rows approved earlier under the old rule still need "Invia a Buffer" unless JJ ordered them. */
    orderedBy: string | null;
    /** `Sanity Sync` — non-empty once the house has staged the row's drafts. */
    sanitySync: string;
    /**
     * Approved, staged rows: the posts exactly as staged in Sanity, one per
     * platform — the text and media the Buffer hand-off will send.
     */
    staged?: StagedPost[];
    /** Registered assets the cockpit could not show (missing file, unreadable page, unsupported host). */
    mediaUnavailable?: number;
    /** Registered assets staging will leave out: their Format is neither an image nor a video it takes. */
    mediaIgnored?: number;
    /** An approved row whose staged posts could not be read: the preview is the calendar's version. */
    stagedUnreadable?: boolean;
    /** Posts handed to Buffer with no certain answer: JJ says whether they are there (post-state.ts). */
    held?: HeldPost[];
    /** The delivery state of the staged posts could not be read: a held post may be missing here. */
    heldUnreadable?: boolean;
}

export interface HeldPost { sanityId: string; platform: string; message: string; reason: string | null }

/** One staged socialPost, as the publish route will read it. */
export interface StagedPost {
    platform: string;
    format: string | null;
    caption: string;
    hashtags: string[];
    storyLinkUrl: string | null;
    images: MediaRef[];
    video: MediaRef | null;
    /** The YouTube title; null on every other platform's post. */
    youtubeTitle: string | null;
    /** The video is realistic AI-generated content; YouTube labels it. */
    containsSyntheticMedia: boolean;
}
export interface WebsiteArticle {
    rowId: string; title: string; status: string | null; category: string | null;
    reviewDue: string | null; lastReviewed: string | null; liveUrl: string | null; url: string;
    proposals: { need: string; details: string; actionStatus: string | null; url: string }[];
    patch: {
        id: string; title: string | null; rationale: string | null; sources: string[];
        operations: PatchOperationView[]; sanityDocId: string; batch: string;
    } | null;
    patchState?: "awaiting-publish" | "published" | "stale";
    draftId?: string;
    draftType?: string;
}
export interface CancelloState {
    wall: DeskRow[]; desk: DeskRow[]; calendar: CalendarRow[]; website: WebsiteArticle[];
    /**
     * Media of approved rows not staged yet. Not shown: the Mac's media sync
     * ships it, so a row approved before its files crossed still reaches the
     * server that stages it. Optional: an older stored snapshot has none.
     */
    awaitingStaging?: { rowId: string; media: MediaRef[] }[];
    generatedAt: string; cached: boolean; warnings: string[];
    readModel?: SnapshotFreshness;
}

/* ── Constants (unchanged from the house) ────────────────────────────── */

const OPEN_DESK_STATES = ["Pending", "Approved", "In production"];
// Approved rows are read only once staged: they are the ones waiting for the
// Buffer hand-off ("Invia a Buffer"), and an unstaged one has nothing to send.
const ACTIVE_CALENDAR_STATES = ["Draft", "In Production", "Review", "Approved", "Scheduled"];
const WEBSITE_REVIEW_STATES = ["👁️ Review", "⚠️ Needs Update", "📝 Draft", "🔧 To Create"];
const FRESH_DAYS = Number(process.env.REVIEW_DASHBOARD_FRESH_DAYS) || 14;

/* ── Small Notion helpers ────────────────────────────────────────────── */

type Props = PageObjectResponse["properties"];
type Prop = Props[string];

function propText(props: Props, name: string): string | null {
    const p = props?.[name] as Prop | undefined;
    if (!p) return null;
    switch (p.type) {
        case "title": return p.title.map((t) => t.plain_text).join("") || null;
        case "rich_text": return p.rich_text.map((t) => t.plain_text).join("") || null;
        case "select": return p.select?.name ?? null;
        case "status": return p.status?.name ?? null;
        case "multi_select": return p.multi_select.length ? p.multi_select.map((o) => o.name).join(", ") : null;
        case "date": return p.date?.start ?? null;
        case "url": return p.url ?? null;
        case "number": return p.number != null ? String(p.number) : null;
        default: return null;
    }
}

function relationIds(props: Props, name: string): string[] {
    const p = props?.[name] as Prop | undefined;
    return p?.type === "relation" ? p.relation.map((r) => r.id) : [];
}

async function queryAll(databaseId: string, filter?: object, sorts?: object[]): Promise<PageObjectResponse[]> {
    const rows: PageObjectResponse[] = [];
    let cursor: string | undefined;
    do {
        const res: QueryDatabaseResponse = await notion.databases.query({
            database_id: databaseId,
            start_cursor: cursor,
            // The SDK's filter type is stricter than the shapes we build.
            filter: filter as never,
            sorts: sorts as never,
        });
        rows.push(...(res.results as PageObjectResponse[]));
        cursor = res.next_cursor || undefined;
    } while (cursor);
    return rows;
}

const READABLE_DESK_BLOCKS = new Set([
    "paragraph", "heading_1", "heading_2", "heading_3", "bulleted_list_item",
    "numbered_list_item", "quote", "callout", "code", "divider",
]);

async function pageBodyText(pageId: string): Promise<BodyRead> {
    const lines: string[] = [];
    const links = new Map<string, string>();
    let complete = true;
    let cursor: string | undefined;
    do {
        const res = await notion.blocks.children.list({ block_id: pageId, start_cursor: cursor });
        for (const block of res.results) {
            if (!("type" in block)) { complete = false; continue; }
            // The crawl reads the top-level blocks only. A successful response
            // can still leave evidence inside a toggle or another nested block.
            if (block.has_children || !READABLE_DESK_BLOCKS.has(block.type)) complete = false;
            const b = block as unknown as Record<string, { rich_text?: { plain_text?: string; href?: string | null }[] }>;
            const rich = b[block.type]?.rich_text ?? [];
            lines.push(rich.map((t) => t.plain_text || "").join(""));
            for (const part of rich) {
                if (!part.href) continue;
                try {
                    const url = new URL(part.href);
                    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
                        complete = false;
                        continue;
                    }
                    if (!links.has(url.href)) links.set(url.href, part.plain_text?.trim() || url.href);
                } catch {
                    complete = false;
                }
            }
        }
        cursor = res.next_cursor || undefined;
    } while (cursor);
    return { text: lines.join("\n"), complete, links: Array.from(links, ([href, label]) => ({ href, label })) };
}

/**
 * Map with bounded concurrency — enough parallelism to collapse the
 * per-row Notion round-trips, low enough to stay within Notion's ~3 req/s
 * comfort zone once the SDK's own throttling is accounted for.
 */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const i = next++;
            results[i] = await fn(items[i]);
        }
    });
    await Promise.all(workers);
    return results;
}

const NOTION_CONCURRENCY = 4;

const orStatus = (states: string[]) => ({
    or: states.map((s) => ({ property: "Status", select: { equals: s } })),
});

/* ── Media resolution ────────────────────────────────────────────────── */

const MEDIA_URL = (p: string) => `/media?path=${encodeURIComponent(p)}`;
const VIDEO_URL = (p: string) => `/video?path=${encodeURIComponent(p)}`;

type ReadContext = {
    failedReads: number;
    pages: Map<string, Promise<PageObjectResponse>>;
    /** Linked pages kept from the previous crawl, checked before this one. */
    linked: PageCacheReader;
    body: (row: PageObjectResponse, requireCoverage: boolean) => Promise<BodyRead>;
};

// Next bundles this module once per route: one server process must still have
// one memory, or a bundle that a full re-read did not clear would write its old
// pages back over the file the others restart from.
type CrawlCaches = {
    bodies: ReturnType<typeof createBodyCache>; pages: ReturnType<typeof createPageCache>;
    recalled: boolean; keptAt: number; keptChanges: string;
};
const processWide = globalThis as typeof globalThis & { __ggoCancelloCrawlV1?: CrawlCaches };
const caches = processWide.__ggoCancelloCrawlV1 ??= {
    bodies: createBodyCache(), pages: createPageCache(), recalled: false, keptAt: 0, keptChanges: "",
};
const bodyCache = caches.bodies;
const pageCache = caches.pages;
/** With nothing new read, the file is still renewed this often: it carries when each database was last checked. */
const KEEP_EVERY_MS = 30 * 60_000;
const changesNow = () => `${bodyCache.changes()}/${pageCache.changes()}`;

/** Once per process: what the last one read. A full re-read wants none of it. */
function recallCrawl(refresh: boolean): void {
    if (refresh) { forgetCrawl(); caches.keptAt = 0; }
    if (caches.recalled) return;
    caches.recalled = true;
    const kept = refresh ? null : readCrawl();
    if (!kept) return;
    try {
        bodyCache.restore(kept.bodies);
        pageCache.restore(kept.pages);
    } catch {
        // All or nothing: half a memory is read as none.
        bodyCache.clear();
        pageCache.clear();
        console.error("[cancello] the last crawl was not in the shape expected; reading afresh");
    }
}

function keepCrawl(): void {
    const changes = changesNow();
    if (changes === caches.keptChanges && Date.now() - caches.keptAt < KEEP_EVERY_MS) return;
    writeCrawl({ pages: pageCache.dump(), bodies: bodyCache.dump() });
    caches.keptChanges = changes;
    caches.keptAt = Date.now();
}

const notShared = () => Object.assign(new Error("object_not_found (remembered)"), { status: 404 });

function readPage(id: string, context: ReadContext): Promise<PageObjectResponse> {
    const key = id.replace(/-/g, "").toLowerCase();
    const existing = context.pages.get(key);
    if (existing) return existing;
    const kept = context.linked.get(id);
    if (kept === "missing") {
        const task = Promise.reject(notShared());
        task.catch(() => {});
        context.pages.set(key, task);
        return task;
    }
    if (kept) {
        const task = Promise.resolve(kept);
        context.pages.set(key, task);
        return task;
    }
    const sentAt = Date.now();
    const task = (notion.pages.retrieve({ page_id: id }) as Promise<PageObjectResponse>).then((page) => {
        context.linked.store(page, sentAt, isCalendarPage(page) ? CALENDAR_PAGE_MAX_AGE_MS : undefined);
        return page;
    }, (err) => {
        // A dangling relation may legitimately point at a removed page. A
        // timeout/rate limit must not silently erase media from a durable snapshot.
        if ((err as { status?: number }).status === 404) context.linked.storeMissing(id);
        else context.failedReads += 1;
        throw err;
    });
    context.pages.set(key, task);
    return task;
}

/**
 * A Calendar row the crawl reads by id is one outside the active query
 * (Published, Blocked, Archived…). Assets are attached to a row from the
 * asset's side, which need not bump the row's last_edited_time, so the
 * "edited since" check may miss a new reel or cover: such a row is kept for
 * ten minutes at most, whatever the check says.
 */
const CALENDAR_PAGE_MAX_AGE_MS = 10 * 60_000;
function isCalendarPage(page: PageObjectResponse): boolean {
    if (page.parent?.type !== "database_id") return false;
    let calendarDb: string;
    try { calendarDb = notionConfig.dbs.contentCalendar(); } catch { return false; }
    return bareId(page.parent.database_id) === bareId(calendarDb);
}

/** Every page of `databaseId` edited on or after `sinceIso`. */
async function editedSince(databaseId: string, sinceIso: string): Promise<PageObjectResponse[]> {
    return queryAll(databaseId, { timestamp: "last_edited_time", last_edited_time: { on_or_after: sinceIso } });
}

function rememberPages(rows: PageObjectResponse[], context: ReadContext): void {
    for (const row of rows) {
        const key = row.id.replace(/-/g, "").toLowerCase();
        if (!context.pages.has(key)) context.pages.set(key, Promise.resolve(row));
    }
}

async function fileLocationsOf(assetIds: string[], context: ReadContext): Promise<string[]> {
    const locations = await mapLimit(assetIds, NOTION_CONCURRENCY, async (id) => {
        try {
            const page = await readPage(id, context);
            return propText(page.properties, "File Location");
        } catch { return null; /* a missing asset yields no media — not fatal */ }
    });
    return locations.filter((loc): loc is string => Boolean(loc));
}

async function resolveRowMedia(props: Props, context: ReadContext): Promise<MediaRef[]> {
    const media: MediaRef[] = [];
    for (const loc of await fileLocationsOf(relationIds(props, "Media Assets"), context)) {
        for (const m of loc.matchAll(/file:\/\/(\/[^\s<>"]+)/gi)) {
            let p = m[1];
            try { p = decodeURIComponent(p); } catch { /* keep raw */ }
            const ext = path.extname(p).toLowerCase();
            const local = resolveLocalMediaPath(p);
            if (!isPathWithinRoots(local) || !fs.existsSync(local)) continue;
            if (IMAGE_EXTS.has(ext)) media.push({ kind: "image", url: MEDIA_URL(p) });
            else if (VIDEO_EXTS.has(ext)) media.push({ kind: "video", url: VIDEO_URL(p) });
        }
    }
    // Stories carry no Media Assets relation: their card is a parameterised
    // image rendered by ggomed.co.uk, referenced in the Card URL property
    // (page-story-writer, ernesto-agents-house 1a59714). Same-host only, in
    // the spirit of the brand-asset guard.
    if (media.length === 0) {
        const cardUrl = propText(props, "Card URL");
        if (cardUrl) {
            try {
                const host = new URL(cardUrl).hostname;
                if (host === "ggomed.co.uk" || host.endsWith(".ggomed.co.uk")) {
                    media.push({ kind: "image", url: cardUrl });
                }
            } catch { /* an unparseable URL yields no media — not fatal */ }
        }
    }
    return media;
}

export async function stagedRowMedia(sanitySync: string): Promise<MediaRef[]> {
    const ids = sanitySync.split(",").map((s) => s.trim().replace(/^drafts\./, "")).filter(Boolean);
    if (ids.length === 0) return [];
    const fetched = await ggomedRawClient.fetch<{ _id: string; images: (string | null)[] | null; video: string | null }[]>(
        `*[_id in $ids]{ _id, "images": mediaItems[].asset->url, "video": videoUrl }`,
        { ids: ids.flatMap((id) => [`drafts.${id}`, id]) }
    );
    const docs = preferDrafts(fetched, ids);
    const seen = new Set<string>();
    const media: MediaRef[] = [];
    for (const doc of docs) {
        for (const url of doc.images ?? []) {
            if (url && !seen.has(url)) { seen.add(url); media.push({ kind: "image", url }); }
        }
        if (doc.video && !seen.has(doc.video)) { seen.add(doc.video); media.push({ kind: "video", url: doc.video }); }
    }
    return media;
}

/**
 * One version per staged post: the draft where there is one (what the
 * publish route reads first), otherwise the published document — never both,
 * which would mix a re-staged row's new images with its old ones. In the
 * order the row's `Sanity Sync` lists them.
 */
export function preferDrafts<T extends { _id: string }>(docs: T[], ids: string[]): T[] {
    const byId = new Map(docs.map((d) => [d._id, d]));
    return ids.map((id) => byId.get(`drafts.${id}`) ?? byId.get(id)).filter((d): d is T => Boolean(d));
}

const stagedIds = (sanitySync: string): string[] =>
    sanitySync.split(",").map((s) => s.trim().replace(/^drafts\./, "")).filter(Boolean);

/** The row's posts that wait for JJ to look on Buffer. */
export function heldPosts(sanitySync: string, docs: PostRecord[]): HeldPost[] {
    const byId = new Map(docs.map((d) => [d._id, d]));
    return withOtherFormats(stagedIds(sanitySync))
        .filter((id) => isHeld(byId.get(`drafts.${id}`), byId.get(id)))
        .map((id) => ({ sanityId: id, platform: platformLabel(id), message: heldMessage(id), reason: (byId.get(`drafts.${id}`) ?? byId.get(id))?.buffer?.lastError ?? null }));
}

export async function readHeld(sanitySync: string): Promise<Pick<CalendarRow, "held" | "heldUnreadable">> {
    const ids = stagedIds(sanitySync);
    if (ids.length === 0) return {};
    try {
        const docs = await ggomedRawClient.fetch<PostRecord[]>(
            `*[_id in $ids]{ _id, status, buffer{postId, status, lastError, lastAttemptedAt} }`,
            { ids: recordIds(ids) });
        const held = heldPosts(sanitySync, docs);
        return held.length > 0 ? { held } : {};
    } catch {
        return { heldUnreadable: true };
    }
}

/** The staged posts of an approved row, exactly as the publish route will read them. */
export async function stagedPosts(sanitySync: string): Promise<StagedPost[]> {
    const ids = sanitySync.split(",").map((s) => s.trim().replace(/^drafts\./, "")).filter(Boolean);
    if (ids.length === 0) return [];
    const fetched = await ggomedRawClient.fetch<{
        _id: string; platform: string | null; format: string | null; caption: string | null;
        hashtags: string[] | null; storyLinkUrl: string | null; images: (string | null)[] | null; video: string | null;
        youtubeTitle: string | null; containsSyntheticMedia: boolean | null;
    }[]>(
        `*[_id in $ids]{ _id, platform, format, caption, hashtags, storyLinkUrl, "images": mediaItems[].asset->url, "video": videoUrl, youtubeTitle, containsSyntheticMedia }`,
        { ids: ids.flatMap((id) => [`drafts.${id}`, id]) }
    );
    return preferDrafts(fetched, ids).map((d) => ({
        platform: d.platform ?? "",
        format: d.format,
        caption: d.caption ?? "",
        hashtags: Array.isArray(d.hashtags) ? d.hashtags : [],
        storyLinkUrl: d.storyLinkUrl,
        images: (d.images ?? []).filter((u): u is string => Boolean(u)).map((url) => ({ kind: "image" as const, url })),
        video: d.video ? { kind: "video" as const, url: d.video } : null,
        youtubeTitle: typeof d.youtubeTitle === "string" ? d.youtubeTitle : null,
        containsSyntheticMedia: d.containsSyntheticMedia === true,
    }));
}

// Staging's `isSyntheticVideo` (ernesto-agents-house notion-to-sanity-sync.js):
// Ginevra's generative reels, which YouTube asks to be labelled.
const SYNTHETIC_ASSET_TYPES = new Set(["Generative Reel"]);
const SYNTHETIC_SOURCE_SKILLS = new Set(["Ginevra", "ginevra-la-generativa"]);
export function isSyntheticAsset(asset: { assetType: string | null; sourceSkill: string | null }): boolean {
    return SYNTHETIC_ASSET_TYPES.has(asset.assetType ?? "") || SYNTHETIC_SOURCE_SKILLS.has(asset.sourceSkill ?? "");
}

/** Staging's `classifyMediaFormat`, by the Media Asset's Format select. */
export function classifyMediaFormat(format: string | null): "image" | "video" | "other" {
    const f = (format ?? "").toLowerCase();
    if (f === ".mov" || f === ".mp4") return "video";
    if (f === ".png" || f === ".jpg" || f === ".jpeg" || f === ".svg") return "image";
    return "other";
}

/**
 * The media a Review row will be staged with, chosen as staging chooses
 * them (ernesto-agents-house operations/notion-to-sanity-sync.js): every
 * registered Media Asset in order, kept or left out by its Format select,
 * read from its File Location; a story with no image takes its card. What
 * the cockpit cannot show is counted, not silently dropped.
 */
async function resolvePostMedia(props: Props, context: ReadContext): Promise<{
    media: MediaRef[]; unavailable: number; ignored: number;
}> {
    const media: MediaRef[] = [];
    let unavailable = 0;
    let ignored = 0;
    const assets = await mapLimit(relationIds(props, "Media Assets"), NOTION_CONCURRENCY, async (id) => {
        try {
            const page = await readPage(id, context);
            return {
                location: propText(page.properties, "File Location"),
                format: propText(page.properties, "Format"),
                platform: propText(page.properties, "Platform"),
                assetType: propText(page.properties, "Asset Type"),
                sourceSkill: propText(page.properties, "Source Skill"),
            };
        } catch { return null; }
    });
    for (const asset of assets) {
        if (!asset) { unavailable += 1; continue; }
        const kind = classifyMediaFormat(asset.format);
        if (kind === "other") { ignored += 1; continue; }
        const url = previewableUrl(asset.location, kind);
        if (!url) { unavailable += 1; continue; }
        const synthetic = kind === "video" && isSyntheticAsset(asset);
        media.push({ kind, url, ...(asset.platform ? { platform: asset.platform } : {}), ...(synthetic ? { synthetic: true as const } : {}) });
    }
    // Staging uses the card for stories only (notion-to-sanity-sync.js).
    if (propText(props, "Content Type") === "Story" && !media.some((m) => m.kind === "image")) {
        const cardUrl = propText(props, "Card URL");
        if (cardUrl) {
            try {
                const host = new URL(cardUrl).hostname;
                if (host === "ggomed.co.uk" || host.endsWith(".ggomed.co.uk")) media.push({ kind: "image", url: cardUrl });
                else unavailable += 1;
            } catch { unavailable += 1; }
        }
    }
    return { media, unavailable, ignored };
}

/** A File Location the page can show: a local file in the media roots, or a hosted copy on a trusted host. */
function previewableUrl(location: string | null, kind: "image" | "video"): string | null {
    if (!location) return null;
    const local = /^file:\/\/(\/.+)$/i.exec(location.trim());
    if (local) {
        let p = local[1];
        try { p = decodeURIComponent(p); } catch { /* keep raw */ }
        const resolved = resolveLocalMediaPath(p);
        if (!isPathWithinRoots(resolved) || !fs.existsSync(resolved)) return null;
        // The media route serves only these types; anything else would show broken.
        const ext = path.extname(p).toLowerCase();
        if (kind === "image" ? !IMAGE_EXTS.has(ext) : !VIDEO_EXTS.has(ext)) return null;
        return kind === "image" ? MEDIA_URL(p) : VIDEO_URL(p);
    }
    try {
        const u = new URL(location.trim());
        if (u.protocol === "https:" && HOSTED_MEDIA_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith("." + h))) return u.toString();
    } catch { /* not a URL */ }
    return null;
}

/** Desk types whose body is scanned for the calendar row it speaks of. */
const EDITORIAL_LOOKUP_TYPES = new Set(["publish-approval", "clip-script", "long-video-proposal"]);

/** Hosts whose media a desk row may embed when the local file is absent. */
const HOSTED_MEDIA_HOSTS = ["cdn.sanity.io", "ggomed.co.uk"];
const HOSTED_MEDIA_RE = /https:\/\/[^\s<>"')]+\.(?:mp4|mov|m4v|webm|jpg|jpeg|png|webp|gif)(?:\?[^\s<>"')]*)?/gi;
const LOCAL_MEDIA_RE = /file:\/\/(\/[^\s<>"')]+\.(?:mp4|mov|m4v|webm|jpg|jpeg|png|webp|gif))/gi;

/** Local stills referenced in `text` that exist on this machine. */
function localImagesFromText(text: string): MediaRef[] {
    const out: MediaRef[] = [];
    for (const m of text.matchAll(LOCAL_MEDIA_RE)) {
        let p = m[1];
        try { p = decodeURIComponent(p); } catch { /* keep raw */ }
        if (!IMAGE_EXTS.has(path.extname(p).toLowerCase())) continue;
        const local = resolveLocalMediaPath(p);
        if (!isPathWithinRoots(local) || !fs.existsSync(local)) continue;
        out.push({ kind: "image", url: MEDIA_URL(p) });
    }
    return out;
}

/** Hosted copies (Sanity CDN, the site) named in `text` — the fallback when
 *  the local file is not on this machine, as on the VPS. */
function hostedMediaFromText(text: string): MediaRef[] {
    const out: MediaRef[] = [];
    for (const m of text.matchAll(HOSTED_MEDIA_RE)) {
        try {
            const u = new URL(m[0]);
            if (!HOSTED_MEDIA_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith("." + h))) continue;
            const ext = path.extname(u.pathname).toLowerCase();
            out.push({ kind: IMAGE_EXTS.has(ext) ? "image" : "video", url: u.toString() });
        } catch { /* not a URL — skip */ }
    }
    return out;
}

const NOTION_ID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const bareId = (id: string) => id.replace(/-/g, "").toLowerCase();
const MAX_BODY_IDS = 4;

/** The assets of the Calendar Rows a desk row points at (reel, cover, slides).
 *  The girls name the calendar row two ways: the "Calendar Row" relation, or
 *  its page id written in the body ("4 slides landed in Review on Content
 *  Calendar row 3acd…"). Both are followed; only pages that live in the
 *  Content Calendar count, and each page is fetched once per load. */
async function calendarRowMedia(props: Props, bodyText: string, memo: Map<string, Promise<MediaRef[] | null>>, context: ReadContext): Promise<{ media: MediaRef[]; ids: string[] }> {
    const calendarDb = bareId(notionConfig.dbs.contentCalendar());
    const ids = new Set<string>(relationIds(props, "Calendar Row").map(bareId));
    for (const m of bodyText.matchAll(NOTION_ID_RE)) {
        if (ids.size >= MAX_BODY_IDS + relationIds(props, "Calendar Row").length) break;
        ids.add(bareId(m[0]));
    }
    if (ids.size === 0) return { media: [], ids: [] };
    // null = not a Calendar page (or unreadable); [] = a Calendar page without media.
    const fetchOne = (id: string): Promise<MediaRef[] | null> => {
        const cached = memo.get(id);
        if (cached) return cached;
        const task = (async () => {
            try {
                const page = await readPage(id, context);
                const parent = page.parent.type === "database_id" ? bareId(page.parent.database_id) : "";
                if (parent !== calendarDb) return null;
                return await resolveRowMedia(page.properties, context);
            } catch { return null; }
        })();
        memo.set(id, task);
        return task;
    };
    const list = [...ids];
    const nested = await mapLimit(list, NOTION_CONCURRENCY, fetchOne);
    return {
        media: nested.flatMap((m) => m ?? []),
        ids: list.filter((_, i) => nested[i] !== null),
    };
}


/* ── The three families ──────────────────────────────────────────────── */

async function loadDeskRows(context: ReadContext): Promise<DeskRow[]> {
    const rows = await queryAll(
        notionConfig.dbs.ernestoDesk(),
        orStatus(OPEN_DESK_STATES),
        [{ property: "Priority", direction: "ascending" }]
    );
    rememberPages(rows, context);
    // One fetch per calendar page across the whole desk, however many rows name it.
    const calendarMemo = new Map<string, Promise<MediaRef[] | null>>();
    return mapLimit(rows, NOTION_CONCURRENCY, async (row) => {
        const type = propText(row.properties, "Type") || "other";
        const status = propText(row.properties, "Status");
        const pendingQuestion = status === "Pending" && deskFamily(type) === "question";
        let body: BodyRead = { text: "", complete: false };
        try { body = await context.body(row, pendingQuestion); } catch { context.failedReads += 1; }
        const bodyText = body.text;

        const locations = await fileLocationsOf(relationIds(row.properties, "Media Assets"), context);
        const candidatePaths = extractVideoPaths(bodyText);
        for (const loc of locations) candidatePaths.push(...extractVideoPaths(loc));

        const seen = new Set<string>();
        const videos: VideoRef[] = [];
        for (const p of candidatePaths) {
            if (seen.has(p)) continue;
            seen.add(p);
            const local = resolveLocalMediaPath(p);
            if (!isPathWithinRoots(local) || !fs.existsSync(local)) continue;
            const mtimeMs = fs.statSync(local).mtimeMs;
            videos.push({
                url: VIDEO_URL(p),
                name: path.basename(p),
                path: p,
                ageDays: Math.floor((Date.now() - mtimeMs) / 86_400_000),
            });
        }

        // Stills named in the body or in the assets, the Calendar Row's own
        // media (reel, cover, carousel slides), and — only when nothing local
        // resolved on this machine — the hosted copies the body names.
        const media: MediaRef[] = [];
        const known = new Set<string>(videos.map((v) => v.url));
        const add = (refs: MediaRef[]) => {
            for (const ref of refs) {
                if (known.has(ref.url)) continue;
                known.add(ref.url);
                media.push(ref);
            }
        };
        add(localImagesFromText([bodyText, ...locations].join("\n")));
        // Following ids named in the body costs a page read each: only the
        // editorial types earn it, questions keep their relation-only path.
        const follow = EDITORIAL_LOOKUP_TYPES.has(type) ? bodyText : "";
        let calendarRowIds: string[] = [];
        try {
            const linked = await calendarRowMedia(row.properties, follow, calendarMemo, context);
            add(linked.media);
            calendarRowIds = linked.ids;
        } catch { /* enrichment only */ }
        if (videos.length === 0 && media.length === 0) add(hostedMediaFromText(bodyText));

        const fullQuestion = pendingQuestion && videos.length === 0 && media.length === 0;

        return {
            rowId: row.id,
            url: row.url,
            title: propText(row.properties, "Item") || "(untitled)",
            type: propText(row.properties, "Type") || "other",
            status,
            priority: propText(row.properties, "Priority") || "Normal",
            due: propText(row.properties, "Due"),
            correction: propText(row.properties, "Correction") || "",
            body: fullQuestion ? bodyText : bodyText.slice(0, DESK_BODY_PREVIEW_LENGTH),
            ...(fullQuestion ? { bodyComplete: body.complete === true, bodyLinks: body.links } : {}),
            videos,
            media,
            calendarRowIds,
        };
    });
}

/** Only rows that still wait on JJ: Pending, playable, gate-bound or fresh. */
export function wallFromDeskRows(deskRows: DeskRow[], freshDays = FRESH_DAYS): DeskRow[] {
    return deskRows.filter((r) => {
        if (r.status !== "Pending") return false;
        if (r.videos.length === 0) return false;
        const newestAge = Math.min(...r.videos.map((v) => v.ageDays));
        return r.type === "publish-approval" || newestAge <= freshDays;
    });
}

/** The active Calendar rows, read fresh and remembered for this crawl before
 *  the desk looks any up: assets are attached to a row from the asset's
 *  side, which need not bump the row's last_edited_time, so a desk card must
 *  not see an older cached copy of a row this query has just read. */
async function queryActiveCalendar(context: ReadContext): Promise<PageObjectResponse[]> {
    const rows = await queryAll(notionConfig.dbs.contentCalendar(), orStatus(ACTIVE_CALENDAR_STATES));
    rememberPages(rows, context);
    return rows;
}

async function loadCalendarRows(rows: PageObjectResponse[], context: ReadContext): Promise<CalendarRow[]> {
    const readable = rows.filter((row) => !isAwaitingStaging(row));
    return mapLimit(readable, NOTION_CONCURRENCY, async (row) => {
        const status = propText(row.properties, "Status");
        return {
            rowId: row.id,
            title: propText(row.properties, "Topic Title") || "(untitled)",
            topicTitle: propText(row.properties, "Topic Title") || "",
            contentType: propText(row.properties, "Content Type"),
            status,
            platforms: propText(row.properties, "Platform"),
            date: propText(row.properties, "Date"),
            variant: propText(row.properties, "Variant"),
            caption: propText(row.properties, "Caption") || "",
            hashtags: propText(row.properties, "Hashtags") || "",
            notes: propText(row.properties, "Notes") || "",
            sourceUrl: propText(row.properties, "Source URL"),
            createdAt: row.created_time,
            canva: propText(row.properties, "Canva Link"),
            hasAssets:
                relationIds(row.properties, "Media Assets").length > 0 ||
                Boolean(propText(row.properties, "Card URL")),
            // Inline media only where JJ decides — resolving assets for every
            // Draft row was most of the old load time. Review rows show the
            // files the team registered; approved, staged rows show what
            // Buffer will receive, falling back to the registered files.
            ...(status === "Review"
                ? await (async () => {
                    const r = await resolvePostMedia(row.properties, context);
                    return { media: r.media, mediaUnavailable: r.unavailable, mediaIgnored: r.ignored };
                })()
                : status === "Approved"
                    ? await (async () => {
                        // What Buffer will receive, read once from the staged posts;
                        // the registered files only if Sanity cannot be read.
                        try {
                            const staged = await stagedPosts(propText(row.properties, "Sanity Sync") || "");
                            if (staged.length > 0) {
                                const seen = new Set<string>();
                                const media: MediaRef[] = [];
                                for (const p of staged) for (const m of [...p.images, ...(p.video ? [p.video] : [])]) {
                                    if (!seen.has(m.url)) { seen.add(m.url); media.push(m); }
                                }
                                return { media, staged };
                            }
                        } catch { /* reported below */ }
                        // The staged version cannot be read: show the row as staging
                        // would compose it, and say plainly that this is not the
                        // staged copy, so nobody mistakes it for what Buffer sends.
                        const r = await resolvePostMedia(row.properties, context);
                        return { media: r.media, mediaUnavailable: r.unavailable, mediaIgnored: r.ignored, stagedUnreadable: true };
                    })()
                    : { media: [] as MediaRef[] }),
            url: row.url,
            orderedBy: propText(row.properties, "Ordered By"),
            sanitySync: propText(row.properties, "Sanity Sync") || "",
            ...(status === "Review" || status === "Approved" ? await readHeld(propText(row.properties, "Sanity Sync") || "") : {}),
        };
    });
}

/** An approved row nothing has staged: no longer on the register, still waiting for its files. */
export function isAwaitingStaging(row: { properties: Props }): boolean {
    return propText(row.properties, "Status") === "Approved" && !propText(row.properties, "Sanity Sync");
}

async function loadAwaitingStaging(rows: PageObjectResponse[], context: ReadContext) {
    return mapLimit(rows.filter(isAwaitingStaging), NOTION_CONCURRENCY, async (row) => ({
        rowId: row.id,
        media: (await resolvePostMedia(row.properties, context)).media,
    }));
}

async function loadWebsiteReview(warnings: string[], context: ReadContext): Promise<WebsiteArticle[]> {
    let dbId: string;
    try {
        dbId = notionConfig.dbs.contentAssetHouse();
    } catch {
        warnings.push("NOTION_CONTENT_ASSET_DB non configurato — la sezione website è vuota.");
        return [];
    }
    const rows = await queryAll(dbId, orStatus(WEBSITE_REVIEW_STATES));
    rememberPages(rows, context);
    const articles: WebsiteArticle[] = await mapLimit(rows, NOTION_CONCURRENCY, async (row) => {
        const fetched = await mapLimit(
            relationIds(row.properties, "Content Needs"),
            NOTION_CONCURRENCY,
            async (relId): Promise<WebsiteArticle["proposals"][number] | null> => {
                try {
                    const need = await readPage(relId, context);
                    const actionStatus = propText(need.properties, "Action Status");
                    if (actionStatus === "Done") return null;
                    return {
                        need: propText(need.properties, "Need") || "(untitled)",
                        details: readableDetails(propText(need.properties, "Details")).slice(0, 2000),
                        actionStatus,
                        url: need.url,
                    };
                } catch { return null; /* a missing need yields no proposal */ }
            }
        );
        const proposals = fetched.filter((p): p is WebsiteArticle["proposals"][number] => p !== null);
        const patch = findPatchForAsset(row.id);
        return {
            rowId: row.id,
            title: propText(row.properties, "Title") || "(untitled)",
            status: propText(row.properties, "Status"),
            category: propText(row.properties, "Medical Category"),
            reviewDue: propText(row.properties, "Review Due"),
            lastReviewed: propText(row.properties, "Last Reviewed"),
            liveUrl: propText(row.properties, "Live URL"),
            url: row.url,
            proposals,
            patch: patch ? {
                id: patch.id,
                title: patch.title || null,
                rationale: patch.rationale || null,
                sources: patch.sources || [],
                operations: operationViews(patch),
                sanityDocId: patch.sanityDocId,
                batch: patch.batch,
            } : null,
        };
    });

    // A card must stop asking for a decision once Sanity says the work is
    // done: draft carrying the patch → awaiting-publish; published carrying
    // it → dropped entirely.
    const patched = articles.filter((a) => a.patch);
    if (patched.length > 0) {
        const ids = patched.flatMap((a) => [a.patch!.sanityDocId, `drafts.${a.patch!.sanityDocId}`]);
        let docs: Record<string, unknown>[] = [];
        try {
            docs = await ggomedRawClient.fetch<Record<string, unknown>[]>("*[_id in $ids]", { ids });
        } catch (err) {
            warnings.push(`Verifica patch su Sanity fallita — le card tengono i bottoni (${err instanceof Error ? err.message : String(err)})`);
        }
        const byId = new Map(docs.map((d) => [d._id as string, d]));
        for (const a of patched) {
            const full: PreparedPatch | null = findPatchForAsset(a.rowId);
            if (!full) continue;
            const field = full.contentField || "content";
            const draft = byId.get(`drafts.${full.sanityDocId}`);
            const published = byId.get(full.sanityDocId);
            if (draft && patchAlreadyApplied(draft, full, field)) {
                a.patchState = "awaiting-publish";
                a.draftId = `drafts.${full.sanityDocId}`;
                if (typeof draft._type === "string" && draft._type) a.draftType = draft._type;
            } else if (published && patchAlreadyApplied(published, full, field)) {
                a.patchState = "published";
            } else if (!draft && published && staleOperations(published, full, field) > 0) {
                // Written against an older page: not JJ's to seal; Edmondo re-bases it.
                a.patchState = "stale";
            }
        }
    }
    return articles.filter((a) => a.patchState !== "published");
}

/* ── Snapshot cache ──────────────────────────────────────────────────── */

const CACHE_TTL_MS = Number(process.env.REVIEW_DASHBOARD_CACHE_MS) || 5 * 60 * 1000;
let stateCache: { data: Omit<CancelloState, "cached">; at: number } | null = null;
let stateInflight: { promise: Promise<CancelloState>; fresh: boolean } | null = null;

export function invalidateCancelloCache(): void {
    invalidateSnapshots();
    stateCache = null;
    stateInflight = null;
    // The body and linked-page caches are left alone: bodies are checked
    // against each row's revision, linked pages against Notion's "edited
    // since" before every crawl, so a decision's own writes are seen by the
    // next crawl. Cutting running crawls off from them made the crawl a
    // fenced snapshot waits for a full one: minutes, not seconds.
}

/** Forget every read this process holds (tests; an operator's clean slate). */
export function resetCancelloCaches(): void {
    invalidateCancelloCache();
    bodyCache.clear();
    pageCache.clear();
    forgetCrawl();
    caches.keptAt = 0;
}

export async function loadCancelloState({ refresh = false, revalidate = false } = {}): Promise<CancelloState> {
    if (snapshotsEnabled()) {
        const data = await snapshot("cancello", () => {
            if (refresh) bodyCache.clear();
            return buildCancelloState(refresh);
        }, {
            ttlMs: CACHE_TTL_MS, revalidate: refresh || revalidate, force: refresh,
            valid: (state) => Array.isArray(state.desk) && Array.isArray(state.wall) &&
                Array.isArray(state.calendar) && Array.isArray(state.website) &&
                Array.isArray(state.warnings) && state.warnings.every((w) => w.includes("Story duplicate nascoste")),
        });
        return { ...data, cached: !refresh && !revalidate };
    }
    if (!refresh && !revalidate && stateCache && Date.now() - stateCache.at < CACHE_TTL_MS) {
        return { ...stateCache.data, cached: true };
    }
    // Concurrent callers (sidebar + page on the same navigation) share one
    // crawl instead of each starting their own.
    if (stateInflight && (!refresh || stateInflight.fresh)) return stateInflight.promise;
    if (refresh) bodyCache.clear();
    const promise = buildCancelloState(refresh)
        .then((state) => {
            if (stateInflight?.promise === promise) {
                stateCache = { data: state, at: Date.now() };
            }
            return state;
        })
        .finally(() => {
            if (stateInflight?.promise === promise) stateInflight = null;
        });
    stateInflight = { promise, fresh: refresh };
    return promise;
}

/**
 * Raised when the state is not ready within a reader's deadline — a cold
 * crawl (after a restart, or "Rileggi") takes minutes. The crawl itself
 * carries on and lands in the snapshot; only this wait is abandoned, so the
 * reader can say so plainly instead of hanging.
 */
export class CancelloStateTimeoutError extends Error {
    readonly name = "CancelloStateTimeoutError";
    constructor(readonly timeoutMs: number) {
        super(`Lo stato del Cancello non è pronto entro ${Math.round(timeoutMs / 1000)} s: ` +
            "la lettura di Notion è ancora in corso e continua in background. Riprova tra poco.");
    }
}

/** Default deadline for an interactive read: long enough for a rebuild from
 *  what changed, short enough that a cold crawl is reported, not waited out. */
export const CANCELLO_STATE_TIMEOUT_MS = Number(process.env.COCKPIT_CANCELLO_STATE_TIMEOUT_MS) || 25_000;

export function loadCancelloStateWithin(
    timeoutMs: number = CANCELLO_STATE_TIMEOUT_MS,
    options: { refresh?: boolean; revalidate?: boolean } = {},
): Promise<CancelloState> {
    let expired = false;
    const load = (async () => {
        for (;;) {
            try {
                return await loadCancelloState(options);
            } catch (err) {
                // A decision fenced the crawl this read had joined: the
                // replacement is the state to wait for, within the same deadline.
                if (!(err instanceof SnapshotInvalidatedError) || expired) throw err;
            }
        }
    })();
    // The crawl may still fail after the deadline: nobody awaits it then.
    load.catch(() => {});
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            expired = true;
            reject(new CancelloStateTimeoutError(timeoutMs));
        }, timeoutMs);
    });
    return Promise.race([load, deadline]).finally(() => clearTimeout(timer));
}

async function buildCancelloState(refresh: boolean): Promise<CancelloState> {
    recallCrawl(refresh);
    try {
        return await crawlCancelloState(refresh);
    } finally {
        // Kept even when the crawl fails: what it did read shortens the next.
        keepCrawl();
    }
}

async function crawlCancelloState(refresh: boolean): Promise<CancelloState> {
    const readBody = bodyCache.reader(refresh);
    if (refresh) pageCache.clear();
    // Bound to this crawl before the check, so an explicit full re-read
    // (clear) landing during the check cuts it off.
    const linked = pageCache.reader();
    if (!refresh) await pageCache.validate(editedSince);
    const context: ReadContext = {
        failedReads: 0,
        pages: new Map(),
        linked,
        body: (row, requireCoverage) => readBody(row.id, row.last_edited_time, () => pageBodyText(row.id), requireCoverage),
    };
    const warnings: string[] = [];
    const [[desk, calendar, awaitingStaging], website] = await Promise.all([
        queryActiveCalendar(context).then((rows) => Promise.all([
            loadDeskRows(context),
            loadCalendarRows(rows, context),
            loadAwaitingStaging(rows, context),
        ])),
        loadWebsiteReview(warnings, context),
    ]);
    if (context.failedReads) warnings.push(`${context.failedReads} letture di testo o media non riuscite; rileggi prima di decidere.`);
    const selectedCalendar = selectCalendarRowsForGate(calendar);
    if (selectedCalendar.suppressed > 0) {
        warnings.push(
            `${selectedCalendar.suppressed} Story duplicate nascoste dal Cancello: stessa Source URL entro 30 giorni.`
        );
    }
    const data = {
        wall: wallFromDeskRows(desk),
        desk,
        calendar: selectedCalendar.rows,
        website,
        awaitingStaging,
        generatedAt: new Date().toISOString(),
        warnings,
    };
    return { ...data, cached: false };
}
