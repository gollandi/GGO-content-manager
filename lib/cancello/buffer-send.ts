/**
 * The Buffer hand-off — the leg that turns JJ's approval of a Content
 * Calendar row into scheduled posts, replacing the house's retired
 * `social-approved-publish` (ernesto-agents-house dd55354, 2026-09-08).
 *
 * Who authorises a send (JJ, 27 November 2026, replacing his 26 September
 * rule): JJ's approval, for every row. Whoever proposed the post — the
 * social media manager, the house, JJ himself — his click is the publish act
 * and nothing else is asked of him. The click sends at once when the house
 * has staged the drafts; otherwise the sweep sends the row once staging
 * lands, recognising the approval by the send order the click recorded on
 * the cockpit's own disk (send-orders.ts; never read from Notion text,
 * which several house writers append to). Rows approved before this rule
 * have no order and still go only on "Invia a Buffer". A row whose
 * `Ordered By` is JJ is sent as before.
 *
 * Published means published in Studio (JJ, 27 November 2026: "published e'
 * una caratteristica di studio, non di buffer"): once Buffer has the post,
 * the cockpit sets the socialPost's status to `published` and publishes the
 * document, so the site's Social Planner shows it as such. Buffer's own
 * delivery state stays in `buffer.status`.
 *
 * The route is the site's own `/api/social-posts/publish` (the path the
 * Studio's "Send to Buffer" action uses): it requires `status == approved`,
 * refuses a post that already carries a Buffer id (409), and hands the post
 * to Buffer. The route does not write back; this module does, with the same
 * fields the Studio action writes.
 *
 * No duplicate can leave here:
 *  1. a post already published, or carrying a Buffer id that did not fail,
 *     is skipped;
 *  2. before the call the draft is locked (`buffer.status = sending`) with
 *     an optimistic revision check, so two concurrent sends cannot both pass;
 *  3. a post found in `sending` is never retried automatically — a crash
 *     between the call and the write-back would otherwise send it twice —
 *     and is reported for a human look instead; a call that ended with no
 *     certain answer (anything but a 4xx refusal) keeps the lock for the same reason, and
 *     only JJ's answer lifts it (settlePost);
 *  4. a platform that has this row's post under another format is not sent
 *     the new one.
 *
 * The cockpit writes drafts.*, and publishes a socialPost document only after
 * Buffer has accepted it on JJ's approval (sanity/social-publish.ts).
 */
import { notion } from "../notion/client";
import { notionConfig, sanityGgomedWriteConfig } from "../config";
import { multiSelect, prop, relationIds, richText, select } from "../notion/extract";
import { fetchByIds, patchDraft, patchDraftIfRevision } from "../sanity/write-client";
import { publishSocialPost } from "../sanity/social-publish";
import {
    alreadySent, heldMessage, isHeld, isRefusal, otherFormatIds, platformLabel, recordIds, withOtherFormats,
} from "./post-state";
import { isMetaDestination, sameMetaSelection, type MetaDestination } from "./meta-destinations";
import { readLinkedInDestination, readMetaDestinations, sendOrderIds, sendOrderKey, withdrawSendOrder } from "./send-orders";

import type { LinkedInDestination } from "./linkedin-destination";

type Props = Parameters<typeof prop>[0];

export interface CalendarRowFacts {
    rowId: string;
    title: string;
    status: string | null;
    orderedBy: string | null;
    platforms: string[];
    /** Bare socialPost ids (no drafts. prefix) from `Sanity Sync`. */
    sanityIds: string[];
    topicIds: string[];
}

export interface SocialDoc {
    _id: string;
    _rev: string;
    status?: string | null;
    scheduledFor?: string | null;
    buffer?: {
        postId?: string | null;
        status?: string | null;
        lastError?: string | null;
        lastAttemptedAt?: string | null;
    } | null;
}

export interface SitePayload {
    status?: string;
    remoteStatus?: string;
    shareMode?: string;
    postId?: string;
    channelId?: string;
    channelService?: string;
    externalLink?: string;
    dueAt?: string;
    sentAt?: string;
    attemptedAt?: string;
}

export type SiteResult =
    | { kind: "ok"; payload: SitePayload }
    | { kind: "conflict" }
    | { kind: "error"; status: number; message: string };

export type PostOutcome =
    | "sent"
    | "already-sent"
    | "deferred"
    | "stuck"
    | "concurrent"
    | "missing"
    | "failed";

export interface PostResult {
    sanityId: string;
    outcome: PostOutcome;
    intent?: "queue" | "publishNow";
    detail?: string;
    bufferStatus?: string;
}

export type RowOutcome =
    | "not-approved"
    | "awaiting-staging"
    | "handed-off"
    | "partial";

export interface RowResult {
    rowId: string;
    title: string;
    outcome: RowOutcome;
    posts: PostResult[];
    calendarStatus?: string;
    topicsClosed?: string[];
}

export interface SendDeps {
    getRow(rowId: string): Promise<CalendarRowFacts>;
    fetchDocs(ids: string[]): Promise<SocialDoc[]>;
    lock(id: string, rev: string, set: Record<string, unknown>): Promise<unknown>;
    writeBack(id: string, set: Record<string, unknown>): Promise<unknown>;
    postToSite(sanityId: string, action: "queue" | "publishNow", linkedinDestination?: LinkedInDestination): Promise<SiteResult>;
    metaDestinations?(rowId: string): MetaDestination[] | undefined;
    linkedinDestination?(rowId: string): LinkedInDestination | undefined;
    setRowStatus(rowId: string, status: string): Promise<unknown>;
    /** Publish the socialPost in Studio: drafts.<id> becomes <id>. */
    publish(sanityId: string): Promise<unknown>;
    getTopicStatus(topicId: string): Promise<string | null>;
    setTopicStatus(topicId: string, status: string): Promise<unknown>;
    now(): Date;
}

/**
 * A future slot is honoured through Buffer's scheduler; a slot already past
 * (or none) goes out now — the house's retired publisher did the same.
 */
export function pickIntent(scheduledFor: string | null | undefined, now: Date): "queue" | "publishNow" {
    if (!scheduledFor) return "publishNow";
    const slot = new Date(scheduledFor);
    if (Number.isNaN(slot.getTime()) || slot <= now) return "publishNow";
    return "queue";
}

export { alreadySent };

export function isOrderedByJJ(row: Pick<CalendarRowFacts, "orderedBy">): boolean {
    return row.orderedBy === "JJ";
}

const CLOSED_TOPIC_STATES = new Set(["Done"]);

export interface SendOptions {
    /**
     * Rows allowed to go out immediately in this call — no output leaves as a
     * block (JJ, 2026-08-13). One row's platforms (Instagram + Facebook of the
     * same carousel) count once; future-dated posts are not counted at all,
     * because Buffer's own slots already space them.
     */
    budget?: { immediate: number };
    /** A post whose last attempt failed is retried only on JJ's click, never by the sweep. */
    retryFailed?: boolean;
    linkedinDestination?: LinkedInDestination;
}

export async function sendRow(
    rowId: string,
    deps: SendDeps,
    { budget = { immediate: 1 }, retryFailed = true, linkedinDestination }: SendOptions = {}
): Promise<RowResult> {
    const row = await deps.getRow(rowId);
    const base = { rowId, title: row.title };
    if (row.status !== "Approved") return { ...base, outcome: "not-approved", posts: [] };
    if (row.sanityIds.length === 0) return { ...base, outcome: "awaiting-staging", posts: [] };

    // Before any lock or provider call, enforce the choice even on a later retry.
    // The Calendar check also covers the interval before the order is saved.
    const calendarMeta = row.platforms.filter(isMetaDestination);
    const stagedMeta = [...new Set(row.sanityIds.map(platformLabel).filter(isMetaDestination))];
    const approvedMeta = deps.metaDestinations?.(rowId);
    if ((calendarMeta.length > 0 && stagedMeta.some((channel) => !calendarMeta.includes(channel)))
        || (approvedMeta && (!sameMetaSelection(approvedMeta, calendarMeta) || !sameMetaSelection(approvedMeta, stagedMeta)))) {
        return { ...base, outcome: "partial", posts: row.sanityIds.map((sanityId) => ({
            sanityId, outcome: "stuck", detail: "Le versioni preparate non corrispondono alle destinazioni approvate. Nessun invio eseguito.",
        })) };
    }

    // A rework that changes the content type gives a platform's post a new id,
    // which knows nothing of the one already out: read those too.
    const otherFormats = (id: string) => otherFormatIds(id).filter((other) => !row.sanityIds.includes(other));
    const docs = await deps.fetchDocs(recordIds(row.sanityIds));
    const byId = new Map(docs.map((d) => [d._id, d]));
    const posts: PostResult[] = [];
    let rowUsedImmediate = false;

    for (const id of row.sanityIds) {
        const draft = byId.get(`drafts.${id}`);
        const published = byId.get(id);
        if (alreadySent(draft) || alreadySent(published)) {
            // Buffer has it, but an earlier Studio publish failed: the draft
            // still carries status "published" with no published twin. Publish
            // it now, so the planner catches up without a second send.
            if (draft && !published && draft.status === "published" && (draft.buffer?.postId || draft.buffer?.status === "queued")) {
                try {
                    await deps.publish(id);
                    posts.push({ sanityId: id, outcome: "already-sent", bufferStatus: draft.buffer?.status ?? undefined, detail: "published in Studio now" });
                } catch (err) {
                    posts.push({ sanityId: id, outcome: "already-sent", bufferStatus: draft.buffer?.status ?? undefined,
                        detail: `sent, but not published in Studio: ${err instanceof Error ? err.message : String(err)}` });
                }
                continue;
            }
            posts.push({
                sanityId: id,
                outcome: "already-sent",
                bufferStatus: (alreadySent(published) ? published : draft)?.buffer?.status ?? undefined,
            });
            continue;
        }
        if (isHeld(draft, published)) {
            posts.push({ sanityId: id, outcome: "stuck", detail: heldMessage(id) });
            continue;
        }
        if (!draft) {
            posts.push({ sanityId: id, outcome: "missing", detail: "no staged draft for this id" });
            continue;
        }
        const inDoubt = otherFormats(id).find((other) => isHeld(byId.get(`drafts.${other}`), byId.get(other)));
        if (inDoubt) {
            posts.push({ sanityId: id, outcome: "stuck", detail: heldMessage(inDoubt) });
            continue;
        }
        const gone = otherFormats(id).find((other) => alreadySent(byId.get(`drafts.${other}`)) || alreadySent(byId.get(other)));
        if (gone) {
            posts.push({
                sanityId: id,
                outcome: "stuck",
                detail: `${platformLabel(id)} ha già ricevuto questo post in un altro formato (${gone.slice(gone.lastIndexOf("-") + 1)}): `
                    + `non lo mando due volte. Rimanda la riga e togli ${platformLabel(id)} dalle piattaforme.`,
            });
            continue;
        }
        if (draft.buffer?.status === "failed" && !retryFailed) {
            posts.push({
                sanityId: id,
                outcome: "failed",
                detail: `last attempt failed (${draft.buffer.lastError ?? "no reason recorded"}) — retry from the Cancello`,
            });
            continue;
        }

        const isLinkedIn = platformLabel(id) === "LinkedIn";
        const destination = isLinkedIn ? (linkedinDestination ?? deps.linkedinDestination?.(rowId)) : undefined;
        if (isLinkedIn && !destination) {
            posts.push({ sanityId: id, outcome: "deferred", detail: "Scegli il profilo LinkedIn da Invia nel Cancello." });
            continue;
        }

        const intent = pickIntent(draft.scheduledFor, deps.now());
        if (intent === "publishNow" && !rowUsedImmediate && budget.immediate <= 0) {
            posts.push({ sanityId: id, outcome: "deferred", intent, detail: "one immediate row per run" });
            continue;
        }

        const attemptedAt = deps.now().toISOString();
        try {
            await deps.lock(draft._id, draft._rev, {
                status: "approved",
                "buffer.status": "sending",
                "buffer.lastAttemptedAt": attemptedAt,
            });
        } catch {
            posts.push({ sanityId: id, outcome: "concurrent", detail: "the draft changed under the hand-off" });
            continue;
        }
        if (intent === "publishNow" && !rowUsedImmediate) {
            budget.immediate -= 1;
            rowUsedImmediate = true;
        }

        const result = await deps.postToSite(id, intent, destination);
        if (result.kind === "ok") {
            const p = result.payload;
            const set: Record<string, unknown> = {
                "buffer.status": p.status ?? "queued",
                "buffer.lastAttemptedAt": p.attemptedAt ?? attemptedAt,
            };
            for (const key of ["remoteStatus", "shareMode", "postId", "channelId", "channelService", "externalLink", "dueAt", "sentAt"] as const) {
                if (p[key]) set[`buffer.${key}`] = p[key];
            }
            // Published in Studio on JJ's approval, whatever Buffer's own
            // delivery state: `buffer.status` keeps that.
            set.status = "published";
            await deps.writeBack(draft._id, set);
            let detail: string | undefined;
            try {
                await deps.publish(id);
            } catch (err) {
                // Buffer has the post; only the Studio state lags. Say so
                // rather than fail the hand-off and invite a second send.
                detail = `sent, but not published in Studio: ${err instanceof Error ? err.message : String(err)}`;
            }
            posts.push({ sanityId: id, outcome: "sent", intent, bufferStatus: String(set["buffer.status"]), ...(detail ? { detail } : {}) });
        } else if (result.kind === "conflict") {
            // The site already holds a Buffer id for this post: sent by another
            // path between our read and our call. Leave the lock for a human.
            posts.push({ sanityId: id, outcome: "stuck", intent, detail: "site answered 409 already-sent" });
        } else if (!isRefusal(result.status)) {
            // Nothing certain came back: Buffer may have the post. Keep the
            // lock, record why, and let JJ say what he finds there.
            await deps.writeBack(draft._id, {
                "buffer.lastError": result.message.slice(0, 500),
                "buffer.lastAttemptedAt": attemptedAt,
            });
            posts.push({ sanityId: id, outcome: "stuck", intent, detail: heldMessage(id) });
        } else {
            await deps.writeBack(draft._id, {
                "buffer.status": "failed",
                "buffer.lastError": result.message.slice(0, 500),
                "buffer.lastAttemptedAt": attemptedAt,
            });
            posts.push({ sanityId: id, outcome: "failed", intent, detail: `HTTP ${result.status}: ${result.message}` });
        }
    }

    const done = posts.every((p) => p.outcome === "sent" || p.outcome === "already-sent");
    if (!done) return { ...base, outcome: "partial", posts };

    // Close the loop: the row leaves the approval queue, and the topic it
    // served stops being an open need.
    const allPublished = posts.every((p) => p.bufferStatus === "published");
    const calendarStatus = allPublished ? "Published" : "Scheduled";
    await deps.setRowStatus(rowId, calendarStatus);
    const topicsClosed: string[] = [];
    for (const topicId of row.topicIds) {
        const current = await deps.getTopicStatus(topicId);
        if (current && CLOSED_TOPIC_STATES.has(current)) continue;
        await deps.setTopicStatus(topicId, "Done");
        topicsClosed.push(topicId);
    }
    return { ...base, outcome: "handed-off", posts, calendarStatus, topicsClosed };
}

/* ── A held post, settled by JJ ──────────────────────────────────────── */

export type SettleVerdict = "sent" | "not-sent";

export interface SettleResult {
    /** What did not complete, for JJ. */
    detail?: string;
    /** The row's closing pass, when every post of it is out. */
    send?: RowResult;
}

/** Longer than the site call may take: a younger lock may still be in use. */
const SEND_IN_FLIGHT_MS = 5 * 60_000;

/**
 * JJ looked on Buffer and says whether a held post is there. Never calls the
 * site: "not-sent" only lets a later act of his send it again.
 */
export async function settlePost(
    rowId: string, sanityId: string, verdict: SettleVerdict, deps: SendDeps,
): Promise<SettleResult> {
    const row = await deps.getRow(rowId);
    if (!withOtherFormats(row.sanityIds).includes(sanityId)) throw new Error(`${sanityId} non è un post di questa riga`);
    const read = async () => new Map((await deps.fetchDocs(recordIds(row.sanityIds))).map((d) => [d._id, d]));
    let byId = await read();
    const draft = byId.get(`drafts.${sanityId}`);
    if (!isHeld(draft, byId.get(sanityId))) throw new Error(`${platformLabel(sanityId)} non è in attesa di verifica: ricarica la pagina`);
    if (!draft) throw new Error(`${platformLabel(sanityId)} è stato pubblicato a mano in Studio: modificalo lì, così esiste una bozza, poi riprova`);
    // Even when our own call has already given up: the site may still be
    // running it, and a post not on Buffer yet could arrive after JJ looked.
    const lastAttemptedAt = draft.buffer?.lastAttemptedAt;
    if (lastAttemptedAt && deps.now().getTime() - new Date(lastAttemptedAt).getTime() < SEND_IN_FLIGHT_MS) {
        throw new Error(`${platformLabel(sanityId)}: la consegna può essere ancora in corso, ricontrolla su Buffer e RobinReach tra cinque minuti`);
    }
    if (verdict === "not-sent") {
        await deps.lock(draft._id, draft._rev, { "buffer.status": "failed" });
        return {};
    }
    await deps.lock(draft._id, draft._rev, { status: "published", "buffer.status": "queued" });
    try {
        await deps.publish(sanityId);
    } catch (err) {
        return { detail: `segnato come uscito, ma Studio non è aggiornato: ${err instanceof Error ? err.message : String(err)}` };
    }
    byId = await read();
    const allOut = row.sanityIds.every((id) => alreadySent(byId.get(`drafts.${id}`)) || alreadySent(byId.get(id)));
    return allOut ? { send: await sendRow(rowId, deps, { budget: { immediate: 0 }, retryFailed: false }) } : {};
}

/* ── Live dependencies ───────────────────────────────────────────────── */

const splitIds = (value: string): string[] =>
    value
        .split(",")
        .map((s) => s.trim().replace(/^drafts\./, ""))
        .filter((s) => s.startsWith("social-"));

export function calendarFactsFromPage(page: { id: string; properties: Props }): CalendarRowFacts {
    const props = page.properties;
    const titleProp = prop(props, "Topic Title");
    return {
        rowId: page.id,
        title: titleProp?.type === "title" ? titleProp.title.map((t) => t.plain_text).join("") : "(untitled)",
        status: select(prop(props, "Status")),
        orderedBy: select(prop(props, "Ordered By")),
        platforms: multiSelect(prop(props, "Platform")),
        sanityIds: splitIds(richText(prop(props, "Sanity Sync"))),
        topicIds: relationIds(prop(props, "Topic")),
    };
}

export function siteBaseUrl(): string {
    return (process.env.GGOMED_SITE_URL || "https://ggomed.co.uk").replace(/\/$/, "");
}

/**
 * The site accepts either a server-to-server bearer or a Sanity token with
 * write scope (probed by a dry-run create). The cockpit prefers a dedicated
 * bearer when one is configured and otherwise presents its own write token.
 */
async function postToSite(sanityId: string, action: "queue" | "publishNow", linkedinDestination?: LinkedInDestination): Promise<SiteResult> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    const bearer = process.env.GGOMED_PUBLISH_BEARER;
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    else headers["x-sanity-token"] = sanityGgomedWriteConfig.writeToken;
    let res: Response;
    try {
        res = await fetch(`${siteBaseUrl()}/api/social-posts/publish`, {
            method: "POST",
            headers,
            body: JSON.stringify({ action, sanityId, caller: "cockpit", ...(linkedinDestination ? { linkedinDestination } : {}) }),
            signal: AbortSignal.timeout(60_000),
        });
    } catch (err) {
        return { kind: "error", status: 0, message: err instanceof Error ? err.message : String(err) };
    }
    const payload = (await res.json().catch(() => null)) as (SitePayload & { error?: string }) | null;
    if (res.status === 409) return { kind: "conflict" };
    if (!res.ok) {
        return { kind: "error", status: res.status, message: payload?.error || `HTTP ${res.status}` };
    }
    if (typeof payload?.postId !== "string" || !payload.postId.trim()
        || !["published", "scheduled", "queued"].includes(payload.status ?? "")) {
        return { kind: "error", status: 502, message: "Il servizio di pubblicazione non ha restituito una ricevuta valida." };
    }
    return { kind: "ok", payload };
}

export const liveDeps: SendDeps = {
    async getRow(rowId) {
        const page = (await notion.pages.retrieve({ page_id: rowId })) as unknown as {
            id: string; properties: Props;
        };
        return calendarFactsFromPage(page);
    },
    fetchDocs: (ids) =>
        fetchByIds<SocialDoc>(ids, "{_id, _rev, status, scheduledFor, buffer{postId, status, lastError, lastAttemptedAt}}"),
    lock: (id, rev, set) => patchDraftIfRevision(id, rev, set, ["buffer.lastError"]),
    writeBack: (id, set) => patchDraft(id, set),
    postToSite,
    metaDestinations: (rowId) => readMetaDestinations(rowId),
    linkedinDestination: (rowId) => readLinkedInDestination(rowId),
    publish: (sanityId) => publishSocialPost(sanityId),
    setRowStatus: (rowId, status) =>
        notion.pages.update({ page_id: rowId, properties: { Status: { select: { name: status } } } as never }),
    async getTopicStatus(topicId) {
        const page = (await notion.pages.retrieve({ page_id: topicId })) as unknown as { properties: Props };
        return select(prop(page.properties, "Status"));
    },
    setTopicStatus: (topicId, status) =>
        notion.pages.update({ page_id: topicId, properties: { Status: { select: { name: status } } } as never }),
    now: () => new Date(),
};

/* ── The sweep: rows JJ approved, sent once the house has staged them ── */

export interface SweepResult {
    considered: number;
    rows: RowResult[];
    /** True only when this run wrote to Sanity or Notion (see rowChangedState). */
    changed: boolean;
}

/**
 * Whether sending a row wrote anything. A hand-off attempted in this run
 * (a post with an intent, other than one deferred by the budget) locked its
 * draft at least; a row closed moved its Calendar status. Posts the sweep
 * merely re-reads — already sent, stuck, failed earlier, missing — write
 * nothing, and must not discard Il Cancello's snapshot every 15 minutes.
 */
export function rowChangedState(row: RowResult): boolean {
    if (row.calendarStatus || (row.topicsClosed?.length ?? 0) > 0) return true;
    return row.posts.some((p) => p.intent !== undefined && p.outcome !== "deferred");
}

export interface SendOrders {
    ids(): Set<string>;
    withdraw(rowId: string): void;
}
const liveOrders: SendOrders = { ids: sendOrderIds, withdraw: withdrawSendOrder };

export async function sweepOrderedRows(
    deps: SendDeps = liveDeps,
    listRows: () => Promise<CalendarRowFacts[]> = listApprovedStagedRows,
    orders: SendOrders = liveOrders,
): Promise<SweepResult> {
    const ordered = orders.ids();
    const rows = (await listRows()).filter((row) => isOrderedByJJ(row) || ordered.has(sendOrderKey(row.rowId)));
    const budget = { immediate: 1 };
    const results: RowResult[] = [];
    for (const row of rows) {
        const result = await sendRow(row.rowId, deps, { budget, retryFailed: false });
        // Out of the gate: the order has done its work.
        if (result.outcome === "handed-off") orders.withdraw(row.rowId);
        results.push(result);
    }
    return { considered: rows.length, rows: results, changed: results.some(rowChangedState) };
}

export async function listApprovedStagedRows(): Promise<CalendarRowFacts[]> {
    const out: CalendarRowFacts[] = [];
    let cursor: string | undefined;
    do {
        const res = await notion.databases.query({
            database_id: notionConfig.dbs.contentCalendar(),
            filter: {
                and: [
                    { property: "Status", select: { equals: "Approved" } },
                    { property: "Sanity Sync", rich_text: { is_not_empty: true } },
                ],
            },
            start_cursor: cursor,
            page_size: 100,
        });
        for (const page of res.results) {
            if ("properties" in page) out.push(calendarFactsFromPage(page as unknown as { id: string; properties: Props }));
        }
        cursor = res.has_more ? (res.next_cursor ?? undefined) : undefined;
    } while (cursor);
    return out;
}
