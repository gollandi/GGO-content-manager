import { NextRequest, NextResponse } from "next/server";
import { BoardInputError, applySync, pendingEvents, waitForPending } from "../../../../lib/board/store";

/**
 * The Mac bridge's door (ernesto-agents-house, `operations/board-cockpit-bridge.js`).
 *
 * GET  → JJ's writes still waiting for the house writer.
 * GET ?wait=<seconds> → held until a write is waiting, or the time is up.
 *        Answers only how many: the Mac then comes for them as above, so a
 *        message reaches the house at once with no way into the Mac.
 * POST → { acks, events }: the house's verdicts, then the whole board.
 *
 * Service token only: no browser session reaches this route.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Under the proxy's own sixty-second limit. */
const WAIT_CAP_S = 25;

const noStore = { "Cache-Control": "private, no-store" };

function serviceTokenOk(req: NextRequest): boolean {
    const expected = process.env.COCKPIT_SERVICE_TOKEN;
    if (!expected) return false;
    return req.headers.get("authorization") === `Bearer ${expected}`;
}

const denied = () => NextResponse.json({ error: "Service token required" }, { status: 401 });

export async function GET(req: NextRequest) {
    if (!serviceTokenOk(req)) return denied();
    const wait = req.nextUrl.searchParams.get("wait");
    if (wait !== null) {
        const seconds = Number(wait);
        if (!Number.isFinite(seconds) || seconds < 0) return NextResponse.json({ error: "wait must be seconds" }, { status: 400 });
        try {
            const count = await waitForPending(Math.min(seconds, WAIT_CAP_S) * 1000, req.signal);
            return NextResponse.json({ waited: true, count }, { headers: noStore });
        } catch (err) {
            console.error("[board/sync]", err);
            return NextResponse.json({ error: "Could not read the outbox" }, { status: 500 });
        }
    }
    try {
        const events = pendingEvents();
        return NextResponse.json({ count: events.length, events }, { headers: noStore });
    } catch (err) {
        console.error("[board/sync]", err);
        return NextResponse.json({ error: "Could not read the outbox" }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    if (!serviceTokenOk(req)) return denied();
    let payload: Parameters<typeof applySync>[0];
    try {
        payload = await req.json();
    } catch {
        return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
    }
    try {
        return NextResponse.json(await applySync(payload), { headers: noStore });
    } catch (err) {
        if (err instanceof BoardInputError) {
            return NextResponse.json({ error: err.message }, { status: 422 });
        }
        console.error("[board/sync]", err);
        return NextResponse.json({ error: "Could not store the board" }, { status: 500 });
    }
}
