/**
 * The Comments room's reads and writes on the Ernesto Desk's `[yt:…]` rows.
 *
 * What a collaborator may do here is speak on a Pending comment row: suggest
 * a reply (a marked block the house's drafting step reads) or mark the
 * latest draft as checked. Neither moves a status or touches `Correction`,
 * which stays JJ's instruction. Approving a reply is posting it in public:
 * it is whoever PUBLISH_AUTHORITY["comment-reply"] names — JJ alone today —
 * and the approval stamps the draft on screen, so the dispatcher posts
 * exactly that draft or nothing.
 */
import type { PageObjectResponse, QueryDatabaseResponse } from "@notionhq/client/build/src/api-endpoints";
import { notion } from "../notion/client";
import { notionConfig } from "../config";
import { cached, invalidateCache } from "../cache";
import * as x from "../notion/extract";
import { approvalBlock, approvalClearedBlock, commentIdFromTitle, manualBlock, parseCommentRow, readyBlock, suggestionBlocks, type Block, type ParsedComment } from "./comments";

const DESK_TYPE = "publish-approval";
const OPEN_STATUSES = ["Pending", "Approved", "In production"];
const RECENT_DONE_DAYS = 14;
const TTL_MS = 2 * 60 * 1000;
const CACHE_KEY = "social:comments";

export interface CommentRow extends ParsedComment {
    rowId: string;
    status: string | null;
    lastEdited: string;
}

export class CommentActError extends Error {}

async function listBlocks(pageId: string): Promise<Block[]> {
    const out: Block[] = [];
    let cursor: string | undefined;
    do {
        const res = await notion.blocks.children.list({ block_id: pageId, start_cursor: cursor, page_size: 100 });
        out.push(...(res.results as Block[]));
        cursor = res.next_cursor || undefined;
    } while (cursor);
    return out;
}

/**
 * Two reads rather than one: Notion accepts filter groups nested two deep and
 * answers 400 to a third, which is what "open, or done and recent" needs.
 */
async function queryRows(): Promise<PageObjectResponse[]> {
    const since = new Date(Date.now() - RECENT_DONE_DAYS * 86_400_000).toISOString();
    const open = await queryWhere([{ or: OPEN_STATUSES.map((s) => ({ property: "Status", select: { equals: s } })) }]);
    const done = await queryWhere([
        { property: "Status", select: { equals: "Done" } },
        { timestamp: "last_edited_time", last_edited_time: { on_or_after: since } },
    ]);
    // A row closed between the two reads is in both.
    return [...new Map([...open, ...done].map((r) => [r.id, r])).values()]
        .sort((a, b) => b.created_time.localeCompare(a.created_time));
}

async function queryWhere(conditions: unknown[]): Promise<PageObjectResponse[]> {
    const rows: PageObjectResponse[] = [];
    let cursor: string | undefined;
    do {
        const res: QueryDatabaseResponse = await notion.databases.query({
            database_id: notionConfig.dbs.ernestoDesk(),
            start_cursor: cursor,
            filter: {
                and: [
                    { property: "Type", select: { equals: DESK_TYPE } },
                    { property: "Item", title: { contains: "[yt:" } },
                    ...conditions,
                ],
            } as never,
            sorts: [{ timestamp: "created_time", direction: "descending" }],
        });
        rows.push(...res.results.filter((r): r is PageObjectResponse => "properties" in r));
        cursor = res.next_cursor || undefined;
    } while (cursor && rows.length < 200);
    return rows;
}

async function readUncached(): Promise<{ rows: CommentRow[]; unreadable: number }> {
    const pages = await queryRows();
    const rows: CommentRow[] = [];
    let unreadable = 0;
    for (const page of pages) {
        const commentId = commentIdFromTitle(x.anyTitle(page.properties));
        if (!commentId) continue;
        try {
            rows.push({ rowId: page.id, status: x.select(x.prop(page.properties, "Status")), lastEdited: page.last_edited_time,
                ...parseCommentRow(await listBlocks(page.id), commentId) });
        } catch (err) {
            unreadable += 1;
            console.error("[social/comments] row unreadable", page.id, (err as Error).message);
        }
    }
    return { rows, unreadable };
}

/** Comment rows waiting or recently answered, newest first. `unreadable` is said, never hidden. */
export function listComments(): Promise<{ rows: CommentRow[]; unreadable: number }> {
    return cached(CACHE_KEY, readUncached, TTL_MS);
}

/** The row, checked to be a `[yt:…]` comment row of the Desk, with its parsed body. */
async function loadRow(rowId: string): Promise<{ page: PageObjectResponse; row: ParsedComment; status: string | null }> {
    const page = await notion.pages.retrieve({ page_id: rowId }) as PageObjectResponse;
    const parent = page.parent as { type?: string; database_id?: string };
    if (parent?.type !== "database_id" || (parent.database_id ?? "").replace(/-/g, "") !== notionConfig.dbs.ernestoDesk().replace(/-/g, "")) {
        throw new CommentActError("Questa non è una riga dell'Ernesto Desk.");
    }
    if (x.select(x.prop(page.properties, "Type")) !== DESK_TYPE) throw new CommentActError("Questa riga non è una risposta in attesa di approvazione.");
    const commentId = commentIdFromTitle(x.anyTitle(page.properties));
    if (!commentId) throw new CommentActError("Questa riga non è un commento YouTube.");
    return { page, row: parseCommentRow(await listBlocks(rowId), commentId), status: x.select(x.prop(page.properties, "Status")) };
}

export interface CommentActor { label: string }

/** A collaborator's suggested reply or direction: appended, signed; the row stays Pending. */
export async function suggestReply(rowId: string, actor: CommentActor, text: string, now = new Date()): Promise<{ k: number }> {
    const { row, status } = await loadRow(rowId);
    if (status !== "Pending") throw new CommentActError(`Si può suggerire solo su un commento in attesa di risposta (questo è ${status ?? "senza stato"}).`);
    if (row.manual) throw new CommentActError("Questo commento contiene dati sanitari ed è gestito a mano: nessun agente prepara bozze.");
    const k = (row.suggestions.at(-1)?.k ?? 0) + 1;
    await notion.blocks.children.append({ block_id: rowId, children: suggestionBlocks(row.commentId, k, actor.label, text, now) as never });
    invalidateCache(CACHE_KEY);
    return { k };
}

/**
 * Health details (contract clause 10.4): mark the comment as handled by hand.
 * The house never puts it before an agent again; JJ sees the mark on the row.
 * Idempotent; nothing of the comment is copied.
 */
export async function markManual(rowId: string, actor: CommentActor, now = new Date()): Promise<void> {
    const { row, status } = await loadRow(rowId);
    if (status !== "Pending") throw new CommentActError(`Si può segnare solo un commento in attesa di risposta (questo è ${status ?? "senza stato"}).`);
    if (row.manual) return;
    await notion.blocks.children.append({ block_id: rowId, children: [manualBlock(row.commentId, actor.label, now)] as never });
    invalidateCache(CACHE_KEY);
}

/** "I checked the latest draft": a signed mark for JJ. Never asks for a new draft. */
export async function markReady(rowId: string, actor: CommentActor, draftSeen: number, now = new Date()): Promise<void> {
    const { row, status } = await loadRow(rowId);
    if (status !== "Pending") throw new CommentActError(`Si può segnare solo un commento in attesa di risposta (questo è ${status ?? "senza stato"}).`);
    if (!row.latestDraft) throw new CommentActError("Non c'è ancora una bozza da controllare.");
    if (row.latestDraft.n !== draftSeen) throw new CommentActError(`È arrivata una bozza più recente (${row.latestDraft.n}): leggi prima quella.`);
    await notion.blocks.children.append({ block_id: rowId, children: [readyBlock(row.commentId, actor.label, draftSeen, now)] as never });
    invalidateCache(CACHE_KEY);
}

/**
 * Approve the reply: stamp the draft on screen, then flip Pending → Approved.
 * The house's dispatcher posts that draft, or nothing if a newer one came.
 * Callers check PUBLISH_AUTHORITY first; this refuses a stale screen itself.
 */
export async function approveReply(rowId: string, actor: CommentActor, draftSeen: number, now = new Date()): Promise<void> {
    const { row, status } = await loadRow(rowId);
    if (status !== "Pending") throw new CommentActError(`Only a Pending comment row can be approved (this one is ${status ?? "without a status"}).`);
    if (!row.latestDraft) throw new CommentActError("There is no draft to approve; nothing would be posted.");
    if (row.latestDraft.n !== draftSeen) throw new CommentActError(`A newer draft (${row.latestDraft.n}) has arrived; read it before approving.`);
    await stampApproval(rowId, row.commentId, draftSeen, actor, now);
    await notion.pages.update({ page_id: rowId, properties: { Status: { select: { name: "Approved" } } } as never });
    invalidateCache(CACHE_KEY);
}

export async function stampApproval(rowId: string, commentId: string, n: number, actor: CommentActor, now = new Date()): Promise<void> {
    await notion.blocks.children.append({ block_id: rowId, children: [approvalBlock(commentId, n, actor.label, now)] as never });
}

/**
 * JJ decides a Desk row in Il Cancello. For a YouTube reply row:
 *  - approve: the Desk does not show which draft is on the row, so the
 *    latest is stamped — as posted before this change. A row a collaborator's
 *    suggestion has redrafted is refused here: its draft may have changed
 *    under JJ's eyes, and the Comments room pins the draft on screen.
 *  - modify: earlier approval stamps are cleared, so a hand approval of the
 *    new draft later keeps the old rule.
 * Any other Desk row is left alone. Only rows titled `[yt:` are read.
 */
export async function prepareDeskDecision(rowId: string, title: string | null, decision: string, actor: CommentActor, now = new Date()): Promise<void> {
    if (decision !== "approve" && decision !== "modify") return;
    if (title !== null && !commentIdFromTitle(title)) return;
    let loaded;
    try {
        loaded = await loadRow(rowId);
    } catch (err) {
        if (err instanceof CommentActError) return; // not a reply row
        throw err;
    }
    const { row } = loaded;
    if (decision === "modify") {
        await notion.blocks.children.append({ block_id: rowId, children: [approvalClearedBlock(row.commentId, actor.label, now)] as never });
    } else {
        if (row.suggestions.length > 0) {
            throw new CommentActError("A collaborator's suggestion has redrafted this reply: approve it in Comments, where the draft you read is the one posted.");
        }
        if (row.latestDraft) await stampApproval(rowId, row.commentId, row.latestDraft.n, actor, now);
    }
    invalidateCache(CACHE_KEY);
}
