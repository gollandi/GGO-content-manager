/**
 * A submitted post becomes a Content Calendar row, from this server.
 *
 * DELIBERATELY NARROW: creates Media Assets rows for the submission's own
 * files and ONE calendar row, always at Draft; updates nothing that exists
 * and never writes a Status again. Found before created, by the file's
 * location and by the row's marker, so a step that died half-way is simply
 * run again.
 */
import { notion } from "../notion/client";
import { notionConfig } from "../config";
import { cached, invalidateCache } from "../cache";
import * as x from "../notion/extract";
import { collaboratorRecipients, submit } from "../board/store";
import { toCompose } from "./briefs";
import { formatNote, readRichText } from "../cancello/notes";
import { listJobs } from "../media/jobs";
import {
    briefFor, collectFiles, fileLocation, listSubmissions, readSubmission, rowMarker, saveSubmission, serialise,
    spokenWords, SubmissionError, type JobFacts, type Submission, type SubmissionFile,
} from "./submissions";

const ASSET_TYPE: Record<Submission["contentType"], string> = { Static: "Static", Carousel: "Carousel Slides", Reel: "Reel" };

/**
 * The one to keep when an answer was lost and the row written twice: the
 * first. Said in the log, never thrown: a post must not be stuck for it.
 */
function oldest(results: { id: string }[], what: string): string | null {
    if (results.length > 1) console.error("[social/submissions] written more than once, the oldest is kept:", what);
    const at = (r: { id: string }) => (r as { created_time?: string }).created_time ?? "";
    return [...results].sort((a, b) => at(a).localeCompare(at(b)))[0]?.id ?? null;
}

async function ensureAsset(s: Submission, f: SubmissionFile, i: number): Promise<string> {
    const location = fileLocation(s, f);
    const found = await notion.databases.query({
        database_id: notionConfig.dbs.mediaAssets(),
        filter: { property: "File Location", url: { equals: location } } as never,
        page_size: 10,
    });
    const there = oldest(found.results, location);
    if (there) return there;
    const title = s.files.length > 1 ? `${s.title} — ${i + 1}/${s.files.length}` : s.title;
    const page = await notion.pages.create({
        parent: { database_id: notionConfig.dbs.mediaAssets() },
        properties: {
            Title: { title: [{ text: { content: title } }] },
            "File Location": { url: location },
            Format: { select: { name: f.kind === "video" ? ".mp4" : ".jpg" } },
            "Asset Type": { select: { name: ASSET_TYPE[s.contentType] } },
            Status: { select: { name: "Processed" } },
            "Source Skill": { select: { name: "Manual Upload" } },
            Notes: { rich_text: [{ text: { content: `Submitted by ${s.name} from the Cockpit (submission ${s.id}); sha256 ${f.sha256}` } }] },
        } as never,
    });
    return page.id;
}

async function ensureRow(s: Submission, assetIds: string[]): Promise<string> {
    const found = await notion.databases.query({
        database_id: notionConfig.dbs.contentCalendar(),
        filter: { property: "Notes", rich_text: { contains: rowMarker(s.id) } } as never,
        page_size: 10,
    });
    const there = oldest(found.results, rowMarker(s.id));
    if (there) return there;
    const notes = `${rowMarker(s.id)}\n${formatNote({ label: s.name }, "note", `Post finito proposto dal Cockpit.${s.note ? ` ${s.note}` : ""}`, new Date(s.createdAt))}`;
    const properties: Record<string, unknown> = {
        "Topic Title": { title: [{ text: { content: s.title } }] },
        Status: { select: { name: "Draft" } },
        "Content Type": { select: { name: s.contentType } },
        Platform: { multi_select: s.channels.map((name) => ({ name })) },
        Caption: { rich_text: [{ text: { content: s.caption } }] },
        Hashtags: { rich_text: s.hashtags ? [{ text: { content: s.hashtags } }] : [] },
        Notes: { rich_text: [{ text: { content: notes } }] },
        "Media Assets": { relation: assetIds.map((id) => ({ id })) },
        ...(s.date ? { Date: { date: { start: s.date } } } : {}),
    };
    const page = await notion.pages.create({ parent: { database_id: notionConfig.dbs.contentCalendar() }, properties: properties as never });
    return page.id;
}

const DAY_MS = 24 * 3_600_000;

/** Queue the brief. False when the house refused it. */
async function sendBrief(s: Submission, at: Date): Promise<boolean> {
    const { title, body } = briefFor(s, await spokenWords(s));
    const composed = toCompose({ mode: "open", kind: "brief", title, to: ["ernesto"], body }, s.handle, await collaboratorRecipients(), at, 0);
    // Fixed ids and a kept date: a second try is the same brief, and the
    // board answers with what became of the first.
    const threadId = `brief-${s.handle}-post-${s.id}`;
    const { entry } = await submit({ ...composed, id: `${s.handle}-post-${s.id}`, threadId, tags: ["brief", "social", "submission"] }, new Date(), s.handle);
    return entry.status !== "rejected";
}

/** Move one submission as far as it can go now. Each step is kept before the next. */
async function settleOne(s: Submission, jobs: Map<string, JobFacts>): Promise<Submission> {
    let cur = s;
    const keep = async (patch: Partial<Submission>) => { cur = { ...cur, ...patch }; await saveSubmission(cur); };
    try {
        if (cur.state === "processing") {
            if (cur.files.length === 0) {
                const files = await collectFiles(cur, jobs);
                if (!files) return cur;
                await keep({ files, error: null });
            }
            const assetIds: string[] = [];
            for (const [i, f] of cur.files.entries()) assetIds.push(await ensureAsset(cur, f, i));
            const rowId = await ensureRow(cur, assetIds);
            await keep({ rowId, state: "registered", error: null });
        }
        // Ernesto is told only once the Mac holds the files he is asked to check.
        if (cur.state === "registered" && !cur.briefed && cur.pulledAt) {
            // The board takes a date within a day of now: past that, a new one.
            if (!cur.briefAt || Date.now() - Date.parse(cur.briefAt) > DAY_MS * 0.8) await keep({ briefAt: new Date().toISOString() });
            const taken = await sendBrief(cur, new Date(cur.briefAt!));
            await keep({ briefed: true, error: taken ? null : "La casa ha rifiutato il brief a Ernesto: il motivo è in Brief. Scrivigli tu." });
        }
    } catch (err) {
        console.error("[social/submissions]", cur.id, (err as Error).message);
        // A file that cannot be prepared is final; anything else is tried again.
        if (err instanceof SubmissionError) await keep({ state: "failed", error: err.message });
        else await keep({ triedAt: new Date().toISOString(), error: cur.state === "registered"
            ? "Nel calendario, ma il brief a Ernesto non è ancora partito. Il server riprova da solo."
            : "Non ancora nel calendario. Il server riprova da solo." });
    }
    return cur;
}

const RETRY_AFTER_MS = 2 * 60_000;
const open = (s: Submission) => s.state === "processing" || (s.state === "registered" && !s.briefed && s.pulledAt !== null);

/** Everything still on its way. Run by the server's warm timer and by the room. */
export function settleSubmissions(): Promise<{ open: number; settled: number }> {
    // One sweep running and no queue of them behind it: an open page asks every minute.
    return (sweeping.__ggoSubmissionSweep ??= sweep().finally(() => { sweeping.__ggoSubmissionSweep = undefined; }));
}
const sweeping = globalThis as typeof globalThis & { __ggoSubmissionSweep?: Promise<{ open: number; settled: number }> };

function sweep(): Promise<{ open: number; settled: number }> {
    return serialise(async () => {
        const waiting = (await listSubmissions()).filter(open).reverse();
        if (waiting.length === 0) return { open: 0, settled: 0 };
        const jobs = new Map((await listJobs()).map((j) => [j.id, j as JobFacts]));
        let settled = 0;
        for (const s of waiting) {
            if (s.triedAt && Date.now() - Date.parse(s.triedAt) < RETRY_AFTER_MS) continue;
            const done = await settleOne(s, jobs);
            if (!open(done)) settled += 1;
        }
        if (settled > 0) invalidateCache(PROGRESS_KEY);
        return { open: waiting.length - settled, settled };
    });
}

/* ── what became of it, read from the calendar ──────────────────────────── */

export interface Progress { status: string | null; notes: string }
const PROGRESS_KEY = "social:submission-progress";
/** How many posts one person's list shows, and so how many rows are read for each. */
export const SHOWN = 30;

/** The calendar row of each recent submission: its status and what people said on it. */
async function readProgress(): Promise<Record<string, Progress | null>> {
    // Counted per person, so one person's new posts never hide another's.
    const seen = new Map<string, number>();
    const rows = (await listSubmissions()).filter((s) => {
        const who = s.operator.toLowerCase();
        const n = (seen.get(who) ?? 0) + 1;
        seen.set(who, n);
        return n <= SHOWN && s.rowId;
    });
    const out: Record<string, Progress | null> = {};
    for (const s of rows) {
        try {
            const page = await notion.pages.retrieve({ page_id: s.rowId! }) as { archived?: boolean; properties: Record<string, unknown> };
            const notes = readRichText(page.properties.Notes).split("\n")
                // People's lines only, and not the one that opened it.
                .filter((l) => /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2} · /.test(l)).slice(1).join("\n");
            out[s.id] = { status: page.archived ? "Deleted" : x.select(x.prop(page.properties as never, "Status")), notes };
        } catch (err) {
            console.error("[social/submissions] row unreadable", s.rowId, (err as Error).message);
            out[s.id] = null;
        }
    }
    return out;
}
export const submissionProgress = () => cached(PROGRESS_KEY, readProgress, 60_000);

export function markPulled(id: string, now = new Date()): Promise<Submission> {
    return serialise(async () => {
        const s = await readSubmission(id);
        if (!s) throw new SubmissionError("unknown submission", 404);
        if (s.pulledAt) return s;
        const next = { ...s, pulledAt: now.toISOString() };
        await saveSubmission(next);
        return next;
    });
}
