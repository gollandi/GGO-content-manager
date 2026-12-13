import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PostStage, PostText } from "../components/cancello/PostPreview";
import { composePost } from "../lib/cancello/post-preview";

afterEach(cleanup);

const vid = { kind: "video" as const, url: "/video?path=reel.mp4" };
const row = (topicTitle: string, over: Record<string, unknown> = {}) => ({
    contentType: "Reel", platforms: "YouTube", caption: "Three signs worth a check.", hashtags: "", media: [vid], topicTitle, ...over,
});

describe("the YouTube preview", () => {
    it("shows the title above the video with its count", () => {
        const { container } = render(<PostStage post={composePost(row("Varicocele: three signs"))} />);
        expect(screen.getByText("Titolo su YouTube")).toBeTruthy();
        expect(screen.getByText("Varicocele: three signs")).toBeTruthy();
        expect(screen.getByText("23/100")).toBeTruthy();
        // Title first, then the video.
        const title = screen.getByText("Varicocele: three signs");
        const video = container.querySelector("video")!;
        expect(title.compareDocumentPosition(video) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
    it("shows no title block on a post that does not go to YouTube", () => {
        render(<PostStage post={composePost(row("Varicocele", { platforms: "Instagram" }))} />);
        expect(screen.queryByText("Titolo su YouTube")).toBeNull();
    });
    it("words the missing and the over-long title, in Italian and in English", () => {
        render(<PostText post={composePost(row(""))} />);
        expect(screen.getByText("YouTube vuole un titolo: il Topic Title della riga è vuoto.")).toBeTruthy();
        cleanup();
        render(<PostText post={composePost(row(""))} lang="en" />);
        expect(screen.getByText("YouTube needs a title: the row's Topic Title is empty.")).toBeTruthy();
        cleanup();
        render(<PostText post={composePost(row("a".repeat(101)))} lang="en" />);
        expect(screen.getByText("The YouTube title is 101 characters; YouTube takes at most 100. Shorten the Topic Title.")).toBeTruthy();
        cleanup();
        render(<PostStage post={composePost(row("a".repeat(101)))} />);
        expect(screen.getByText("101/100")).toBeTruthy();
    });
    it("notes that YouTube will label an AI-generated video", () => {
        render(<PostText post={composePost(row("Title", { media: [{ ...vid, synthetic: true }] }))} lang="en" />);
        expect(screen.getByText(/YouTube will label this as altered or synthetic content/)).toBeTruthy();
    });
});
