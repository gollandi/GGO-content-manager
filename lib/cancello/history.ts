/**
 * What happened to a post, read from the row's notes for people to read.
 *
 * The notes hold two kinds of line: what a person did
 * (`[2026-11-26 16:40 · Diletta · ready for JJ] text`, written by
 * lib/cancello/notes.ts) and the house's own machine markers. People's lines
 * become events; the rest is returned untouched so nothing is hidden from JJ.
 */

export interface HistoryEvent {
    /** The UTC instant, or the raw stamp when it is not a real date. */
    at: string;
    by: string;
    what: string;
    text: string;
    sentBack: boolean;
}

const LINE = /^\[(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) · ([^·\]]+?)(?: · ([^\]]+))?\]\s*(.*)$/;

const WHAT: Record<string, string> = {
    "ready for JJ": "ha controllato: pronto per JJ",
    "changes requested": "ha chiesto modifiche",
    "sent back": "ha rimandato",
    approved: "ha approvato",
    rejected: "ha rifiutato",
    closed: "ha chiuso",
    deleted: "ha eliminato",
};

export function readHistory(notes: string | null | undefined): { events: HistoryEvent[]; rest: string } {
    const events: HistoryEvent[] = [];
    const rest: string[] = [];
    for (const line of (notes ?? "").split("\n")) {
        const m = LINE.exec(line);
        if (!m) {
            if (line.trim()) rest.push(line);
            continue;
        }
        const tag = m[4]?.trim();
        const at = `${m[1]}T${m[2]}:00Z`;
        events.push({
            at: Number.isNaN(new Date(at).getTime()) ? `${m[1]} ${m[2]}` : at,
            by: m[3].trim(),
            what: tag ? WHAT[tag] ?? tag : "ha scritto",
            text: m[5].trim(),
            sentBack: tag === "sent back" && m[3].trim() === "JJ",
        });
    }
    return { events, rest: rest.join("\n") };
}

/** "lun 30 nov, 16:42" in the reader's own time. */
export function eventWhen(at: string): string {
    const d = new Date(at);
    if (Number.isNaN(d.getTime())) return at;
    return d.toLocaleString("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
