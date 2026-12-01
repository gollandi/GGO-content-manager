import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { NextStrip } from "../components/cancello/Document";
import { PostStage } from "../components/cancello/PostPreview";
import type { Entry } from "../lib/cancello/gate-types";
import type { PostPreview } from "../lib/cancello/post-preview";

afterEach(cleanup);

const reel = { format: "reel", images: [], video: { kind: "video", url: "/video?path=reel.mp4" }, problems: [] } as unknown as PostPreview;
function stage(duration: number) {
    const v = render(<PostStage post={reel} />).container.querySelector("video")!;
    let at = 0;
    Object.defineProperty(v, "duration", { value: duration });
    Object.defineProperty(v, "paused", { value: true });
    Object.defineProperty(v, "currentTime", { get: () => at, set: (t: number) => { at = t; fireEvent(v, new Event("seeking")); } });
    fireEvent(v, new Event("loadedmetadata"));
    return v;
}

describe("the reel on the stage", () => {
    it("rests on a frame and plays from the start", () => {
        const v = stage(64);
        expect(v.currentTime).toBe(1);
        fireEvent.play(v);
        expect(v.currentTime).toBe(0);
        v.currentTime = 1;
        fireEvent.play(v);
        expect(v.currentTime).toBe(1);
    });
    it("leaves the reader where they moved to", () => {
        const v = stage(64);
        v.currentTime = 20;
        fireEvent.play(v);
        expect(v.currentTime).toBe(20);
    });
    it("does not touch a clip too short to spare a second", () => {
        expect(stage(1.5).currentTime).toBe(0);
    });
});

describe("the reel in the strip", () => {
    const wide = (matches: boolean) => vi.stubGlobal("matchMedia", () => ({ matches, addEventListener() {}, removeEventListener() {} }));
    afterEach(() => vi.unstubAllGlobals());
    const entry = { key: "calendar:1", title: "A reel", family: "Social", calendar: { media: [{ kind: "video", url: "/video?path=reel.mp4" }] } } as unknown as Entry;
    const strip = () => render(<NextStrip entries={[entry]} openKey="" acted={{}} decided={false} onOpen={vi.fn()} onAll={vi.fn()} />).container;

    it("shows a frame, with the title under it should none be painted", () => {
        wide(true);
        const el = strip();
        expect(el.querySelector("video")?.getAttribute("src")).toBe("/api/review-dashboard/video?path=reel.mp4#t=1");
        expect(el.querySelector("li")?.textContent).toBe("A reel");
    });
    it("asks for no video where the strip is not shown", () => {
        wide(false);
        expect(strip().querySelector("video")).toBeNull();
    });
});
