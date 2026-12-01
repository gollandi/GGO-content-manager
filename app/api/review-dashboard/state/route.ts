import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "../../../../lib/auth/api-guard";
import { warmBriefings } from "../../../../lib/briefing/warm";
import { getHouseState } from "../../../../lib/house/state";
import {
    CancelloStateTimeoutError, loadCancelloState, loadCancelloStateWithin,
} from "../../../../lib/cancello/state";
import { settleSubmissions } from "../../../../lib/social/submissions-notion";
import { viewFor } from "../../../../lib/cancello/view";
import type { Role } from "../../../../lib/auth/roles";

/**
 * Il Cancello's state, assembled natively — the resident review-dashboard
 * service on :4317 is retired; the cockpit reads Notion, the patch store and
 * Sanity itself. Response shape unchanged.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Machine-to-machine read access (the media-sync job on the Mac): same
 * env-gated bearer as /api/views. Read-only — decisions stay session-only.
 */
function serviceTokenOk(req: NextRequest): boolean {
    const expected = process.env.COCKPIT_SERVICE_TOKEN;
    if (!expected) return false;
    return req.headers.get("authorization") === `Bearer ${expected}`;
}

export async function GET(req: NextRequest) {
    let role: Role | null = null;
    if (!serviceTokenOk(req)) {
        const auth = await requireAuth();
        if (!auth.authenticated) return auth.response;
        role = auth.role;
    }
    // Warming is the machine's job; a restricted session has no use for it.
    if (role && role !== "admin" && req.nextUrl.searchParams.get("warm") === "1") {
        return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
    }

    let phase: "house" | "cancello" | "briefings" | null = null;
    try {
        // Same read-only service capability; no decision, approval or publish code.
        // The systemd timer uses this process, sharing its body cache and limiter.
        if (req.nextUrl.searchParams.get("warm") === "1") {
            const started = Date.now();
            const phases: Record<string, number> = {};
            const timed = async <T>(name: NonNullable<typeof phase>, work: () => Promise<T>): Promise<T> => {
                phase = name;
                const from = Date.now();
                const value = await work();
                phases[name] = Date.now() - from;
                return value;
            };
            const house = await timed("house", () => getHouseState({ revalidate: true }));
            const cancello = await timed("cancello", () => loadCancelloState());
            const briefings = await timed("briefings", () => warmBriefings());
            // Proposed posts move along on this timer, on their own feet: the
            // warming neither waits for Notion nor fails with it.
            void settleSubmissions().catch((err) => console.error("[social/submissions]", err instanceof Error ? err.message : err));
            return NextResponse.json({ ok: true, briefings, phases, elapsedMs: Date.now() - started,
                cancelloGeneratedAt: cancello.generatedAt, houseGeneratedAt: house.generatedAt,
                warnings: cancello.warnings.length, errors: house.errors.length },
                { headers: { "Cache-Control": "private, no-store" } });
        }
        // An interactive read waits a bounded time: a cold crawl (after a
        // restart, or "Rileggi") takes minutes, and the page must say so
        // instead of hanging.
        const state = await loadCancelloStateWithin(undefined, {
            // A full re-crawl takes minutes against Notion: JJ's (and the
            // machine's) to ask for, not a collaborator's to repeat.
            refresh: req.nextUrl.searchParams.get("refresh") === "1" && (role === null || role === "admin"),
        });
        return NextResponse.json(viewFor(state, role), { headers: { "Cache-Control": "private, no-store" } });
    } catch (err) {
        if (err instanceof CancelloStateTimeoutError) {
            return NextResponse.json(
                { error: err.message, code: "CANCELLO_STATE_TIMEOUT" },
                { status: 503, headers: { "Cache-Control": "private, no-store", "Retry-After": "30" } }
            );
        }
        return NextResponse.json(
            { error: err instanceof Error ? err.message : String(err) },
            { status: 500, headers: phase ? { "X-Warm-Phase": phase } : undefined }
        );
    }
}
