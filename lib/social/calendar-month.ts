/**
 * The content calendar as a month of days. Pure: it groups what Notion says
 * and puts each row's state in words; it counts nothing the house state counts.
 */

export interface MonthSource {
    id: string;
    topicTitle: string;
    status: string | null;
    date: string | null;
    contentType: string | null;
}

export type Tone = "turn" | "work" | "settled" | "late";

export interface MonthPost {
    id: string;
    title: string;
    type: string | null;
    /** HH:MM in London, only when the row carries a time. */
    time: string | null;
    word: string;
    tone: Tone;
    href: string;
    external: boolean;
}

export interface MonthDay { iso: string; day: number; label: string; inMonth: boolean; today: boolean; posts: MonthPost[] }
export interface Month { key: string; label: string; previous: string; next: string; days: MonthDay[]; total: number; undated: MonthPost[] }

const ZONE = "Europe/London";
const dayIn = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const timeIn = new Intl.DateTimeFormat("it-IT", { timeZone: ZONE, hour: "2-digit", minute: "2-digit" });
const monthName = new Intl.DateTimeFormat("it-IT", { timeZone: "UTC", month: "long", year: "numeric" });
const dayName = new Intl.DateTimeFormat("it-IT", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });

/** A bare date is that day; a moment falls on its day in London. */
export function londonDay(value: string): string {
    if (value.length === 10) return value;
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? dayIn.format(d) : value.slice(0, 10);
}

function londonTime(value: string): string | null {
    if (value.length === 10) return null;
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? timeIn.format(d) : null;
}

const WORD: Record<string, [string, Tone]> = {
    Draft: ["Bozza", "work"],
    "In Production": ["In lavorazione", "work"],
    Review: ["Da decidere", "turn"],
    Approved: ["Approvato", "settled"],
    Scheduled: ["Programmato nel registro", "settled"],
    Published: ["Pubblicato nel registro", "settled"],
    Blocked: ["Bloccato", "late"],
};

/** YYYY-MM, or the current month in London for anything else. */
export function monthKey(value: string | undefined, now: Date): string {
    return value && /^20\d\d-(0[1-9]|1[0-2])$/.test(value) ? value : dayIn.format(now).slice(0, 7);
}

const shift = (key: string, by: number) =>
    new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1 + by, 1)).toISOString().slice(0, 7);

/**
 * `atGate` holds the rows Il Cancello can open: only those link to it, since
 * the gate shows its first post when it does not know the one asked for.
 */
export function buildMonth(rows: MonthSource[], key: string, atGate: ReadonlySet<string>, now: Date): Month {
    const today = dayIn.format(now);
    const byDay = new Map<string, { at: string; post: MonthPost }[]>();
    const undated: MonthPost[] = [];
    for (const r of rows) {
        if (r.status === "Archived") continue;
        const day = r.date ? londonDay(r.date) : null;
        let [word, tone] = WORD[r.status ?? ""] ?? [r.status ?? "Senza stato", "work" as Tone];
        if (day && day < today && r.status !== "Published" && r.status !== "Blocked") {
            word = `${word}, data passata`;
            tone = "late";
        }
        const gate = r.status === "Review" && atGate.has(r.id);
        const post: MonthPost = {
            id: r.id, title: r.topicTitle || "Senza titolo", type: r.contentType,
            time: r.date ? londonTime(r.date) : null, word, tone,
            href: gate ? `/review#${encodeURIComponent(`calendar:${r.id}`)}` : `https://www.notion.so/${r.id.replace(/-/g, "")}`,
            external: !gate,
        };
        if (!day) { if (r.status !== "Published") undated.push(post); continue; }
        const list = byDay.get(day) ?? [];
        list.push({ at: post.time ?? "", post });
        byDay.set(day, list);
    }
    const year = Number(key.slice(0, 4)), month = Number(key.slice(5, 7)) - 1;
    const first = new Date(Date.UTC(year, month, 1));
    const lead = (first.getUTCDay() || 7) - 1;
    const length = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const days = Array.from({ length: Math.ceil((lead + length) / 7) * 7 }, (_, i): MonthDay => {
        const d = new Date(Date.UTC(year, month, 1 - lead + i));
        const iso = d.toISOString().slice(0, 10);
        return {
            iso, day: d.getUTCDate(), label: dayName.format(d), inMonth: iso.startsWith(key), today: iso === today,
            posts: (byDay.get(iso) ?? []).sort((a, b) => a.at.localeCompare(b.at)).map((e) => e.post),
        };
    });
    return {
        key, label: monthName.format(first), previous: shift(key, -1), next: shift(key, 1), days,
        total: days.reduce((n, d) => n + (d.inMonth ? d.posts.length : 0), 0), undated,
    };
}
