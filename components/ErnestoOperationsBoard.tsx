"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Sheet } from "./Ui";


interface ActivityRow {
  id: string;
  run: string;
  job: string | null;
  status: string | null;
  startedAt: string | null;
  durationMs: number | null;
  rowsWritten: number | null;
  errors: number | null;
  summary: string;
  errorMessage: string;
  triggeredBy: string | null;
}

interface MediaAsset {
  id: string;
  title: string;
  status: string | null;
  assetType: string | null;
  format: string | null;
  roll: string | null;
  sourceSkill: string | null;
  shootingDate: string | null;
  fileLocation: string | null;
  calendarIds: string[];
}

interface DeskItem {
  id: string;
  item: string;
  type: string | null;
  status: string | null;
  priority: string | null;
  due: string | null;
  createdAt?: string;
  url?: string;
}






const DESK_TYPE_LABEL: Record<string, string> = {
  question: "Domanda",
  "budget-request": "Richiesta di budget",
  recommendation: "Proposta",
  "plan-proposal": "Piano",
  "clip-script": "Script clip",
  "long-video-proposal": "Video lungo",
  "publish-approval": "Da pubblicare",
};

interface OperationsData {
  activity: ActivityRow[];
  media: MediaAsset[];
  desk: DeskItem[];
  errors: string[];
  generatedAt: string;
}

const AGENTS = [
  "Ernesto - orchestration",
  "Samantha - social",
  "Edmondo - website",
  "Greta - video",
  "Natascia - analytics",
  "Berenice - research",
  "Emily - newsletter",
  "Ettore - maintenance",
];

// The option values go to the API untouched; only the words shown are Italian.
const AGENT_LABEL: Record<string, string> = {
  "Ernesto - orchestration": "Ernesto, regia",
  "Samantha - social": "Samantha, social",
  "Edmondo - website": "Edmondo, sito",
  "Greta - video": "Greta, video",
  "Natascia - analytics": "Natascia, numeri",
  "Berenice - research": "Berenice, ricerca",
  "Emily - newsletter": "Emily, newsletter",
  "Ettore - maintenance": "Ettore, manutenzione",
};

const DIRECTIVE_TYPES = [
  ["recommendation", "Proposta"],
  ["question", "Domanda"],
  ["clip-script", "Script clip"],
  ["long-video-proposal", "Video lungo"],
  ["publish-approval", "Approvazione per pubblicare"],
  ["budget-request", "Richiesta di budget"],
  ["plan-proposal", "Piano"],
] as const;

const PRIORITY_LABEL: Record<"Low" | "Normal" | "Urgent", string> = { Low: "Bassa", Normal: "Normale", Urgent: "Urgente" };




function previewKind(asset: MediaAsset): "image" | "video" | null {
  const value =
    `${asset.assetType ?? ""} ${asset.format ?? ""} ${asset.fileLocation ?? ""}`.toLowerCase();
  if (/video|reel|mov|mp4|webm|m4v/.test(value)) return "video";
  if (/image|photo|png|jpe?g|webp|gif|avif/.test(value)) return "image";
  return null;
}

/**
 * `others` is what the page offers beside the directive (starting a run); it
 * sits, with the asset wall, under "Altri modi di avviare". The page may keep
 * that disclosure open while a new run is being written.
 */
export default function ErnestoOperationsBoard({ others, othersOpen, onOthersToggle }: {
  others?: ReactNode;
  othersOpen?: boolean;
  onOthersToggle?: (open: boolean) => void;
}) {
  const [data, setData] = useState<OperationsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<MediaAsset | null>(null);
  const [assetFilter, setAssetFilter] = useState("");
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [agent, setAgent] = useState(AGENTS[0]);
  const [type, setType] = useState<(typeof DIRECTIVE_TYPES)[number][0]>("recommendation");
  const [priority, setPriority] = useState<"Urgent" | "Normal" | "Low">("Normal");
  const [title, setTitle] = useState("");
  const [instruction, setInstruction] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** Quick directive anchored to one asset — opened from the card itself. */
  const [quickAsset, setQuickAsset] = useState<MediaAsset | null>(null);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickText, setQuickText] = useState("");
  const [quickAgent, setQuickAgent] = useState(AGENTS[0]);
  const [quickSending, setQuickSending] = useState(false);
  const [quickNotice, setQuickNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/ernesto/operations", { cache: "no-store" });
      if (!response.ok) throw new Error("Non riesco a leggere lo stato operativo.");
      setData((await response.json()) as OperationsData);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Non riesco a leggere lo stato operativo.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleAssets = useMemo(() => {
    const query = assetFilter.trim().toLowerCase();
    if (!query) return data?.media ?? [];
    return (data?.media ?? []).filter((asset) =>
      `${asset.title} ${asset.assetType ?? ""} ${asset.roll ?? ""} ${asset.sourceSkill ?? ""}`
        .toLowerCase()
        .includes(query)
    );
  }, [assetFilter, data]);

  function toggleAsset(assetId: string) {
    setSelectedAssetIds((ids) =>
      ids.includes(assetId) ? ids.filter((id) => id !== assetId) : [...ids, assetId]
    );
  }

  async function sendQuickDirective(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!quickAsset) return;
    setQuickSending(true);
    setQuickNotice(null);
    try {
      const response = await fetch("/api/ernesto/directives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: quickTitle,
          instruction: quickText,
          agent: quickAgent,
          type: "recommendation",
          priority: "Normal",
          mediaAssetIds: [quickAsset.id],
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Non riesco a registrare la direttiva.");
      setQuickNotice("Registrata sul Desk, in attesa. La decidi a Il Cancello.");
      setQuickTitle("");
      setQuickText("");
      await load();
    } catch (err) {
      setQuickNotice(err instanceof Error ? err.message : "Non riesco a registrare la direttiva.");
    } finally {
      setQuickSending(false);
    }
  }

  async function sendDirective(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSending(true);
    setNotice(null);
    try {
      const response = await fetch("/api/ernesto/directives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          instruction,
          agent,
          type,
          priority,
          mediaAssetIds: selectedAssetIds,
        }),
      });
      const result = (await response.json()) as { error?: string; rowId?: string };
      if (!response.ok) throw new Error(result.error ?? "Non riesco a registrare la direttiva.");
      setNotice(
        "Direttiva registrata sul Desk, in attesa. Ora tocca a te: la decidi a Il Cancello."
      );
      setTitle("");
      setInstruction("");
      setSelectedAssetIds([]);
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Non riesco a registrare la direttiva.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="mb-6">
      {error && (
        <div className="notice mb-4" role="alert">{error}</div>
      )}
      {data?.errors.length ? (
        <div className="notice mb-4">
          Una fonte non risponde: {data.errors.join(" | ")}
        </div>
      ) : null}

      {/* The one main way in: give the agents a direction. */}
      <form onSubmit={sendDirective} className="field-rose p-5 max-sm:p-4" aria-labelledby="directive-title">
        <h2 id="directive-title" className="document-title text-[1.75rem]">Dai una direzione</h2>
        <p className="mt-2 max-w-[42rem]">
          Sul Desk resta in attesa finché non la decidi tu a{" "}
          <Link href="/review" className="underline">Il Cancello</Link>.
        </p>
        <div className="mt-5 grid max-w-3xl grid-cols-3 gap-3 max-sm:grid-cols-1">
          <div>
            <label htmlFor="directive-agent" className="label">Agente</label>
            <select
              id="directive-agent"
              value={agent}
              onChange={(event) => setAgent(event.target.value)}
              className="field mt-1.5"
            >
              {AGENTS.map((entry) => (
                <option key={entry} value={entry}>{AGENT_LABEL[entry] ?? entry}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="directive-type" className="label">Tipo</label>
            <select
              id="directive-type"
              value={type}
              onChange={(event) => setType(event.target.value as typeof type)}
              className="field mt-1.5"
            >
              {DIRECTIVE_TYPES.map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="directive-priority" className="label">Priorità</label>
            <select
              id="directive-priority"
              value={priority}
              onChange={(event) => setPriority(event.target.value as typeof priority)}
              className="field mt-1.5"
            >
              {(["Low", "Normal", "Urgent"] as const).map((value) => (
                <option key={value} value={value}>{PRIORITY_LABEL[value]}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-4 max-w-3xl">
          <label htmlFor="directive-title-input" className="label">Titolo</label>
          <input
            id="directive-title-input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            maxLength={190}
            placeholder="Es. Ricontrolla il montaggio di vasectomy reversal"
            className="field mt-1.5"
          />
        </div>
        <div className="mt-4 max-w-3xl">
          <label htmlFor="directive-text" className="label">Cosa vuoi, con precisione</label>
          <textarea
            id="directive-text"
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            required
            rows={5}
            placeholder="Obiettivo, vincoli, risultato che vuoi vedere e cosa non deve fare."
            className="field mt-1.5 resize-y"
          />
        </div>
        <div className="mt-4 flex max-w-3xl flex-wrap items-center justify-between gap-3">
          <span>
            {selectedAssetIds.length
              ? `${selectedAssetIds.length} asset collegati`
              : "Per collegare degli asset apri «Altri modi di avviare»."}
          </span>
          <button
            type="submit"
            disabled={sending || !title.trim() || !instruction.trim()}
            className="act-primary"
          >
            {sending ? "Registro…" : "Invia al Desk"}
          </button>
        </div>
        {notice && (
          <p className="notice notice-ok mt-4 max-w-3xl" role="status">
            {notice}
          </p>
        )}
      </form>

      {/* The directives already in the house are decided at Il Cancello and
          counted once, in the house state — this room does not re-render the
          queue. */}
      <p className="mt-4 text-soft">
        Le direttive già depositate si decidono e si seguono a{" "}
        <Link href="/review" className="underline">
          Il Cancello
        </Link>
        ; quel che è successo stanotte si legge in <Link href="/#stanotte" className="underline">Oggi</Link>.
      </p>

      <details
        className="mt-6 border-t border-line"
        open={othersOpen}
        onToggle={onOthersToggle ? (event) => onOthersToggle(event.currentTarget.open) : undefined}
      >
        <summary className="flex min-h-12 cursor-pointer items-center text-[1.125rem] font-semibold">Altri modi di avviare</summary>
        <div className="space-y-8 pb-2 pt-3">
          {others}

          <section aria-labelledby="asset-wall-title">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 id="asset-wall-title" className="text-[1.25rem] font-bold">Parete degli asset</h3>
                <p className="mt-1 text-soft">
                  Apri, guarda e collega gli asset direttamente alla direttiva.
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor="asset-filter" className="label">Filtra gli asset</label>
                  <input
                    id="asset-filter"
                    value={assetFilter}
                    onChange={(event) => setAssetFilter(event.target.value)}
                    placeholder="Titolo, tipo, roll"
                    className="field mt-1.5"
                  />
                </div>
                <button type="button" onClick={() => void load()} className="act-quiet" disabled={loading}>
                  Rileggi
                </button>
              </div>
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
              {visibleAssets.map((asset) => {
                const kind = previewKind(asset);
                const linked = selectedAssetIds.includes(asset.id);
                return (
                  <article
                    key={asset.id}
                    className={`min-w-0 ${linked ? "field-mint" : "field-stone"}`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedAsset(asset)}
                      className="block w-full text-left"
                    >
                      <div className="aspect-[4/3] overflow-hidden bg-neutral">
                        {asset.fileLocation && kind === "image" && (
                          <img
                            src={asset.fileLocation}
                            alt={asset.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        )}
                        {asset.fileLocation && kind === "video" && (
                          <video
                            src={asset.fileLocation}
                            muted
                            preload="metadata"
                            className="h-full w-full object-cover"
                          />
                        )}
                        {(!asset.fileLocation || !kind) && (
                          <div className="flex h-full items-center justify-center px-3 text-center text-soft">
                            Anteprima non disponibile
                          </div>
                        )}
                      </div>
                      <div className="p-3">
                        <div className="line-clamp-2 font-semibold">
                          {asset.title || "Asset senza titolo"}
                        </div>
                        <div className="mt-1 text-soft">
                          {[asset.assetType, asset.format, asset.status].filter(Boolean).join(" | ") ||
                            "Asset"}
                        </div>
                      </div>
                    </button>
                    {/* The card's own menu — every act happens here, at this level. */}
                    <div className="flex items-center gap-2 border-t border-line px-3">
                      <label className="flex min-h-11 cursor-pointer items-center gap-2">
                        <input type="checkbox" checked={linked} onChange={() => toggleAsset(asset.id)} /> Collega
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickAsset(asset);
                          setQuickNotice(null);
                        }}
                        className="act-text ml-auto"
                      >
                        Direttiva
                      </button>
                    </div>
                  </article>
                );
              })}
              {!loading && visibleAssets.length === 0 && (
                <p className="col-span-full py-8 text-center text-soft">
                  Nessun asset corrisponde al filtro.
                </p>
              )}
            </div>
          </section>
        </div>
      </details>

      {/* Quick directive: opened from an asset card, filed without leaving it. */}
      {quickAsset && (
        <Sheet title="Direttiva su questo asset" lead={<p className="line-clamp-2">{quickAsset.title || "Asset"}</p>} onClose={() => setQuickAsset(null)}>
          <form onSubmit={sendQuickDirective} className="space-y-4">
            <div>
              <label htmlFor="quick-agent" className="label">Agente</label>
              <select
                id="quick-agent"
                value={quickAgent}
                onChange={(event) => setQuickAgent(event.target.value)}
                className="field mt-1.5"
              >
                {AGENTS.map((entry) => (
                  <option key={entry} value={entry}>{AGENT_LABEL[entry] ?? entry}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="quick-title" className="label">Titolo</label>
              <input
                id="quick-title"
                value={quickTitle}
                onChange={(event) => setQuickTitle(event.target.value)}
                required
                maxLength={190}
                className="field mt-1.5"
              />
            </div>
            <div>
              <label htmlFor="quick-text" className="label">Cosa va fatto</label>
              <textarea
                id="quick-text"
                value={quickText}
                onChange={(event) => setQuickText(event.target.value)}
                required
                rows={4}
                className="field mt-1.5 resize-y"
              />
            </div>
            <p className="text-soft">Asset collegato in automatico.</p>
            <div className="grid gap-2">
              <button
                type="submit"
                disabled={quickSending || !quickTitle.trim() || !quickText.trim()}
                className="act-primary"
              >
                {quickSending ? "Registro…" : "Invia al Desk"}
              </button>
              <button type="button" className="act-text" onClick={() => setQuickAsset(null)}>
                Chiudi
              </button>
            </div>
            {quickNotice && (
              <p className="notice notice-ok" role="status">{quickNotice}</p>
            )}
          </form>
        </Sheet>
      )}

      {selectedAsset && (
        <Sheet
          title={selectedAsset.title || "Asset"}
          lead={<p className="text-soft">{[selectedAsset.assetType, selectedAsset.format, selectedAsset.roll, selectedAsset.sourceSkill].filter(Boolean).join(" | ")}</p>}
          onClose={() => setSelectedAsset(null)}
        >
          {selectedAsset.fileLocation && previewKind(selectedAsset) === "image" && (
            <img
              src={selectedAsset.fileLocation}
              alt={selectedAsset.title}
              className="mx-auto max-h-[60vh] w-auto max-w-full object-contain"
            />
          )}
          {selectedAsset.fileLocation && previewKind(selectedAsset) === "video" && (
            <video
              src={selectedAsset.fileLocation}
              controls
              autoPlay
              className="mx-auto max-h-[60vh] max-w-full"
            />
          )}
          <div className="mt-4 grid gap-2">
            {selectedAsset.fileLocation ? (
              <a
                href={selectedAsset.fileLocation}
                target="_blank"
                rel="noreferrer"
                className="act-outline"
              >
                Apri l’asset originale
              </a>
            ) : (
              <p className="text-soft">
                Questo asset non ha una posizione file da mostrare.
              </p>
            )}
            <button type="button" className="act-text" onClick={() => setSelectedAsset(null)}>
              Chiudi
            </button>
          </div>
        </Sheet>
      )}
    </section>
  );
}
