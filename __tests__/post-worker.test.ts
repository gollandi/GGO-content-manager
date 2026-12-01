// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** The worker on real files. Skipped where FFmpeg is not installed. */
const find = (bin: string) => spawnSync("which", [bin], { encoding: "utf8" }).stdout.trim();
const FFMPEG = find("ffmpeg");
const FFPROBE = find("ffprobe");
const probe = (f: string) => JSON.parse(execFileSync(FFPROBE, ["-v", "error", "-of", "json", "-show_streams", "-show_format", f], { encoding: "utf8" }));

// Never a silent green in CI: the conversions are what this feature stands on.
it.runIf(process.env.CI)("has FFmpeg in CI", () => expect(FFMPEG && FFPROBE).toBeTruthy());

describe.skipIf(!FFMPEG || !FFPROBE)("the worker and a finished post", () => {
    it("prepares ten slides in one pass, cleans metadata and converts video", () => {
        const root = mkdtempSync(path.join(os.tmpdir(), "ggo-worker-"));
        mkdirSync(path.join(root, "inbox"));
        const put = (id: string, ext: string, args: string[]) => {
            execFileSync(FFMPEG, ["-loglevel", "error", "-y", ...args, path.join(root, "inbox", `${id}.${ext}`)]);
            writeFileSync(path.join(root, "inbox", `${id}.json`), JSON.stringify({ id, kind: "post", status: "ready", extension: ext, storedAs: `${id}.${ext}`, filename: `x.${ext}` }));
        };
        for (let i = 0; i < 10; i += 1) put(`s${i}`, "png", ["-f", "lavfi", "-i", "color=red@0.0:s=3000x1000,format=rgba", "-frames:v", "1"]);
        put("jp", "jpg", ["-f", "lavfi", "-i", "color=blue:s=400x500", "-frames:v", "1", "-metadata", "comment=gps-secret"]);
        put("v", "mov", ["-f", "lavfi", "-i", "testsrc=s=2160x3840:d=1", "-c:v", "mpeg4", "-metadata", "location=+51.5-0.1/"]);
        put("ok", "mp4", ["-f", "lavfi", "-i", "testsrc=s=1080x1920:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-metadata", "title=secret"]);
        execFileSync(process.execPath, ["tools/worker/carico-worker.mjs"], { env: { ...process.env, COCKPIT_MEDIA_ROOT: root, COCKPIT_FFMPEG: FFMPEG, COCKPIT_FFPROBE: FFPROBE, COCKPIT_WHISPER: "/nonexistent" } });
        const job = (id: string) => JSON.parse(readFileSync(path.join(root, "ready", id, "job.json"), "utf8"));
        for (let i = 0; i < 10; i += 1) expect(job(`s${i}`)).toMatchObject({ status: "ready", outputs: [{ role: "post-image" }] });
        const still = probe(job("s0").outputs[0].path).streams[0];
        expect([still.codec_name, still.width, still.height]).toEqual(["mjpeg", 2160, 720]);
        // Transparent became white, not black.
        const px = execFileSync(FFMPEG, ["-loglevel", "error", "-i", job("s0").outputs[0].path, "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
        expect(Math.min(...px)).toBeGreaterThan(245);
        expect(readFileSync(job("jp").outputs[0].path).includes("gps-secret")).toBe(false);
        for (const id of ["v", "ok"]) {
            const out = job(id);
            expect(out.status).toBe("ready");
            const p = probe(out.outputs[0].path);
            expect(p.streams[0]).toMatchObject({ codec_name: "h264", pix_fmt: "yuv420p" });
            expect(Math.max(p.streams[0].width, p.streams[0].height)).toBe(1920);
            expect(p.format.tags?.location).toBeUndefined();
            expect(p.format.tags?.title).toBeUndefined();
        }
    }, 60_000);

    it("refuses a playlist posing as a video, whatever its kind, and a file that is not what it says", () => {
        const root = mkdtempSync(path.join(os.tmpdir(), "ggo-worker-"));
        mkdirSync(path.join(root, "inbox"));
        const put = (id: string, ext: string, kind: string, body: string | Buffer) => {
            writeFileSync(path.join(root, "inbox", `${id}.${ext}`), body);
            writeFileSync(path.join(root, "inbox", `${id}.json`), JSON.stringify({ id, kind, status: "ready", extension: ext, storedAs: `${id}.${ext}`, filename: `x.${ext}` }));
        };
        execFileSync(FFMPEG, ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=320x240:d=1", path.join(root, "inbox", "seed.mp4")]);
        const list = `ffconcat version 1.0\n${"file 'seed.mp4'\n".repeat(200)}`;
        put("a", "mp4", "post", list);
        put("b", "mp4", "b-roll", `\n${list}`);
        put("c", "jpg", "post", "<svg/>");
        const run = () => execFileSync(process.execPath, ["tools/worker/carico-worker.mjs"], { env: { ...process.env, COCKPIT_MEDIA_ROOT: root, COCKPIT_FFMPEG: FFMPEG, COCKPIT_FFPROBE: FFPROBE, COCKPIT_WHISPER: "/nonexistent" } });
        run();
        for (const id of ["a", "b", "c"]) {
            expect(JSON.parse(readFileSync(path.join(root, "ready", id, "job.json"), "utf8"))).toMatchObject({ status: "failed", outputs: [] });
        }
    }, 60_000);

    it("keeps the words of a video, and the video when the words fail", () => {
        const root = mkdtempSync(path.join(os.tmpdir(), "ggo-worker-"));
        mkdirSync(path.join(root, "inbox"));
        const whisper = path.join(root, "whisper.sh");
        const go = (id: string, script: string) => {
            writeFileSync(whisper, script, { mode: 0o755 });
            execFileSync(FFMPEG, ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=320x240:d=1", "-f", "lavfi", "-i", "sine=d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", path.join(root, "inbox", `${id}.mp4`)]);
            writeFileSync(path.join(root, "inbox", `${id}.json`), JSON.stringify({ id, kind: "post", status: "ready", extension: "mp4", storedAs: `${id}.mp4`, filename: "x.mp4" }));
            execFileSync(process.execPath, ["tools/worker/carico-worker.mjs"], { env: { ...process.env, COCKPIT_MEDIA_ROOT: root, COCKPIT_FFMPEG: FFMPEG, COCKPIT_FFPROBE: FFPROBE, COCKPIT_WHISPER: whisper, COCKPIT_WHISPER_MODEL: whisper } });
            return JSON.parse(readFileSync(path.join(root, "ready", id, "job.json"), "utf8"));
        };
        const said = go("said", '#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = "-of" ] && echo "hello" > "$2.txt"; shift; done\n');
        expect(said.outputs.map((o: { role: string }) => o.role)).toEqual(["post-video", "transcript-txt"]);
        const lost = go("lost", "#!/bin/sh\nexit 3\n");
        expect(lost).toMatchObject({ status: "ready", outputs: [{ role: "post-video" }] });
    }, 60_000);
});
