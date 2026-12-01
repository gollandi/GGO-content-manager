"use client";

import { useState } from "react";
import Link from "next/link";

/**
 * Per-article actions on the Editorial site table. Every article carries its
 * own controls, at its own row: request an update (a small in-place form
 * that files a Desk work order for Edmondo), and — when a prepared patch
 * already exists for the page — the road to the gate where it is decided.
 */
export default function ArticleActions({
    title,
    pathname,
    patchReady,
}: {
    title: string;
    pathname: string | null;
    patchReady: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [text, setText] = useState("");
    const [sending, setSending] = useState(false);
    const [done, setDone] = useState<string | null>(null);

    async function send(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setSending(true);
        try {
            const response = await fetch("/api/ernesto/directives", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    title: `Update richiesto: ${title}`.slice(0, 190),
                    instruction:
                        `Articolo: ${title}${pathname ? ` (https://ggomed.co.uk${pathname})` : ""}.\n`
                        + `Richiesta di JJ dall'Editorial: ${text.trim()}\n`
                        + "Preparare la correzione come patch (bozza Sanity, mai publish — gate di JJ).",
                    agent: "Edmondo - website",
                    type: "recommendation",
                    priority: "Normal",
                }),
            });
            const result = (await response.json()) as { error?: string };
            if (!response.ok) throw new Error(result.error ?? "Richiesta non registrata");
            setDone("Ordine sul Desk. Edmondo lo prende al prossimo giro.");
            setText("");
            setOpen(false);
        } catch (err) {
            setDone(err instanceof Error ? err.message : String(err));
        } finally {
            setSending(false);
        }
    }

    return (
        <div className="min-w-[9rem]">
            <div className="flex flex-wrap items-center justify-end gap-x-3">
                {patchReady && (
                    <Link
                        href="/review"
                        className="act-text font-bold"
                    >
                        Patch pronta: vai a Il Cancello
                    </Link>
                )}
                <button
                    type="button"
                    onClick={() => { setOpen((v) => !v); setDone(null); }}
                    className="act-text"
                >
                    {open ? "Chiudi" : "Richiedi un aggiornamento"}
                </button>
            </div>

            {open && (
                <form onSubmit={send} className="field-stone mt-2 p-3 text-left">
                    <label htmlFor={`update-${pathname ?? title}`} className="label">Cosa va aggiornato in questa pagina</label>
                    <textarea
                        id={`update-${pathname ?? title}`}
                        value={text}
                        onChange={(event) => setText(event.target.value)}
                        required
                        rows={3}
                        autoFocus
                        className="field mt-1.5 resize-y"
                    />
                    <div className="mt-2 flex items-center justify-end gap-2">
                        <button
                            type="submit"
                            disabled={sending || !text.trim()}
                            className="act-primary"
                        >
                            {sending ? "Registro…" : "Invia a Edmondo"}
                        </button>
                    </div>
                </form>
            )}
            {done && <p className="mt-1.5 text-right text-soft">{done}</p>}
        </div>
    );
}
