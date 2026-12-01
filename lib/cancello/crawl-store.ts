/**
 * What the last crawl read, kept across a restart.
 *
 * The body and linked-page caches lived in memory alone, so every deploy
 * re-read more than a thousand pages one request at a time: ~540 s of a
 * 600 s warm-up, which then passed or failed by seconds (2026-12-01). They
 * already check themselves before use (bodies by revision, pages by Notion's
 * "edited since"), so a copy on disk is checked exactly as one in memory is.
 *
 * Private and disposable, like the snapshots beside it: a missing, damaged or
 * foreign file is a cold crawl, never an error.
 */
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { privateDirectory, snapshotSource, snapshotsEnabled, digest, atomicWrite } from "../cockpit/snapshots";

/** Raise it when the shape kept, or how a body's text is made, changes. */
const VERSION = 1;
const MAX_AGE_MS = 24 * 60 * 60_000;
const file = () => path.join(privateDirectory(), "cancello-crawl.json");

export interface CrawlMemory { pages: unknown; bodies: unknown }

export function readCrawl(): CrawlMemory | null {
    if (!snapshotsEnabled()) return null;
    try {
        const kept = JSON.parse(readFileSync(file(), "utf8")) as { version: number; source: string; at: number; checksum: string; data: CrawlMemory };
        const age = Date.now() - kept.at;
        if (kept.version !== VERSION || kept.source !== snapshotSource() || !(age >= 0 && age < MAX_AGE_MS)) return null;
        return kept.checksum === digest(JSON.stringify(kept.data)) ? kept.data : null;
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.error("[cancello] the last crawl could not be read back; reading afresh");
        return null;
    }
}

export function writeCrawl(data: CrawlMemory): void {
    if (!snapshotsEnabled()) return;
    try {
        // Megabytes: turned into text once, the envelope written around it.
        const text = JSON.stringify(data);
        const head = JSON.stringify({ version: VERSION, source: snapshotSource(), at: Date.now(), checksum: digest(text) });
        atomicWrite(file(), `${head.slice(0, -1)},"data":${text}}`);
    } catch {
        console.error("[cancello] the crawl could not be kept; the next restart will read afresh");
    }
}

/** An explicit full re-read must not be undone by a restart. */
export function forgetCrawl(): void {
    if (!snapshotsEnabled()) return;
    try { rmSync(file(), { force: true }); } catch { console.error("[cancello] the kept crawl could not be removed"); }
}
