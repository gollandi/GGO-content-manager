/**
 * One word for where a proposed post stands, used everywhere it is listed.
 * The same reading the proposals page has always made; only the words are
 * shared now.
 */

export interface SubmissionView {
    id: string; title: string; contentType: string; channels: string[]; caption: string; hashtags: string; date: string | null;
    createdAt: string; state: string; error: string | null; name: string; withdrawable: boolean; status: string | null; notes: string; unreadable: boolean;
    files: { name: string; kind: "image" | "video"; bytes: number }[];
}

export const sentBackByJJ = (s: Pick<SubmissionView, "state" | "unreadable" | "status" | "notes">): boolean =>
    s.state !== "withdrawn" && s.state !== "failed" && s.state !== "processing" && !s.unreadable
    && s.status === "Draft" && /· JJ · sent back\]/.test(s.notes);

export function submissionState(s: Pick<SubmissionView, "state" | "unreadable" | "status" | "notes">): string {
    if (s.state === "withdrawn") return "Ritirato";
    if (s.state === "failed") return "Da ricaricare";
    if (s.state === "processing") return "In preparazione sul server";
    if (s.unreadable) return "Nel calendario, stato non leggibile ora";
    if (sentBackByJJ(s)) return "Rimandato da JJ";
    switch (s.status) {
        case "Draft": return "Controllo della casa";
        case "In Production": return "In lavorazione nella casa";
        case "Review": return "Aspetta JJ";
        case "Approved": return "Approvato da JJ";
        case "Scheduled": return "Programmato";
        case "Published": return "Pubblicato";
        case "Blocked": return "Rifiutato da JJ";
        case "Archived": case "Deleted": return "Chiuso da JJ";
        default: return "Nel calendario";
    }
}

/**
 * Posts JJ sent back that still wait for their author. "Correggi e
 * riproponi" files a new proposal under the same title, so a later one with
 * that title answers the older. A withdrawn or failed retry does not.
 */
export function waitingForCorrection<T extends SubmissionView>(list: T[]): T[] {
    const key = (s: SubmissionView) => s.title.trim().toLowerCase();
    return list.filter((s) => sentBackByJJ(s) && !list.some((o) =>
        o.id !== s.id && key(o) === key(s) && o.createdAt > s.createdAt && o.state !== "withdrawn" && o.state !== "failed"));
}

export const TYPE_LABEL: Record<string, string> = { Static: "Immagine", Carousel: "Carosello", Reel: "Reel", Short: "Reel", Story: "Storia", "LinkedIn Post": "Post LinkedIn" };

/** "giovedì 3 dicembre", from a date or a date and time; the year too when it is not this one. */
export function dayLabel(iso: string | null | undefined, withYear = false): string | null {
    if (!iso) return null;
    const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", ...(withYear || d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" as const } : {}) });
}
