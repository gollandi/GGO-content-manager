"use client";

import { useState } from "react";

/**
 * JJ's impact verdict on one Content Need — the PIF "measuring impact"
 * verification: was the success definition achieved?
 */
// Values go to Notion as they are; only the words shown are Italian.
const OUTCOME_LABEL: Record<string, string> = {
    Achieved: "Raggiunto",
    "Partially achieved": "Raggiunto in parte",
    "Not achieved": "Non raggiunto",
    Pending: "In attesa",
};

export default function ImpactReviewCard(props: {
    id: string;
    need: string;
    successDefinition: string;
    reviewDate: string | null;
}) {
    const [outcome, setOutcome] = useState("Achieved");
    const [evidence, setEvidence] = useState("");
    const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

    async function submit() {
        setState("saving");
        try {
            const res = await fetch("/api/notion/impact-review", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: props.id, outcome, evidence }),
            });
            if (!res.ok) throw new Error(await res.text());
            setState("saved");
        } catch {
            setState("error");
        }
    }

    if (state === "saved") {
        return (
            <li className="notice notice-ok my-2" role="status">Verdetto registrato: {props.need}, {OUTCOME_LABEL[outcome] ?? outcome}</li>
        );
    }

    const id = `impact-${props.id}`;
    return (
        <li className="py-3">
            <div className="font-medium">{props.need}</div>
            <div className="mt-0.5 text-soft">
                Successo definito: {props.successDefinition || "(non definito)"}
                {props.reviewDate ? ` · verifica dovuta il ${props.reviewDate}` : ""}
            </div>
            <div className="mt-3 flex gap-3 max-lg:flex-col lg:items-end">
                <div>
                    <label htmlFor={`${id}-outcome`} className="label">Esito</label>
                    <select
                        id={`${id}-outcome`}
                        value={outcome}
                        onChange={(e) => setOutcome(e.target.value)}
                        className="field mt-1.5"
                    >
                        {["Achieved", "Partially achieved", "Not achieved", "Pending"].map((o) => (
                            <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>
                        ))}
                    </select>
                </div>
                <div className="flex-1">
                    <label htmlFor={`${id}-evidence`} className="label">Evidenza</label>
                    <input
                        id={`${id}-evidence`}
                        value={evidence}
                        onChange={(e) => setEvidence(e.target.value)}
                        placeholder="Riscontri ricevuti, osservazione clinica…"
                        className="field mt-1.5"
                    />
                </div>
                <button
                    onClick={() => void submit()}
                    disabled={state === "saving"}
                    className="act-primary"
                >
                    {state === "saving" ? "…" : "Registra il verdetto"}
                </button>
            </div>
            {state === "error" && <div className="notice mt-2" role="alert">Non registrato. Riprova.</div>}
        </li>
    );
}
