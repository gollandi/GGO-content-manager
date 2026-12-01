"use client";

import { useState } from "react";

/**
 * Patient/clinical need intake — the first move of the content cycle.
 * Creates a Content Needs row (Action Status: To do) that Berenice and
 * La Casa di Ernesto pick up downstream.
 */
// Values go to Notion as they are; only the words shown are Italian.
const SOURCE_OPTIONS = [
    ["Patient", "Paziente"],
    ["Clinical", "Clinica"],
    ["Search", "Ricerca"],
    ["Internal", "Interno"],
    ["Compliance", "Conformità"],
] as const;

export default function NeedIntakeForm() {
    const [need, setNeed] = useState("");
    const [source, setSource] = useState("Patient");
    const [details, setDetails] = useState("");
    const [successDefinition, setSuccessDefinition] = useState("");
    const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

    async function submit() {
        setState("saving");
        try {
            // Review suggerita a +3 mesi — si verifica quando il contenuto ha vissuto
            const review = new Date();
            review.setMonth(review.getMonth() + 3);
            const res = await fetch("/api/notion/content-needs", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    need,
                    source,
                    details,
                    successDefinition,
                    impactReviewDate: successDefinition.trim() ? review.toISOString().slice(0, 10) : undefined,
                }),
            });
            if (!res.ok) throw new Error(await res.text());
            setNeed("");
            setDetails("");
            setSuccessDefinition("");
            setState("saved");
            setTimeout(() => setState("idle"), 2500);
        } catch {
            setState("error");
        }
    }

    return (
        <div className="field-stone mb-4 p-4">
            <h3 className="mb-3 font-bold">Registra un need (paziente o clinica)</h3>
            <div className="flex gap-3 max-lg:flex-col lg:items-end">
                <div className="flex-1">
                    <label htmlFor="need-text" className="label">Il need</label>
                    <input
                        id="need-text"
                        value={need}
                        onChange={(e) => setNeed(e.target.value)}
                        placeholder='Es. "I pazienti chiedono se la BNI compromette la fertilità"'
                        className="field mt-1.5"
                    />
                </div>
                <div>
                    <label htmlFor="need-source" className="label">Da dove arriva</label>
                    <select
                        id="need-source"
                        value={source}
                        onChange={(e) => setSource(e.target.value)}
                        className="field mt-1.5"
                    >
                        {SOURCE_OPTIONS.map(([value, label]) => (
                            <option key={value} value={value}>{label}</option>
                        ))}
                    </select>
                </div>
                <button
                    onClick={() => void submit()}
                    disabled={state === "saving" || !need.trim()}
                    className="act-primary whitespace-nowrap"
                >
                    {state === "saving" ? "…" : "Registra"}
                </button>
            </div>
            <div className="mt-3">
                <label htmlFor="need-details" className="label">Dettagli e contesto (facoltativo)</label>
                <input
                    id="need-details"
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                    className="field mt-1.5"
                />
            </div>
            <div className="mt-3">
                <label htmlFor="need-success" className="label">Definizione di successo (fissa la verifica a +3 mesi)</label>
                <input
                    id="need-success"
                    value={successDefinition}
                    onChange={(e) => setSuccessDefinition(e.target.value)}
                    placeholder='Es. "i pazienti smettono di chiederlo in clinica"'
                    className="field mt-1.5"
                />
            </div>
            {state === "saved" && <div className="notice notice-ok mt-3" role="status">Registrato: entra nel ciclo.</div>}
            {state === "error" && <div className="notice mt-3" role="alert">Non registrato. Riprova o controlla i log.</div>}
        </div>
    );
}
