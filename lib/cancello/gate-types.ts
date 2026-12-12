import type { CollaboratorMark } from "./notes";

/** Legacy snapshots capped the Desk text at this length. */
export const DESK_BODY_PREVIEW_LENGTH = 700;

/** The gate as its page reads it: the state route's answer, and one line of the queue. */

export type Decision = "approve" | "modify" | "reject" | "done" | "delete" | "send" | "settle" | "comment" | "ready" | "request";
export type Target = "desk" | "calendar" | "website";

export interface VideoRef { url: string; name?: string; path?: string; ageDays?: number }
/** `platform`: the one Notion platform a render is for (Media Assets "Platform"); absent, it serves every platform. */
export interface MediaRef { kind: "image" | "video"; url: string; platform?: string }
export interface DeskRow {
    rowId: string; url: string; title: string; type: string; status: string;
    priority: string; due: string | null; correction: string; body: string;
    videos: VideoRef[]; media: MediaRef[]; calendarRowIds?: string[];
}
export interface CalendarRow {
    rowId: string; title: string; contentType: string | null; status: string; platforms: string | null;
    date: string | null; variant: string | null; caption: string; hashtags: string; notes: string;
    canva: string | null; hasAssets: boolean; media: MediaRef[]; url: string;
    orderedBy?: string | null; sanitySync?: string;
    /** A story's link destination. */
    sourceUrl?: string | null;
    staged?: { platform: string; format: string | null; caption: string; hashtags: string[];
        storyLinkUrl: string | null; images: MediaRef[]; video: MediaRef | null }[];
    mediaUnavailable?: number;
    mediaIgnored?: number;
    /** Posts handed to Buffer with no certain answer, waiting for JJ's check. */
    held?: { sanityId: string; platform: string; message: string; reason: string | null }[];
    heldUnreadable?: boolean;
}
export interface WebsiteArticle {
    rowId: string; title: string; status: string | null; category: string | null; reviewDue: string | null;
    lastReviewed: string | null; liveUrl: string | null; url: string;
    proposals: { need: string; details: string; actionStatus: string | null; url: string }[];
    patch: {
        id: string; title: string | null; rationale: string | null; sources: string[];
        operations: { type: string; anchorText: string | null; newText: string | null; blocksText: string | null; blocksCount: number }[];
        sanityDocId: string; batch?: string;
    } | null;
    patchState?: "awaiting-publish" | "published" | "stale";
    draftId?: string;
    draftType?: string;
}
export interface ReviewState { readModel?: import("../cockpit/snapshots").SnapshotFreshness;
    wall: DeskRow[];
    desk: DeskRow[];
    calendar: CalendarRow[];
    website: WebsiteArticle[];
    generatedAt: string;
    cached?: boolean;
    error?: string;
}

/** One line of the register, whatever family it came from. */
export interface Entry {
    key: string;
    rowId: string;
    target: Target;
    family: "Social" | "Buffer" | "Desk" | "Website";
    title: string;
    stateLabel: string;
    dueDays: number | null;
    hasMedia: boolean;
    notionUrl: string;
    /** A collaborator's latest mark ("ready for JJ" or "changes requested"), read once from the row's notes. */
    mark?: CollaboratorMark | null;
    desk?: DeskRow;
    calendar?: CalendarRow;
    website?: WebsiteArticle;
}

export interface HandOff {
    outcome: "not-approved" | "awaiting-staging" | "handed-off" | "partial";
    calendarStatus?: string;
    posts: { sanityId: string; outcome: string; detail?: string }[];
}
