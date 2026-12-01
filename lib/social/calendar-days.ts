import { localToday } from "../house/families";

/** The next days of the calendar and what already stands on each. */

export interface CalendarDay { iso: string; weekday: string; day: string; posts: string[] }

/** True when a slot's day is behind us, in the reader's own time. */
export function slotIsPast(date: string | null | undefined, now = new Date()): boolean {
    return Boolean(date) && date!.slice(0, 10) < localToday(now);
}

export function comingDays(rows: { title: string; date: string | null }[], count = 14, now = new Date()): CalendarDay[] {
    return Array.from({ length: count }, (_, i) => {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, 12);
        const iso = localToday(d);
        return {
            iso,
            weekday: d.toLocaleDateString("it-IT", { weekday: "short" }),
            day: d.toLocaleDateString("it-IT", { day: "numeric", month: "short" }),
            posts: rows.filter((r) => r.date?.slice(0, 10) === iso).map((r) => r.title),
        };
    });
}
