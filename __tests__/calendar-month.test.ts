import { describe, expect, it } from "vitest";
import { buildMonth, londonDay, monthKey, type MonthSource } from "../lib/social/calendar-month";

const NOW = new Date("2026-12-01T16:22:00Z");
const row = (over: Partial<MonthSource>): MonthSource => ({ id: "a-1", topicTitle: "t", status: "Draft", date: "2026-12-04", contentType: "Reel", ...over });
const on = (rows: MonthSource[], iso: string, gate: string[] = [], key = "2026-12") =>
    buildMonth(rows, key, new Set(gate), NOW).days.find((d) => d.iso === iso)!.posts;

describe("the calendar month", () => {
    it("runs whole weeks from Monday and shows the neighbours' days", () => {
        const m = buildMonth([row({ date: "2026-11-30", status: "Review" })], "2026-12", new Set(), NOW);
        expect(m.days).toHaveLength(35);
        expect(m.days[0]).toMatchObject({ iso: "2026-11-30", inMonth: false });
        expect(m.days[0].posts).toHaveLength(1);
        expect(m.total).toBe(0);
        expect([m.label, m.previous, m.next]).toEqual(["dicembre 2026", "2026-11", "2027-01"]);
        expect(m.days.find((d) => d.today)?.iso).toBe("2026-12-01");
    });
    it("opens at the gate only a post the gate knows", () => {
        expect(on([row({ status: "Review" })], "2026-12-04", ["a-1"])[0]).toMatchObject({ href: "/review#calendar%3Aa-1", external: false, word: "Da decidere" });
        expect(on([row({ status: "Review" })], "2026-12-04")[0]).toMatchObject({ href: "https://www.notion.so/a1", external: true });
    });
    it("says a passed day, but not of what is published or due today", () => {
        expect(on([row({ status: "Review", date: "2026-11-30" })], "2026-11-30")[0]).toMatchObject({ tone: "late", word: "Da decidere, data passata" });
        expect(on([row({ status: "Published", date: "2026-11-30" })], "2026-11-30")[0]).toMatchObject({ tone: "settled", word: "Pubblicato nel registro" });
        expect(on([row({ status: "Scheduled" })], "2026-12-04")[0].word).toBe("Programmato nel registro");
        expect(on([row({ status: "Review", date: "2026-12-01T08:30:00Z" })], "2026-12-01")[0]).toMatchObject({ tone: "turn", time: "08:30" });
    });
    it("leaves archived rows out and keeps undated ones apart", () => {
        const m = buildMonth([row({ status: "Archived" }), row({ date: null }), row({ date: null, status: "Published" })], "2026-12", new Set(), NOW);
        expect(m.total).toBe(0);
        expect(m.undated).toHaveLength(1);
    });
    it("places a moment on its London day and refuses a malformed month", () => {
        expect(londonDay("2026-06-30T23:30:00Z")).toBe("2026-07-01");
        expect(monthKey("2026-13", NOW)).toBe("2026-12");
        expect(monthKey("2027-02", NOW)).toBe("2027-02");
    });
});
