// @vitest-environment node
// The daily reports and the real narrative service together: what is paid for across a day and its close.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
const { create, cached } = vi.hoisted(() => ({ create: vi.fn(), cached: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
vi.mock("../lib/cache", () => ({ cached }));
vi.mock("../lib/notion/client", () => ({ notion: {} }));
vi.mock("../lib/config", () => ({ notionConfig: { dbs: { agentsActivityLog: vi.fn() } } }));

let dir: string;
let getDailyReports: typeof import("../lib/briefing/reports").getDailyReports;
async function restart() {
    vi.resetModules(); delete (globalThis as Record<string, unknown>).__ggoNarrativesV1;
    ({ getDailyReports } = await import("../lib/briefing/reports"));
}
const run = (startedAt: string) => ({ id: startedAt, run: startedAt, job: "job", status: "Success", startedAt,
    durationMs: 1, rowsWritten: 1, errors: 0, summary: "Completed useful work", errorMessage: "", triggeredBy: "timer" });

beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "ggo-pacing-test-"));
    vi.stubEnv("COCKPIT_SNAPSHOT_DIR", dir); vi.stubEnv("ANTHROPIC_API_KEY", "fixture-key");
    vi.useFakeTimers({ toFake: ["Date"] });
    create.mockReset().mockResolvedValue({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ paragraphs: ["Il lavoro ha preparato una bozza che resta da rivedere con attenzione."] }) }] });
    await restart();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

it("pays for a day six times at most while it runs and once after it closes, with a timer pass every five minutes", async () => {
    const begin = Date.parse("2026-12-01T00:00:00Z"); const FIVE = 5 * 60_000;
    const rows: ReturnType<typeof run>[] = [];
    cached.mockImplementation(async () => [...rows]);
    for (let t = begin; t < begin + 24 * 12 * FIVE; t += FIVE) { // the source changes at every pass
        vi.setSystemTime(t); rows.unshift(run(new Date(t).toISOString()));
        if (t === begin + 60 * FIVE) await restart();
        await getDailyReports({ wait: true });
    }
    expect(create).toHaveBeenCalledTimes(6);
    create.mockClear();
    for (let t = begin + 24 * 12 * FIVE; t < begin + 30 * 12 * FIVE; t += FIVE) {
        vi.setSystemTime(t);
        rows.unshift({ ...run("2026-12-01T23:59:00.000Z"), id: `late-${t}` }); // late rows for the closed day
        if (t === begin + 26 * 12 * FIVE) await restart();
        await getDailyReports({ wait: true });
        if (t < begin + 25 * 12 * FIVE) expect(create).not.toHaveBeenCalled();
    }
    expect(create).toHaveBeenCalledTimes(1);
}, 30_000);
