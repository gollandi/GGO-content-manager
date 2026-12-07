import type { CancelloState, DeskRow } from "./state";
import { DESK_BODY_PREVIEW_LENGTH } from "./gate-types";
import { mayAct, visibleCancelloSections } from "../auth/permissions";
import type { Role } from "../auth/roles";

/**
 * Only the admin reviews complete question text. Machines and other readers
 * retain the Desk excerpts, and the social role sees no Desk rows.
 */
export function viewFor(state: CancelloState, role: Role | null): CancelloState {
    const extended = (row: DeskRow) => row.bodyComplete !== undefined || row.bodyLinks !== undefined ||
        (typeof row.body === "string" && row.body.length > DESK_BODY_PREVIEW_LENGTH);
    const excerpt = (row: DeskRow): DeskRow => extended(row)
        ? { ...row, body: row.body?.slice(0, DESK_BODY_PREVIEW_LENGTH), bodyComplete: undefined, bodyLinks: undefined }
        : row;
    if (!role) return state.desk.some(extended) ? { ...state, desk: state.desk.map(excerpt) } : state;
    const show = visibleCancelloSections(role);
    return {
        ...state,
        // For the media sync (service token) only.
        awaitingStaging: undefined,
        wall: show.wall ? state.wall : [],
        desk: !show.desk ? [] : role === "admin" ? state.desk : state.desk.map(excerpt),
        // A post in doubt is JJ's to settle; what Buffer answered is not shown.
        calendar: !show.calendar ? [] : mayAct(role, "calendar", "settle") ? state.calendar
            : state.calendar.map((row) => ({ ...row, held: undefined, heldUnreadable: undefined })),
        website: show.website ? state.website : [],
        warnings: show.desk && show.website ? state.warnings : [],
    };
}

/**
 * The recorded media paths of the calendar rows a role is shown. The media
 * route serves any file under the media root by path; for the social media
 * manager it serves only these, so Desk, wall and website assets hidden
 * from the register cannot be fetched by guessing a path.
 */
export function calendarMediaPaths(state: CancelloState): Set<string> {
    const out = new Set<string>();
    for (const row of state.calendar) {
        for (const m of row.media ?? []) {
            const q = m.url.indexOf("?");
            if (q < 0) continue;
            const p = new URLSearchParams(m.url.slice(q + 1)).get("path");
            if (p) out.add(p);
        }
    }
    return out;
}
