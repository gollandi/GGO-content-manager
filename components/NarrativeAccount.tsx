import type { Narrative } from "../lib/briefing/policy";

/** Readable paragraphs are the primary view. Original evidence belongs in a
 * separate disclosure owned by the caller, never silently rewritten in storage. */
export function NarrativeAccount({ narrative }: { narrative: Narrative }) {
    return <div className="max-w-[70ch]">
        <div className="space-y-3 leading-7">
            {narrative.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        </div>
        {narrative.sourcePartial && <p className="mt-3 leading-relaxed text-soft">La fonte è molto lunga: questa lettura approfondisce un estratto. Il quadro essenziale considera l’intera fonte; per le singole decisioni consulta il testo originale.</p>}
        {narrative.status === "ready" && narrative.olderSource && narrative.generatedAt && <p role="status" className="mt-3 leading-relaxed text-soft">
            Lettura preparata il {new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/London", day: "numeric", month: "long" }).format(new Date(narrative.generatedAt))} alle {new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }).format(new Date(narrative.generatedAt))}. Da allora i dati sono cambiati: l’elenco delle run è aggiornato.
        </p>}
        {narrative.status !== "ready" && <p role="status" className="mt-3 leading-relaxed text-soft">
            {narrative.status === "pending" ? "Questo è il quadro essenziale. La lettura ragionata è in preparazione e apparirà qui appena pronta."
                : narrative.status === "basic" ? "Quadro essenziale ricavato dai dati disponibili. La lettura ragionata non è stata generata."
                : "Quadro essenziale ricavato dai dati disponibili. La lettura ragionata non è al momento disponibile."}
        </p>}
    </div>;
}
