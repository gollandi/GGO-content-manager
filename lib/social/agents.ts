import type { BoardThreadView } from "../board/types";

/** The house's people as a collaborator reads them, and a conversation's name in words. */

export const WHO: Record<string, string> = {
    ernesto: "Ernesto, il piano social",
    samantha: "Samantha, testi e risposte",
    ginevra: "Ginevra, reel generativi",
    greta: "Greta, montaggio",
    titti: "Titti, girato grezzo",
    natascia: "Natascia, i numeri",
    edmondo: "Edmondo, il sito",
    berenice: "Berenice, ricerca e argomenti",
    daria: "Daria, pagine del sito",
    emily: "Emily, newsletter",
    ambrogio: "Ambrogio, se qualcosa non funziona (il lunedì)",
    jj: "JJ",
};

export const personName = (h: string): string => (h === "jj" ? "JJ" : h ? h[0].toUpperCase() + h.slice(1) : h);

/**
 * A brief opens with its title on the first line; its id is the house's
 * (`brief-diletta-reel-di-dicembre-20261130…`) and is shown only for lack of it.
 */
export function threadTitle(t: Pick<BoardThreadView, "threadId" | "tags" | "events" | "earlierHidden">): string {
    const first = t.events[0];
    if (first && !t.earlierHidden && t.tags.some((tag) => tag === "brief" || tag === "strategy")) {
        const [line, blank] = first.body.split("\n");
        if (line?.trim() && blank !== undefined && !blank.trim()) return line.trim();
    }
    return idInWords(t.threadId);
}

export function idInWords(id: string): string {
    const words = id.replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(/-\d{14}$/, "").replace(/[-_]+/g, " ").trim();
    return words ? words[0].toUpperCase() + words.slice(1) : id;
}

/* ── A question about one post ─────────────────────────────────────────── */

export interface PostRef {
    title: string;
    /** "Instagram, giovedì 3 dicembre": for people. */
    line: string;
    /** What the house finds the row by: a calendar row's id, or a proposal's marker. */
    ref: string;
}

// Closed by a full stop, so one reference is never the beginning of another.
const mark = (ref: string) => `Riferimento: ${ref}.`;

/** The board message: what was asked, then which post, so an agent can find it. */
export function askAboutPost(post: PostRef, text: string): { title: string; body: string } {
    return {
        title: `Post: ${post.title}`.slice(0, 120),
        body: `${text.trim()}\n\nSul post «${post.title}»${post.line ? ` (${post.line})` : ""}, nel Content Calendar. ${mark(post.ref)}`,
    };
}

/** The person's own conversations about this post, newest first. */
export function threadsAbout(threads: BoardThreadView[], ref: string): BoardThreadView[] {
    return threads
        .filter((t) => t.events.some((e) => e.body.includes(mark(ref))))
        .sort((a, b) => (b.lastDate ?? "").localeCompare(a.lastDate ?? ""));
}

/** A message as it reads on the post itself: without the title and the reference the post already shows. */
export function spokenPart(body: string, ref: string): string {
    const at = body.indexOf("\n\nSul post «");
    const cut = at >= 0 && body.includes(mark(ref)) ? body.slice(0, at) : body;
    return cut.replace(/^Post: [^\n]*\n\n/, "").trim();
}

/** Their own questions about this post that the house's writer turned away. */
export function refusedAbout(rejected: { event: { body: string }; reason: string | null }[], ref: string): string[] {
    return rejected.filter((r) => r.event.body.includes(mark(ref))).map((r) => r.reason ?? "motivo non indicato");
}

/** How the house finds a calendar row: a proposed post by its own marker, the same everywhere; any other by its id. */
export function refOf(row: { rowId: string; notes?: string | null }): string {
    const m = /^\[(submission:[^\]]+)\]/m.exec(row.notes ?? "");
    return m ? m[1] : row.rowId;
}
