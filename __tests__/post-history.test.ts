import { describe, expect, it } from "vitest";
import { readHistory } from "../lib/cancello/history";
import { formatNote } from "../lib/cancello/notes";
import { comingDays, slotIsPast } from "../lib/social/calendar-days";
import { sentBackByJJ, submissionState, waitingForCorrection, type SubmissionView } from "../lib/social/submission-state";

describe("readHistory", () => {
    it("reads every line the cockpit writes and leaves the rest alone", () => {
        const at = new Date("2026-11-30T16:42:00Z");
        const notes = [
            "[page-story:abc@2026-11-01]",
            formatNote({ label: "Diletta" }, "ready", "Tutto a posto", at),
            formatNote({ label: "JJ" }, "rework", "Togli il [40]", at),
            formatNote({ label: "Diletta" }, "note", "ok", at),
            "una riga della casa",
        ].join("\n");
        const { events, rest } = readHistory(notes);
        expect(events).toEqual([
            { at: "2026-11-30T16:42:00Z", by: "Diletta", what: "ha controllato: pronto per JJ", text: "Tutto a posto", sentBack: false },
            { at: "2026-11-30T16:42:00Z", by: "JJ", what: "ha rimandato", text: "Togli il (40)", sentBack: true },
            { at: "2026-11-30T16:42:00Z", by: "Diletta", what: "ha scritto", text: "ok", sentBack: false },
        ]);
        expect(rest).toBe("[page-story:abc@2026-11-01]\nuna riga della casa");
    });
    it("takes no one else's word for a post sent back", () => {
        expect(readHistory("[2026-11-30 16:42 · Diletta · sent back] no").events[0].sentBack).toBe(false);
        expect(readHistory(null)).toEqual({ events: [], rest: "" });
    });
});

const sub = (over: Partial<SubmissionView>): SubmissionView => ({
    id: "a", title: "Controlli", contentType: "Static", channels: ["Instagram"], caption: "", hashtags: "", date: null,
    createdAt: "2026-11-28T10:00:00Z", state: "filed", error: null, name: "Diletta", withdrawable: false, status: "Draft",
    notes: "[2026-11-30 10:00 · JJ · sent back] No", unreadable: false, files: [], ...over,
});

describe("a post sent back", () => {
    it("waits for its author until a later proposal answers it", () => {
        const back = sub({});
        expect(submissionState(back)).toBe("Rimandato da JJ");
        expect(waitingForCorrection([back])).toEqual([back]);
        const retry = { id: "b", title: " controlli ", createdAt: "2026-12-01T10:00:00Z", notes: "", status: "Review" };
        expect(waitingForCorrection([back, sub(retry)])).toEqual([]);
        // A retry that never arrived does not answer it, nor does an older post.
        for (const state of ["withdrawn", "failed"]) expect(waitingForCorrection([back, sub({ ...retry, state })])).toEqual([back]);
        expect(waitingForCorrection([back, sub({ ...retry, createdAt: "2026-11-01T10:00:00Z" })])).toEqual([back]);
    });
    it("is not claimed for a row that is elsewhere or unreadable", () => {
        for (const over of [{ status: "Review" }, { unreadable: true }, { state: "withdrawn" }, { state: "processing" }, { notes: "" }]) {
            expect(sentBackByJJ(sub(over))).toBe(false);
        }
    });
});

describe("the coming days", () => {
    it("names what stands on each day and starts from today", () => {
        const now = new Date(2026, 11, 1, 23, 30);
        const days = comingDays([{ title: "A", date: "2026-12-02" }, { title: "B", date: "2026-12-02T09:00:00.000Z" }, { title: "C", date: null }], 14, now);
        expect(days).toHaveLength(14);
        expect(days[0].iso).toBe("2026-12-01");
        expect(days[1]).toMatchObject({ iso: "2026-12-02", posts: ["A", "B"] });
        expect(days[2].posts).toEqual([]);
        expect(slotIsPast("2026-11-30", now)).toBe(true);
        expect(slotIsPast("2026-12-01", now)).toBe(false);
        expect(slotIsPast(null, now)).toBe(false);
    });
});

import { operationViews } from "../lib/cancello/patches";

it("a website change is shown whole: JJ approves what he can read", () => {
    const long = "x".repeat(1500);
    const [v] = operationViews({ operations: [{ type: "replace-text", anchorText: long, newText: long }] } as never);
    expect(v.newText).toBe(long);
    expect(v.anchorText).toBe(long);
});
