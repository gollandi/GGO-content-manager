import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { DocumentStage } from "../components/cancello/Document";
import { readableDetails } from "../lib/cancello/need-details";
import type { Entry } from "../lib/cancello/gate-types";

vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
afterEach(cleanup);

const details = 'AMBER on the page: the recovery time is out of date.\nfinding:{"id":"F-12ab34cd","check":{"kind":"absent","text":"two weeks"}}\n[not fixed 2026-11-30]';

it("leaves Sibilla's machine line out and every word for people in", () => {
    expect(readableDetails(details)).toBe("AMBER on the page: the recovery time is out of date.\n[not fixed 2026-11-30]");
    // Cut off half-way by an older snapshot, it is still the machine's line.
    expect(readableDetails('Words.\nfinding:{"id":"F-12')).toBe("Words.");
    // A sentence that merely mentions a finding is people's.
    expect(readableDetails("The finding: it is old.")).toBe("The finding: it is old.");
    expect(readableDetails(null)).toBe("");
});

it("shows a website proposal without it", () => {
    render(<DocumentStage entry={{ key: "w", website: { patch: null, proposals: [{ need: "Sibilla quality check", details, actionStatus: null, url: "" }] } } as unknown as Entry} />);
    expect(screen.getByText(/recovery time is out of date/)).toBeTruthy();
    expect(screen.queryByText(/finding:/)).toBeNull();
});
