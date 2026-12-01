/**
 * Which local files the cockpit state refers to: what the VPS must hold to
 * show the register and to stage what JJ has approved.
 */
const pathParam = (url) => {
    const m = /[?&]path=([^&]+)/.exec(url || "");
    if (!m) return null;
    try { return decodeURIComponent(m[1]); } catch { return null; }
};

export function referencedPaths(state) {
    const referenced = new Set();
    const add = (path) => { if (path) referenced.add(path); };
    for (const row of [...(state.wall ?? []), ...(state.desk ?? [])]) {
        for (const v of row.videos ?? []) add(v.path || pathParam(v.url));
        // Stills, and the calendar row's own media, that a desk proposal points
        // at: the gate reads them as `media`, so the VPS needs them too.
        for (const m of row.media ?? []) add(pathParam(m.url));
    }
    for (const row of state.calendar ?? []) {
        for (const m of row.media ?? []) add(pathParam(m.url));
    }
    // Approved and not staged: off the register, but the server that stages
    // the row cannot do it without these.
    for (const row of state.awaitingStaging ?? []) {
        for (const m of row.media ?? []) add(pathParam(m.url));
    }
    return referenced;
}
