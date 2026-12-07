import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AtrioPage from "../app/page";
import { getHouseState, type HouseState } from "../lib/house/state";

vi.mock("../lib/house/state", () => ({ getHouseState: vi.fn() }));

const state: HouseState = {
    generatedAt: "2026-12-07T10:00:00Z",
    awaiting: {
        total: 5, held: 81, social: 77, desk: 7, website: 2, impact: 0,
        oldestDays: 2, scheduled: 2, needsOpen: 0, questions: 75,
        questionsByKind: { question: 47, "plan-proposal": 2, recommendation: 26 },
        questionsOldestDays: 14,
    },
    night: null, week: null, editorial: null, pif: null, runs: { active: 0, failed: 0 },
    retros: 0, ambrogioPending: 0, snapshot: null, errors: [],
};

afterEach(cleanup);

describe("Oggi", () => {
    it("identifies the full gate queue and the size of the first batch", async () => {
        vi.mocked(getHouseState).mockResolvedValue(state);
        render(await AtrioPage());

        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("86 elementi al Cancello");
        const gate = screen.getByRole("region", { name: "Il Cancello" });
        expect(within(gate).getByText("77 social · 7 scrivania editoriale · 2 pagine")).toBeTruthy();
        expect(within(gate).getByText(/81 nella coda completa/)).toBeTruthy();
        expect(within(gate).getByRole("link", { name: "Apri i primi 5" }).getAttribute("href")).toBe("/review");
        expect(screen.getByText(/75 in attesa/)).toBeTruthy();
        expect(screen.getByRole("link", { name: /Programmati Consulta per mese/ }).getAttribute("href")).toBe("/calendario?stato=programmati");
    });

    it("uses an unavailable state when the gate read failed", async () => {
        vi.mocked(getHouseState).mockResolvedValue({ ...state, awaiting: null });
        render(await AtrioPage());
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Il Cancello non risponde");
        expect(screen.queryByText(/elementi al Cancello/)).toBeNull();
    });
});
