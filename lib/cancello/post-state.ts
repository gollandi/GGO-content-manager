/**
 * What a staged socialPost's own record says about its delivery — pure rules,
 * shared by the hand-off (./buffer-send.ts), the approval (./decision.ts) and
 * the register's state (./state.ts).
 *
 * A post is in one of four states: waiting (or refused, `failed`), both of
 * which may be staged and sent again; held, when it was handed over and
 * nothing certain came back; or out. Held is the hand-off's lock left in
 * place (`buffer.status = sending`), not a new status, so every guard that
 * stops at the lock — the house's `leftTheHouse` (core/sanity-client.js)
 * included — stops at a held post too. Only JJ's answer lifts it.
 */

export interface PostRecord {
    _id: string;
    _rev?: string;
    status?: string | null;
    buffer?: {
        postId?: string | null;
        status?: string | null;
        lastError?: string | null;
        lastAttemptedAt?: string | null;
    } | null;
}

/** Published, or handed to Buffer by any path (Studio, a previous run). */
export function alreadySent(doc: PostRecord | undefined): boolean {
    if (!doc) return false;
    if (doc.status === "published") return true;
    return Boolean(doc.buffer?.postId) && doc.buffer?.status !== "failed";
}

/**
 * Handed over, outcome unknown. A draft JJ has settled as not sent (`failed`)
 * speaks for a twin published by hand while the send was still in doubt.
 */
export function isHeld(draft: PostRecord | undefined, published: PostRecord | undefined): boolean {
    if (alreadySent(draft) || alreadySent(published)) return false;
    if (draft?.buffer?.status === "sending") return true;
    return published?.buffer?.status === "sending" && draft?.buffer?.status !== "failed";
}

/**
 * Whether the site's error answer means the post certainly did not reach
 * Buffer. A 4xx is a refusal; no answer (0), a 5xx, a 408 or an unreadable
 * success may each come after Buffer has taken the post.
 */
export function isRefusal(httpStatus: number): boolean {
    return httpStatus >= 400 && httpStatus < 500 && httpStatus !== 408;
}

// notion-to-sanity-sync's ids: social-<calendar row>-<platform>-<format>.
const POST_ID = /^(social-.+-(instagram|facebook|linkedin|youtube))-(post|reel|carousel|story)$/;
const FORMATS = ["post", "reel", "carousel", "story"];
const PLATFORM_LABEL: Record<string, string> = { instagram: "Instagram", facebook: "Facebook", linkedin: "LinkedIn", youtube: "YouTube" };

export function platformLabel(id: string): string {
    return PLATFORM_LABEL[POST_ID.exec(id)?.[2] ?? ""] ?? id;
}

/** The same row's post on the same platform under its other formats. */
export function otherFormatIds(id: string): string[] {
    const match = POST_ID.exec(id);
    return match ? FORMATS.filter((f) => f !== match[3]).map((f) => `${match[1]}-${f}`) : [];
}

/** Every document id a row's posts may have: both versions, every format. */
export function recordIds(ids: string[]): string[] {
    return withOtherFormats(ids).flatMap((id) => [`drafts.${id}`, id]);
}

export function withOtherFormats(ids: string[]): string[] {
    return [...new Set(ids.flatMap((id) => [id, ...otherFormatIds(id)]))];
}

export function heldMessage(id: string): string {
    return `${platformLabel(id)}: la consegna non ha avuto una risposta certa. `
        + "Controlla su Buffer e RobinReach se il post è in coda, programmato, in pubblicazione o pubblicato. Una bozza non conta.";
}

export type RestagePlan =
    | { kind: "all" }
    | { kind: "unsent" }
    | { kind: "none" }
    | { kind: "blocked"; reason: string };

/**
 * Whether a row's staging may be cleared so the house stages it afresh.
 * `docs` are the records under `recordIds(ids)`; `platforms` the row's own,
 * so one added by a rework is staged even when every earlier post is out.
 * A post that has left must keep a record that stops a second send. The
 * published document is one staging never writes; a draft is not, so a row
 * is restaged around a sent post only once that post is published.
 */
export function restagePlan(ids: string[], docs: PostRecord[], platforms: string[] = []): RestagePlan {
    const byId = new Map(docs.map((d) => [d._id, d]));
    const held = withOtherFormats(ids).find((id) => isHeld(byId.get(`drafts.${id}`), byId.get(id)));
    if (held) return { kind: "blocked", reason: heldMessage(held) };
    const twinStillSending = ids.find((id) => byId.get(id)?.buffer?.status === "sending"
        && !alreadySent(byId.get(id)) && !alreadySent(byId.get(`drafts.${id}`)));
    if (twinStillSending) {
        return {
            kind: "blocked",
            reason: `${platformLabel(twinStillSending)}: il documento pubblicato in Studio risulta ancora in consegna. `
                + "Pubblica in Studio la sua bozza, poi approva: così riceve la versione corretta.",
        };
    }
    const left = ids.filter((id) => alreadySent(byId.get(`drafts.${id}`)) || alreadySent(byId.get(id)));
    if (left.length === 0) return { kind: "all" };
    const staged = ids.map((id) => POST_ID.exec(id)?.[2]);
    // Staging drops YouTube from anything but a reel: on such a row it is not
    // a platform waiting for its post, and restaging would stage nothing new.
    const reel = ids.some((id) => POST_ID.exec(id)?.[3] === "reel");
    const added = !staged.includes(undefined)
        && platforms.some((p) => {
            const key = p.toLowerCase().trim();
            return key in PLATFORM_LABEL && (key !== "youtube" || reel) && !staged.includes(key);
        });
    if (left.length === ids.length && !added) return { kind: "none" };
    const draftOnly = left.find((id) => !alreadySent(byId.get(id)));
    if (draftOnly) {
        return {
            kind: "blocked",
            reason: `${platformLabel(draftOnly)} è già stato consegnato ma non risulta pubblicato in Studio. `
                + "Pubblica quel documento in Studio, poi approva: così le altre piattaforme ricevono la versione corretta.",
        };
    }
    return { kind: "unsent" };
}
