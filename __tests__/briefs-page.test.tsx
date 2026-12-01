import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import BriefsPage from "../app/briefs/page";

const RECIPIENTS = ["ernesto", "ginevra", "edmondo", "daria", "ambrogio", "jj"];

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("who will read a brief", () => {
    it("promises Ernesto's hearing only when Ernesto will read it, and says when Ambrogio does", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
            handle: "diletta", recipients: RECIPIENTS, board: { threads: [], rejected: [], syncedAt: null },
        }))));
        render(<BriefsPage />);
        expect(await screen.findByText(/Ernesto ti ascolta subito dopo JJ/)).toBeTruthy();
        fireEvent.click(screen.getByLabelText("Ernesto, il piano social"));
        fireEvent.click(screen.getByLabelText(/Ambrogio/));
        expect(screen.queryByText(/Ernesto ti ascolta/)).toBeNull();
        expect(screen.getByText(/una volta a settimana, il lunedì/)).toBeTruthy();
    });
});
