import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CalendarioPage from "../app/calendario/page";
import { loadCancelloStateWithin } from "../lib/cancello/state";
import { getContentCalendar, type CalendarRow } from "../lib/notion/editorial";

vi.mock("../lib/cancello/state", () => ({ loadCancelloStateWithin: vi.fn() }));
vi.mock("../lib/notion/editorial", () => ({ getContentCalendar: vi.fn() }));

const row = (id: string, title: string, status: string, date: string): CalendarRow => ({
    id, topicTitle: title, status, date, contentType: "Reel",
    assetStatus: null, sourceUrl: null, sanitySync: "", syncedAt: null, topicIds: [], mediaAssetIds: [],
});

afterEach(cleanup);

describe("Calendario", () => {
    it("shows only scheduled rows in the chosen month and keeps their filter during navigation", async () => {
        vi.mocked(loadCancelloStateWithin).mockRejectedValue(new Error("Gate unavailable"));
        vi.mocked(getContentCalendar).mockResolvedValue([
            row("one", "Scheduled fixture", "Scheduled", "2026-12-09"),
            row("two", "Unreviewed fixture", "Review", "2026-12-10"),
            row("three", "January fixture", "Scheduled", "2027-01-10"),
        ]);
        render(await CalendarioPage({ searchParams: Promise.resolve({ m: "2026-12", stato: "programmati" }) }));

        expect(screen.getByRole("link", { name: /Scheduled fixture/ })).toBeTruthy();
        expect(screen.queryByText("Unreviewed fixture")).toBeNull();
        expect(screen.queryByText("January fixture")).toBeNull();
        const nav = within(screen.getByRole("navigation", { name: "Mese" }));
        expect(nav.getByRole("link", { name: "Mese precedente" }).getAttribute("href")).toBe("/calendario?m=2026-11&stato=programmati");
        expect(nav.getByRole("link", { name: "Mese successivo" }).getAttribute("href")).toBe("/calendario?m=2027-01&stato=programmati");
        expect(screen.getByRole("link", { name: "Programmati", exact: true }).getAttribute("aria-current")).toBe("page");
        expect(screen.getByRole("link", { name: "Tutte le uscite" }).getAttribute("href")).toBe("/calendario?m=2026-12");
    });

    it("distinguishes an empty scheduled month from an unreadable calendar", async () => {
        vi.mocked(getContentCalendar).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("Calendar unavailable"));
        const props = { searchParams: Promise.resolve({ m: "2026-12", stato: "programmati" }) };
        const view = render(await CalendarioPage(props));
        expect(screen.getByText("Nessun post programmato in questo mese.")).toBeTruthy();
        view.unmount();

        render(await CalendarioPage(props));
        expect(screen.getByRole("alert").textContent).toContain("Il calendario non risponde");
        expect(screen.queryByText("Nessun post programmato in questo mese.")).toBeNull();
    });
});
