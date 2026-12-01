import type { SyntheticEvent } from "react";

/** The second whose frame stands for the video: the first one is often black. */
const FRAME_AT = 1;

/**
 * Shows a frame of the video before it is played, and gives the opening back:
 * the first press on play starts from zero, unless the reader has already
 * moved to another point. Nothing is skipped in what JJ watches.
 */
export function videoFrame() {
    let resting = false;
    return {
        onLoadedMetadata(e: SyntheticEvent<HTMLVideoElement>) {
            const v = e.currentTarget;
            resting = v.paused && v.currentTime === 0 && v.duration > FRAME_AT * 2;
            if (resting) v.currentTime = FRAME_AT;
        },
        onSeeking(e: SyntheticEvent<HTMLVideoElement>) {
            if (Math.abs(e.currentTarget.currentTime - FRAME_AT) > 0.05) resting = false;
        },
        onPlay(e: SyntheticEvent<HTMLVideoElement>) {
            if (!resting) return;
            resting = false;
            e.currentTarget.currentTime = 0;
        },
    };
}
