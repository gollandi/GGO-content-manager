// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { cached, prepareNarrative } = vi.hoisted(() => ({
    cached: vi.fn(),
    prepareNarrative: vi.fn(),
}));

vi.mock("../lib/cache", () => ({ cached }));
vi.mock("../lib/briefing/service", () => ({ prepareNarrative }));
vi.mock("../lib/notion/client", () => ({ notion: { databases: { query: vi.fn() } } }));
vi.mock("../lib/config", () => ({ notionConfig: { dbs: { agentsActivityLog: vi.fn() } } }));

import { getDailyReports } from "../lib/briefing/reports";

const run = (date: string) => ({
    id: date,
    run: `run-${date}`,
    job: "daily-job",
    status: "Success",
    startedAt: `${date}T12:00:00.000Z`,
    durationMs: 100,
    rowsWritten: 1,
    errors: 0,
    summary: "Completed useful work",
    errorMessage: "",
    triggeredBy: "timer",
});

describe("daily report model spend", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-01T12:00:00.000Z"));
        cached.mockResolvedValue([
            run("2026-12-01"),
            run("2026-11-30"),
            run("2026-11-29"),
            run("2026-11-28"),
        ]);
        prepareNarrative.mockImplementation(async ({ fallback, start }: { fallback: string[]; start: boolean }) => ({
            paragraphs: fallback,
            status: start ? "ready" : "basic",
            generatedAt: start ? "2026-12-01T12:00:00.000Z" : null,
        }));
    });

    afterEach(() => vi.useRealTimers());

    it("starts at most the two newest daily narratives during the warm-up", async () => {
        await getDailyReports({ wait: true });

        expect(prepareNarrative).toHaveBeenCalledTimes(4);
        expect(prepareNarrative.mock.calls.map(([input]) => ({ key: input.key, start: input.start, wait: input.wait }))).toEqual([
            { key: "Giornale di bordo: 2026-12-01", start: true, wait: true },
            { key: "Giornale di bordo: 2026-11-30", start: true, wait: true },
            { key: "Giornale di bordo: 2026-11-29", start: false, wait: true },
            { key: "Giornale di bordo: 2026-11-28", start: false, wait: true },
        ]);
    });

    it("keeps the same limit on a visit and pays for nothing when told not to start", async () => {
        const started = () => prepareNarrative.mock.calls.filter(([input]) => input.start).map(([input]) => input.key);
        await getDailyReports();
        expect(started()).toEqual(["Giornale di bordo: 2026-12-01", "Giornale di bordo: 2026-11-30"]);
        prepareNarrative.mockClear();
        await getDailyReports({ start: false, wait: true });
        expect(started()).toEqual([]);
    });

    const input = async (date: string) => {
        prepareNarrative.mockClear();
        await getDailyReports({ wait: true });
        return prepareNarrative.mock.calls.map(([i]) => i).find((i) => i.key.endsWith(date));
    };
    it("refreshes the current day every four hours at most", async () => {
        expect((await input("2026-12-01")).freshSince).toBe(Date.parse("2026-12-01T08:00:00Z"));
    });
    it("pays for a closed day once, from an hour after the London midnight that closed it", async () => {
        expect(await input("2026-11-30")).toMatchObject({ start: true, freshSince: Date.parse("2026-12-01T01:00:00Z") });
        vi.setSystemTime(new Date("2026-12-01T00:30:00Z"));
        cached.mockResolvedValue([run("2026-11-30"), run("2026-11-29")]);
        expect((await input("2026-11-30")).start).toBe(false);
    });
    it("follows London time in summer and across the clock change", async () => {
        vi.setSystemTime(new Date("2026-07-02T12:00:00Z")); cached.mockResolvedValue([run("2026-07-02"), run("2026-07-01")]);
        expect((await input("2026-07-01")).freshSince).toBe(Date.parse("2026-07-02T00:00:00Z"));
        vi.setSystemTime(new Date("2026-10-26T12:00:00Z")); cached.mockResolvedValue([run("2026-10-26"), run("2026-10-25")]);
        expect((await input("2026-10-25")).freshSince).toBe(Date.parse("2026-10-26T01:00:00Z"));
    });
});
