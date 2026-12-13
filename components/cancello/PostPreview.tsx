"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "../Ui";
import { proxyUrl } from "./AssetSheet";
import { videoFrame } from "./VideoFrame";
import { YOUTUBE_TITLE_MAX, type PostPreview as Preview, type Problem } from "../../lib/cancello/post-preview";

/**
 * The post as it will go out, in two halves that sit side by side: the stage
 * (its images or video, in order, on a neutral ground so no colour of ours
 * tints theirs) and the text exactly as published — caption and hashtags
 * together, line breaks kept. No file names, no system names, no internal
 * labels: what the audience will see, and where and when.
 */

type Lang = "it" | "en";
const T = {
    slide: { it: "Immagine {n} di {t}", en: "Image {n} of {t}" },
    text: { it: "Il testo, esattamente come esce", en: "The text, exactly as it goes out" },
    noText: { it: "Il testo non c'è ancora.", en: "There is no text yet." },
    link: { it: "Link nella storia", en: "Link in the story" },
    noMedia: { it: "Nessuna immagine o video ancora.", en: "No image or video yet." },
    stops: { it: "Cosa la ferma così com'è", en: "What would stop it as it stands" },
    save: { it: "Scarica", en: "Download" },
    saveN: { it: "Scarica {n}", en: "Download {n}" },
    zoomClose: { it: "Chiudi", en: "Close" },
    prev: { it: "Immagine precedente", en: "Previous image" },
    next: { it: "Immagine successiva", en: "Next image" },
    zoomOpen: { it: "Ingrandisci", en: "Enlarge" },
    ytTitle: { it: "Titolo su YouTube", en: "Title on YouTube" },
    ytNoTitle: { it: "Nessun titolo", en: "No title" },
    ytCount: { it: "{n} caratteri su {max}", en: "{n} of {max} characters" },
    synthetic: {
        it: "YouTube lo segnalerà come contenuto alterato o sintetico: il video è generato con l'IA.",
        en: "YouTube will label this as altered or synthetic content: the video is AI-generated.",
    },
    kinds: {
        carousel: { it: "Carosello", en: "Carousel" },
        reel: { it: "Reel", en: "Reel" },
        post: { it: "Immagine", en: "Image post" },
        story: { it: "Storia", en: "Story" },
    },
} as const;

function problemText(p: Problem, lang: Lang): string {
    const en = lang === "en";
    switch (p.code) {
        case "no-text": return en ? "There is no text yet: the post cannot go out without it." : "Manca il testo: senza non può uscire.";
        case "no-kind": return en ? "The kind of post (carousel, reel, image, story) is not set." : "Non è indicato che tipo di post è (carosello, reel, immagine, storia).";
        case "no-channel": return en ? "No channel is set for this post." : "Non è indicato su quale canale esce.";
        case "kind-not-published": return en ? `A "${p.kind}" is not published from here.` : `Un "${p.kind}" non si pubblica da qui.`;
        case "channel-refuses": return en ? `${p.channel} does not take this kind of post.` : `${p.channel} non accetta questo tipo di post.`;
        case "reel-no-video": return en ? "The reel has no video yet." : "Il reel non ha ancora il video.";
        case "carousel-count": return en ? `A carousel needs 2 to 10 images; this one has ${p.count}.` : `Un carosello vuole da 2 a 10 immagini; questo ne ha ${p.count}.`;
        case "platform-no-media": return en ? `${p.channel} has no image or video of its own: every file is reserved for another platform.` : `A ${p.channel} manca l'immagine: tutti i file sono riservati a un'altra piattaforma.`;
        case "post-no-image": return en ? "This post has media but no image it can send; staging will refuse it." : "Questo post ha dei file ma nessuna immagine da inviare: lo staging lo rifiuterà.";
        case "post-too-many": return en ? `An image post takes one image; this one has ${p.count}. Make it a carousel.` : `Un post immagine ne prende una; questo ne ha ${p.count}. Va fatto carosello.`;
        case "story-one-frame": return en ? `A story takes exactly one image; this one has ${p.count}.` : `Una storia prende una sola immagine; questa ne ha ${p.count}.`;
        case "video-unused": return en ? "A video is attached but this kind of post does not carry it: it will not go out." : "C'è un video allegato ma questo tipo di post non lo porta: non uscirà.";
        case "assets-unavailable": return en ? `${p.count} attached file(s) cannot be shown here yet, so what you see may be incomplete.` : `${p.count} file allegati non si vedono qui, quindi quello che vedi può essere incompleto.`;
        case "staged-unreadable": return en
            ? "The version prepared for publishing cannot be read right now: this is the calendar's version, which may differ. Check again before it goes out."
            : "La versione preparata per la pubblicazione ora non si legge: questa è quella del calendario, che può differire. Ricontrolla prima che esca.";
        case "assets-ignored": return en ? `${p.count} attached file(s) are not an image or video the post can carry: they will not go out.` : `${p.count} file allegati non sono immagini o video che il post può portare: non usciranno.`;
        case "story-no-card": return en ? "The story has no card yet." : "La storia non ha ancora la card.";
        case "story-no-link": return en ? "The story has no link to send people to." : "La storia non ha il link a cui portare le persone.";
        case "youtube-no-title": return en
            ? "YouTube needs a title: the row's Topic Title is empty."
            : "YouTube vuole un titolo: il Topic Title della riga è vuoto.";
        case "youtube-title-too-long": return en
            ? `The YouTube title is ${p.length} characters; YouTube takes at most ${YOUTUBE_TITLE_MAX}. Shorten the Topic Title.`
            : `Il titolo per YouTube è di ${p.length} caratteri; YouTube ne accetta al massimo ${YOUTUBE_TITLE_MAX}. Accorcia il Topic Title.`;
    }
}

function fill(s: string, vars: Record<string, string | number>): string {
    return s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
}

/** "Carosello, 4 immagini": what the post is, counted. */
export function whatItIs(post: Preview, lang: Lang = "it"): string {
    const kind = post.format ? T.kinds[post.format][lang] : null;
    const n = post.images.length;
    if (post.format === "carousel" && n > 0) return `${kind}, ${n} ${n === 1 ? "immagine" : "immagini"}`;
    return kind ?? "Tipo non indicato";
}

export function PostStage({ post, lang = "it" }: { post: Preview; lang?: Lang }) {
    const [zoomed, setZoomed] = useState<string | null>(null);
    const [at, setAt] = useState(0);
    const [frame] = useState(videoFrame);
    const strip = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!zoomed) return;
        const close = (e: KeyboardEvent) => { if (e.key === "Escape") setZoomed(null); };
        window.addEventListener("keydown", close);
        return () => window.removeEventListener("keydown", close);
    }, [zoomed]);
    const many = post.images.length > 1;
    const go = (by: number) => {
        const el = strip.current?.children[Math.max(0, Math.min(post.images.length - 1, at + by))] as HTMLElement | undefined;
        el?.scrollIntoView?.({ behavior: "smooth", inline: "center", block: "nearest" });
    };
    const onScroll = () => {
        const box = strip.current;
        if (!box) return;
        const mid = box.scrollLeft + box.clientWidth / 2;
        let best = 0, gap = Infinity;
        Array.from(box.children).forEach((c, i) => {
            const el = c as HTMLElement;
            const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid);
            if (d < gap) { gap = d; best = i; }
        });
        // At either end the slide in the middle is not the one being read.
        if (box.scrollLeft <= 2) best = 0;
        else if (box.scrollLeft + box.clientWidth >= box.scrollWidth - 2) best = post.images.length - 1;
        setAt(best);
    };

    return (
        <div className="flex h-full min-h-0 w-full flex-col justify-center">
            {typeof post.title === "string" && <YouTubeTitle title={post.title} lang={lang} />}
            {post.video ? (
                <video
                    controls
                    preload="metadata"
                    playsInline
                    src={proxyUrl(post.video.url)}
                    {...frame}
                    className="mx-auto block max-h-full min-h-0 max-w-full bg-ink object-contain max-lg:max-h-[60vh]"
                />
            ) : post.images.length > 0 ? (
                <div
                    ref={strip}
                    onScroll={many ? onScroll : undefined}
                    className={`flex min-h-0 w-full flex-1 snap-x snap-mandatory items-center gap-6 overflow-x-auto px-10 py-8 max-lg:h-[40vh] max-lg:flex-none max-lg:gap-4 max-lg:px-6 max-lg:pb-2 max-lg:pt-5 ${many ? "" : "justify-center"}`}
                    role={many ? "region" : undefined}
                    aria-roledescription={many ? "carousel" : undefined}
                    aria-label={many ? "Le immagini del post, in ordine" : undefined}
                    tabIndex={many ? 0 : undefined}
                >
                    {post.images.map((m, i) => (
                        <button
                            key={`${m.url}-${i}`}
                            type="button"
                            onClick={() => setZoomed(proxyUrl(m.url))}
                            aria-label={`${T.zoomOpen[lang]}${many ? `, ${fill(T.slide[lang], { n: i + 1, t: post.images.length }).toLowerCase()}` : ""}`}
                            className="h-full max-w-full shrink-0 cursor-zoom-in snap-center"
                        >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={proxyUrl(m.url)}
                                alt={many ? fill(T.slide[lang], { n: i + 1, t: post.images.length }) : "L'immagine del post"}
                                loading={i < 2 ? "eager" : "lazy"}
                                className="block h-full w-auto max-w-full object-contain shadow-[0_14px_40px_rgb(0_0_0/0.18)]"
                            />
                        </button>
                    ))}
                </div>
            ) : (
                <p className="px-6 py-16 text-center text-soft">{T.noMedia[lang]}</p>
            )}
            {many && (
                <div className="flex flex-none items-center justify-center gap-2 pb-4 max-lg:pb-1">
                    <button type="button" className="flex size-11 items-center justify-center rounded-full hover:bg-white disabled:opacity-40" aria-label={T.prev[lang]} disabled={at === 0} onClick={() => go(-1)}>
                        <Icon name="arrow" className="rotate-180" />
                    </button>
                    <span className="tabular min-w-16 text-center font-semibold" aria-live="polite">{fill(T.slide[lang], { n: at + 1, t: post.images.length })}</span>
                    <button type="button" className="flex size-11 items-center justify-center rounded-full hover:bg-white disabled:opacity-40" aria-label={T.next[lang]} disabled={at === post.images.length - 1} onClick={() => go(1)}>
                        <Icon name="arrow" />
                    </button>
                </div>
            )}
            {zoomed && (
                <button
                    type="button"
                    autoFocus
                    aria-label={T.zoomClose[lang]}
                    className="fixed inset-0 z-[70] flex cursor-zoom-out items-center justify-center bg-[#1c1c1c] p-4"
                    onClick={() => setZoomed(null)}
                >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={zoomed} alt="" className="max-h-full max-w-full object-contain" />
                </button>
            )}
        </div>
    );
}

/** The title YouTube will show above the video, counted against its limit. */
export function YouTubeTitle({ title, lang = "it" }: { title: string; lang?: Lang }) {
    const n = Array.from(title).length;
    const over = n > YOUTUBE_TITLE_MAX;
    return (
        <div className="mx-auto w-full max-w-[40rem] flex-none px-6 pb-4 pt-6 max-lg:pt-4">
            <p className="text-soft">{T.ytTitle[lang]}</p>
            <p className={`break-words text-[1.25rem] font-bold leading-snug ${title ? "" : "text-soft"}`}>{title || T.ytNoTitle[lang]}</p>
            <p className={`tabular mt-1 ${over ? "font-semibold text-alarm" : "text-soft"}`} aria-label={fill(T.ytCount[lang], { n, max: YOUTUBE_TITLE_MAX })}>
                {n}/{YOUTUBE_TITLE_MAX}
            </p>
        </div>
    );
}

export function PostText({ post, lang = "it" }: { post: Preview; lang?: Lang }) {
    // Files this server holds. A staged post's live on Sanity's CDN and open there.
    const downloads = (post.video ? [post.video] : post.images).map((m) => proxyUrl(m.url))
        .filter((u) => u.startsWith("/api/review-dashboard/")).map((u) => `${u}&download=1`);

    return (
        <section aria-label={T.text[lang]} className="space-y-4">
            {post.problems.length > 0 && (
                <div className="notice" role="note">
                    <p className="font-bold">{T.stops[lang]}</p>
                    <ul className="mt-1 list-disc pl-5">
                        {post.problems.map((p) => <li key={JSON.stringify(p)}>{problemText(p, lang)}</li>)}
                    </ul>
                </div>
            )}
            {post.text ? (
                <div className="max-w-[65ch] whitespace-pre-wrap break-words">{post.text}</div>
            ) : (
                <p className="text-soft">{T.noText[lang]}</p>
            )}
            {post.synthetic && <p role="note">{T.synthetic[lang]}</p>}
            {post.storyLink && (
                <p className="break-words">
                    {T.link[lang]}: <a href={post.storyLink} target="_blank" rel="noreferrer" className="underline">{post.storyLink}</a>
                </p>
            )}
            {downloads.length > 0 && (
                <p className="flex flex-wrap gap-x-4">
                    {downloads.map((href, i) => (
                        <a key={href} className="inline-flex min-h-8 items-center underline" href={href} download>
                            {downloads.length > 1 ? fill(T.saveN[lang], { n: i + 1 }) : T.save[lang]}
                        </a>
                    ))}
                </p>
            )}
        </section>
    );
}
