import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import BriefsPage from "../app/briefs/page";

const RECIPIENTS = ["ernesto", "ginevra", "edmondo", "daria", "ambrogio", "jj"];

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("who will read a brief", () => {
    it("promises Ernesto's hearing only when Ernesto will read it, and says when Ambrogio does", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
            handle: "diletta", recipients: RECIPIENTS, board: { threads: [{
                threadId: "brief-diletta-reels", opener: "diletta", recipients: ["ernesto"], participants: ["diletta", "ernesto"], tags: [],
                lastDate: null, closed: false, closedBy: null, pending: false,
                events: [{ id: "q", threadId: "brief-diletta-reels", date: "2026-12-01T10:00:00Z", kind: "message", from: "ernesto", to: "diletta", lang: "en", body: "Received.", tags: ["quick-reply"], pending: false }],
            }], rejected: [], syncedAt: null },
        }))));
        render(<BriefsPage />);
        expect(await screen.findByText(/Ernesto ti ascolta subito dopo JJ/)).toBeTruthy();
        expect(screen.getByText(/Di solito ti arriva una risposta rapida/)).toBeTruthy();
        fireEvent.click(screen.getByLabelText("Ernesto, il piano social"));
        fireEvent.click(screen.getByLabelText(/Ambrogio/));
        expect(screen.queryByText(/Ernesto ti ascolta/)).toBeNull();
        expect(screen.getByText(/una volta a settimana, il lunedì/)).toBeTruthy();
        expect(screen.getByText(/risposta rapida$/)).toBeTruthy();
    });
});
