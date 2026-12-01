// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const { brief, reports } = vi.hoisted(() => ({ brief: vi.fn(), reports: vi.fn() }));
vi.mock("../lib/cache", () => ({ withFreshReads: (work: () => unknown) => work() }));
vi.mock("../lib/notion/brief", () => ({ getMorningBrief: brief }));
vi.mock("../lib/briefing/reports", () => ({ getDailyReports: reports }));

import { warmBriefings } from "../lib/briefing/warm";

const day = (status: string) => ({ narrative: { status } });

beforeEach(() => { vi.resetAllMocks(); brief.mockResolvedValue({ narrative: { status: "ready" } }); });

it("counts days left unpaid on purpose as skipped, not as unavailable", async () => {
    reports.mockResolvedValue({ days: ["ready", "ready", "basic", "basic", "ready"].map(day) });
    expect(await warmBriefings()).toEqual({ ready: 4, skipped: 2, unavailable: 0 });
});

it("counts an earlier reading whose refresh failed as unavailable", async () => {
    reports.mockResolvedValue({ days: [{ narrative: { status: "ready", olderSource: true, refreshFailed: true } }, { narrative: { status: "ready", olderSource: true } }] });
    expect(await warmBriefings()).toEqual({ ready: 2, skipped: 0, unavailable: 1 });
});

it("still counts failed narratives and a failed read as unavailable", async () => {
    reports.mockResolvedValue({ days: ["unavailable", "basic"].map(day) });
    expect(await warmBriefings()).toEqual({ ready: 1, skipped: 1, unavailable: 1 });
    reports.mockRejectedValue(new Error("fixture"));
    expect(await warmBriefings()).toEqual({ ready: 1, skipped: 0, unavailable: 1 });
});
