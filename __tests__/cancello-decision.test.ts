// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { retrieve, update } = vi.hoisted(() => ({ retrieve: vi.fn(), update: vi.fn() }));

const { recordSendOrder, withdrawSendOrder } = vi.hoisted(() => ({ recordSendOrder: vi.fn(), withdrawSendOrder: vi.fn() }));
vi.mock("../lib/cancello/send-orders", () => ({
    recordSendOrder, withdrawSendOrder, readLinkedInDestination: () => 'personal', sendOrderIds: () => new Set<string>(), sendOrderKey: (id: string) => id.replace(/-/g, "").toLowerCase(),
}));
vi.mock("../lib/notion/client", () => ({
    notion: { pages: { retrieve, update, create: vi.fn() } },
}));
vi.mock("../lib/config", () => ({
    notionConfig: {
        dbs: {
            ernestoDesk: () => "desk-db",
            contentCalendar: () => "calendar-db",
        },
    },
}));
vi.mock("../lib/cancello/patches", () => ({ findPatchForAsset: vi.fn(() => null) }));
vi.mock("../lib/cancello/house", () => ({ kickstartJob: vi.fn(), runHouseScript: vi.fn() }));
vi.mock("../lib/cancello/state", () => ({ invalidateCancelloCache: vi.fn() }));
const { sendRow, getRow } = vi.hoisted(() => ({ sendRow: vi.fn(), getRow: vi.fn() }));
vi.mock("../lib/cancello/buffer-send", () => ({
    sendRow,
    liveDeps: { getRow },
    isOrderedByJJ: (row: { orderedBy: string | null }) => row.orderedBy === "JJ",
}));

const { prepareDeskDecision } = vi.hoisted(() => ({ prepareDeskDecision: vi.fn() }));
vi.mock("../lib/social/comments-notion", () => {
    class CommentActError extends Error {}
    return { prepareDeskDecision, CommentActError };
});

import { applyCancelloDecision, OWNER, DecisionForbiddenError } from "../lib/cancello/decision";
import { CommentActError } from "../lib/social/comments-notion";

describe("Cancello decisions", () => {
    beforeEach(() => {
        retrieve.mockReset();
        update.mockReset();
        update.mockResolvedValue({});
    });

    it("deletes a Desk proposal by archiving its Notion page and keeps an optional reason", async () => {
        retrieve.mockResolvedValue({ parent: { type: "database_id", database_id: "desk-db" } });

        const result = await applyCancelloDecision({
            rowId: "desk-row",
            target: "desk",
            decision: "delete",
            comment: "Duplicato",
        }, OWNER);

        expect(result).toEqual(expect.objectContaining({ status: "Deleted", archived: true }));
        expect(update).toHaveBeenCalledWith(expect.objectContaining({
            page_id: "desk-row",
            archived: true,
            properties: {
                Correction: { rich_text: [{ text: { content: "Duplicato" } }] },
            },
        }));
    });

    it("allows deletion without a reason", async () => {
        retrieve.mockResolvedValue({ parent: { type: "database_id", database_id: "calendar-db" } });

        await applyCancelloDecision({ rowId: "calendar-row", target: "calendar", decision: "delete" }, OWNER);

        expect(update).toHaveBeenCalledWith({ page_id: "calendar-row", archived: true });
    });

    it("refuses to archive a row outside the declared target database", async () => {
        retrieve.mockResolvedValue({ parent: { type: "database_id", database_id: "different-db" } });

        await expect(applyCancelloDecision({
            rowId: "wrong-row",
            target: "desk",
            decision: "delete",
        }, OWNER)).rejects.toThrow(/not a desk proposal/);

        expect(update).not.toHaveBeenCalled();
    });

    it("marks calendar work completed elsewhere as Archived", async () => {
        retrieve.mockResolvedValue({ properties: {} });
        const result = await applyCancelloDecision({
            rowId: "calendar-row",
            target: "calendar",
            decision: "done",
            comment: "Already posted manually",
        }, OWNER);

        expect(result.status).toBe("Archived");
        expect(update).toHaveBeenCalledWith(expect.objectContaining({
            page_id: "calendar-row",
            properties: expect.objectContaining({ Status: { select: { name: "Archived" } } }),
        }));
    });

    it("approving any row is final since 27 November: the hand-off is attempted at once and JJ's line is signed", async () => {
        sendRow.mockReset();
        sendRow.mockResolvedValue({ outcome: "awaiting-staging", posts: [] });
        getRow.mockResolvedValue({ orderedBy: "Team" });

        const result = await applyCancelloDecision({ rowId: "cal", target: "calendar", decision: "approve" }, OWNER);

        expect(sendRow).toHaveBeenCalledTimes(1);
        expect(result).toEqual(expect.objectContaining({ status: "Approved" }));
    });

    it("approving a row JJ ordered is final: the hand-off is attempted at once", async () => {
        sendRow.mockReset();
        sendRow.mockResolvedValue({ outcome: "awaiting-staging", posts: [] });
        getRow.mockResolvedValue({ orderedBy: "JJ" });

        const result = await applyCancelloDecision({ rowId: "cal", target: "calendar", decision: "approve" }, OWNER);

        expect(sendRow).toHaveBeenCalledTimes(1);
        expect(result).toEqual(expect.objectContaining({ send: expect.objectContaining({ outcome: "awaiting-staging" }) }));
    });

    it.each([
        { chosen: ["Instagram"], kept: ["Instagram", "YouTube"] },
        { chosen: ["Facebook"], kept: ["Facebook", "YouTube"] },
        { chosen: ["Instagram", "Facebook"], kept: null },
    ])("persists $chosen without touching the other destinations", async ({ chosen, kept }) => {
        const page = { parent: { type: "database_id", database_id: "calendar-db" },
            properties: { Status: { type: "select", select: { name: "Review" } } } };
        retrieve.mockResolvedValue(page);
        getRow.mockResolvedValue({ status: "Review", platforms: ["Instagram", "Facebook", "YouTube"], sanityIds: [] });
        sendRow.mockResolvedValue({ outcome: "awaiting-staging" });
        await applyCancelloDecision({ rowId: "cal", target: "calendar", decision: "approve", metaDestinations: chosen }, OWNER);
        const { properties } = update.mock.calls[0][0];
        expect(properties.Status).toEqual({ select: { name: "Approved" } });
        expect(properties["Sanity Sync"]).toEqual({ rich_text: [] });
        expect(properties.Platform).toEqual(kept ? { multi_select: kept.map((name) => ({ name })) } : undefined);
        expect(recordSendOrder).toHaveBeenCalledWith("cal", "JJ", undefined, undefined, chosen);
        expect(recordSendOrder.mock.invocationCallOrder.at(-1)!).toBeLessThan(sendRow.mock.invocationCallOrder.at(-1)!);
    });

    it.each([{ choice: [] }, { choice: ["TikTok"] }, { choice: ["Instagram", "Instagram"] }, { choice: ["Instagram"] }])("rejects invalid or stale $choice before writing", async ({ choice }) => {
        retrieve.mockResolvedValue({ parent: { type: "database_id", database_id: "calendar-db" } });
        getRow.mockResolvedValue({ status: "Review", platforms: ["Instagram"], sanityIds: [] });
        sendRow.mockClear();
        await expect(applyCancelloDecision({ rowId: "cal", target: "calendar", decision: "approve", metaDestinations: choice }, OWNER))
            .rejects.toBeInstanceOf(DecisionForbiddenError);
        expect(update).not.toHaveBeenCalled();
        expect(sendRow).not.toHaveBeenCalled();
    });

    it("saves the destination before a LinkedIn approval can defer to staging", async () => {
        getRow.mockResolvedValue({ platforms: ["LinkedIn"], sanityIds: [] });
        sendRow.mockResolvedValue({ outcome: "awaiting-staging", posts: [] });
        const input = { rowId: "cal", target: "calendar", decision: "approve" } as const;
        await expect(applyCancelloDecision(input, OWNER)).rejects.toThrow(/Scegli il profilo LinkedIn/);
        expect(update).not.toHaveBeenCalled();
        await applyCancelloDecision({ ...input, linkedinDestination: "practice" }, OWNER);
        expect(recordSendOrder).toHaveBeenCalledWith("cal", "JJ", undefined, "practice");
        expect(sendRow).toHaveBeenCalledWith("cal", expect.anything(), expect.objectContaining({ linkedinDestination: "practice" }));
        expect(recordSendOrder.mock.invocationCallOrder.at(-1)!).toBeLessThan(sendRow.mock.invocationCallOrder.at(-1)!);
    });

    it("refuses to send a LinkedIn retry to a different profile than approved", async () => {
        sendRow.mockClear();
        getRow.mockResolvedValueOnce({ status: "Approved", platforms: ["LinkedIn"], sanityIds: [] });
        await expect(applyCancelloDecision({
            rowId: "cal", target: "calendar", decision: "send", linkedinDestination: "practice",
        }, OWNER)).rejects.toThrow(/approvato per Giangiacomo Ollandini/);
        expect(sendRow).not.toHaveBeenCalled();
    });

    it("the second flip hands the row to the publisher without touching its Notion status first", async () => {
        getRow.mockResolvedValueOnce({ platforms: ["Instagram"], sanityIds: [] });
        sendRow.mockReset();
        sendRow.mockResolvedValue({ outcome: "handed-off", calendarStatus: "Scheduled", posts: [] });

        const result = await applyCancelloDecision({ rowId: "cal", target: "calendar", decision: "send" }, OWNER);

        expect(update).not.toHaveBeenCalled();
        expect(result).toEqual(expect.objectContaining({ status: "Scheduled" }));
    });

    it("refuses a send outside the calendar", async () => {
        await expect(applyCancelloDecision({ rowId: "d", target: "desk", decision: "send" }, OWNER)).rejects.toThrow(/calendar rows only/);
    });

    it("prepares a Desk decision (the reply stamp) before the status flip, and refuses when it refuses", async () => {
        const order: string[] = [];
        prepareDeskDecision.mockImplementation(async () => { order.push("prepare"); });
        update.mockImplementation(async () => { order.push("flip"); return {}; });
        await applyCancelloDecision({ rowId: "desk-row", target: "desk", decision: "approve" }, OWNER);
        expect(order).toEqual(["prepare", "flip"]);
        expect(prepareDeskDecision).toHaveBeenCalledWith("desk-row", null, "approve", { label: "JJ" });

        update.mockClear();
        prepareDeskDecision.mockRejectedValueOnce(new CommentActError("approve it in Comments"));
        await expect(applyCancelloDecision({ rowId: "desk-row", target: "desk", decision: "approve" }, OWNER)).rejects.toBeInstanceOf(DecisionForbiddenError);
        expect(update).not.toHaveBeenCalled();
    });
});
