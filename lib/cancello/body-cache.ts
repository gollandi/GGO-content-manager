/**
 * Body reads dominate the Desk crawl. Revalidate against the page revision
 * returned by each fresh database query; never reuse media locations or status.
 * This is a display cache, not proof of approval or an immutable content hash.
 */
/** Revisions younger than this are not cached (minute rounding plus clock skew). */
const SETTLE_MS = 2 * 60_000;

export interface BodyRead {
    text: string;
    /** Absent in bodies cached before block coverage was tracked. */
    complete?: boolean;
    links?: { label: string; href: string }[];
}

export function createBodyCache({ maxEntries = 512, ttlMs = 30 * 60_000 } = {}) {
    const entries = new Map<string, BodyRead & { revision: string; at: number }>();
    let generation = 0;
    let changes = 0;
    return {
        dump() { return [...entries]; },
        /** Grows with every body kept: equal means there is nothing new to keep. */
        changes: () => changes,
        /** Take back what `dump` gave. Each body is still checked against its row's revision. */
        restore(kept: unknown) {
            if (!Array.isArray(kept)) return;
            for (const [id, e] of kept) {
                if (typeof id === "string" && typeof e?.revision === "string" && typeof e.text === "string" && e.at <= Date.now()) entries.set(id, e);
            }
        },
        clear() {
            generation += 1;
            entries.clear();
        },
        reader(fresh = false) {
            // Capture at crawl creation, not at each row: an invalidated crawl
            // may still have rows waiting behind the bounded concurrency gate.
            const before = generation;
            return async (id: string, revision: string, fetcher: () => Promise<BodyRead>, requireCoverage = false) => {
                const cached = entries.get(id);
                const validRevision = typeof revision === "string" && Number.isFinite(Date.parse(revision));
                if (before === generation && !fresh && validRevision && cached?.revision === revision &&
                    Date.now() - cached.at < ttlMs && (!requireCoverage || typeof cached.complete === "boolean")) {
                    entries.delete(id);
                    entries.set(id, cached);
                    return { text: cached.text, complete: cached.complete, links: cached.links };
                }
                const body = await fetcher();
                // Never retain failed/unknown reads, oversized bodies, a response
                // that was in flight when an explicit full re-read cleared the
                // cache, or a body younger than two minutes: Notion rounds last_edited_time
                // to the minute, so a later append in that minute keeps the
                // same revision and a cached copy could stay partial.
                const settled = validRevision && Date.now() - Date.parse(revision) >= SETTLE_MS;
                if (settled && before === generation && JSON.stringify(body).length <= 20_000) {
                    entries.delete(id);
                    entries.set(id, { ...body, revision, at: Date.now() });
                    changes += 1;
                    while (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
                }
                return body;
            };
        },
    };
}
