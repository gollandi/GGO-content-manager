"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { PageHead } from "../../components/Ui";

/**
 * Settings — today one real thing: who else may enter the cockpit.
 *
 * The page was a placeholder of invented controls (API keys "encrypted at
 * rest", schedules, notifications) that did nothing; a control that claims
 * to work and does not is worse than none, so they are gone.
 *
 * JJ invites a collaborator by email; the cockpit shows a one-time link he
 * sends them himself. They choose their own password on it. He can switch their
 * access off and back on; nothing is ever deleted from here.
 */

interface Collaborator {
  email: string;
  name: string;
  role: string;
  status: "active" | "invited" | "disabled";
  inviteExpiresAt: string | null;
  createdAt: string;
  createdBy: string;
  houseHandle: string | null;
}

interface SignatureRow {
  record_id: string; contract_id: string; contract_version: string; contract_sha256: string;
  signatory_role: "contractor" | "company"; signatory_name_typed: string; signatory_email: string;
  countersigns: string | null; accepted_at_utc: string; ip_address: string; method: string;
}

/** JJ's view of the agreements: who signed which version, when and from where; countersign; download. */
function Agreements() {
  const [rows, setRows] = useState<SignatureRow[] | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const r = await fetch("/api/contract/records", { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setError(j.error || "Non riesco a leggere le firme.");
    setRows(j.records); setBroken(j.chainBrokenAt);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const contractors = (rows ?? []).filter((r) => r.signatory_role === "contractor");
  // Only a person's latest signature can be countersigned (the server checks it too).
  const latest = (r: SignatureRow) => contractors.filter((c) => c.signatory_email === r.signatory_email).at(-1)?.record_id === r.record_id;
  const countersigned = (r: SignatureRow) => (rows ?? []).some((c) => c.signatory_role === "company" && c.countersigns === r.signatory_email && c.contract_sha256 === r.contract_sha256);
  const sign = async (r: SignatureRow) => {
    if (!window.confirm(`Firmare la versione ${r.contract_version} per GGO Med Ltd come amministratore? È la tua firma elettronica.`)) return;
    setError("");
    const res = await fetch("/api/contract/countersign", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: r.signatory_email, contractSha256: r.contract_sha256, typedName: typed[r.record_id] ?? "", confirm: true }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) setError(j.error || "Firma non registrata.");
    await load();
  };
  return (
    <section className="mt-10 border-t border-line pt-5">
      <h2 className="mb-3 text-[1.25rem] font-bold">Accordi</h2>
      {broken && <p role="alert" className="notice mb-2">I registri delle firme richiedono attenzione: {broken}. Finché non li controlli non si può firmare niente di nuovo.</p>}
      {error && <p role="alert" className="notice mb-2">{error}</p>}
      {rows === null ? <p className="text-soft">Leggo…</p> : contractors.length === 0 ? <p className="text-soft">Nessun accordo firmato finora. Un collaboratore firma durante l&apos;invito.</p> : (
        <ul className="divide-y divide-line border-t border-line">
          {contractors.map((r) => (
            <li key={r.record_id} className="py-3">
              <div>{r.signatory_name_typed} <span className="text-soft">· {r.signatory_email}</span></div>
              <div className="mt-1 text-soft">
                {r.contract_id} v{r.contract_version} · firmato il {new Date(r.accepted_at_utc).toLocaleString("it-IT")} da {r.ip_address} · {countersigned(r) ? "controfirmato" : latest(r) ? "aspetta la tua firma" : "sostituito da una versione più recente"}
              </div>
              <div className="mt-2 flex flex-wrap items-end gap-3">
                <a className="act-text" href={`/api/contract/signed?email=${encodeURIComponent(r.signatory_email)}`}>Scarica la copia firmata</a>
                {!countersigned(r) && latest(r) && (
                  <>
                    <div>
                      <label htmlFor={`cs-${r.record_id}`} className="label">Il tuo nome e cognome</label>
                      <input id={`cs-${r.record_id}`} value={typed[r.record_id] ?? ""}
                        onChange={(e) => setTyped({ ...typed, [r.record_id]: e.target.value })} className="field mt-1.5" />
                    </div>
                    <button type="button" className="act-outline" disabled={!(typed[r.record_id] ?? "").trim()} onClick={() => sign(r)}>Firma per GGO Med Ltd</button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const STATUS_LABEL: Record<Collaborator["status"], string> = { active: "attivo", invited: "invitato", disabled: "disattivato" };

const ROLE_COPY: Record<string, string> = {
  social: "Social media: la coda social (aggiungere una nota, segnare come pronto per JJ, chiedere modifiche), il caricamento dei media, le analisi, il sito (solo lettura) e brief e strategie alla casa a proprio nome. Non approva e non pubblica mai.",
};

export default function SettingsPage() {
  const { data: session, status } = useSession();
  const isAdmin = session?.user?.role === "admin";
  const [users, setUsers] = useState<Collaborator[] | null>(null);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [link, setLink] = useState<{ email: string; url: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/collaborators", { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setError(data.error || "Non riesco a leggere i collaboratori.");
    else setUsers(data.users);
  }, []);

  useEffect(() => {
    if (status === "authenticated" && isAdmin) load();
  }, [status, isAdmin, load]);

  const invite = async (target: { email: string; name: string }, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/collaborators", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: target.email, name: target.name, role: "social" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error || "Invito non riuscito.");
      setLink({ email: data.user.email, url: data.link, expiresAt: data.expiresAt });
      setEmail("");
      setName("");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const [handles, setHandles] = useState<string[]>([]);
  useEffect(() => {
    if (!isAdmin) return;
    fetch("/api/collaborators/handle").then((r) => (r.ok ? r.json() : { handles: [] })).then((j) => setHandles(j.handles ?? [])).catch(() => setHandles([]));
  }, [isAdmin]);

  const setHandle = async (u: Collaborator, handle: string | null) => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/collaborators/handle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: u.email, handle }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || "Modifica non riuscita.");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const setAccess = async (u: Collaborator, disabled: boolean) => {
    const question = disabled
      // Once switched off they cannot sign in to fetch their signed agreement:
      // it must reach them first (contract record-keeping, JJ 27 Nov 2026).
      ? `Disattivare ora l'accesso di ${u.name}? La sua prossima richiesta viene rifiutata. Non si cancella niente.\n\nPrima: se ha firmato un accordo, scarica la sua copia firmata da «Accordi» qui sotto e mandagliela. Una volta disattivato non potrà più scaricarla dal cockpit.`
      : `Riattivare l'accesso di ${u.name}?`;
    if (!window.confirm(question)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/collaborators/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: u.email, disabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || "Modifica non riuscita.");
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (status === "loading") return <p className="px-10 py-9 text-soft max-sm:px-5">Apro…</p>;
  if (!isAdmin) {
    return (
      <div>
        <PageHead title="Impostazioni" lead="Solo il titolare del cockpit gestisce gli accessi." />
      </div>
    );
  }

  return (
    <div className="pb-12">
      <PageHead title="Collaboratori" lead="Chi altro può entrare nel cockpit e che cosa può fare." />
      <div className="max-w-3xl px-10 max-sm:px-5">
        {error && <p role="alert" className="notice mb-4">{error}</p>}

        <section className="field-rose mb-10 p-5 max-sm:p-4">
          <h2 className="text-[1.25rem] font-bold">Invita</h2>
          <p className="mb-4 mt-1">{ROLE_COPY.social}</p>
          <form
            onSubmit={(e) => { e.preventDefault(); invite({ email, name }); }}
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          >
            <div>
              <label htmlFor="invite-name" className="label">Nome</label>
              <input id="invite-name" className="field mt-1.5" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
            </div>
            <div>
              <label htmlFor="invite-email" className="label">Email</label>
              <input id="invite-email" className="field mt-1.5" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <button type="submit" disabled={busy} className="act-primary">Crea il link</button>
          </form>

          {link && (
            <div className="mt-5 border-t border-line pt-4" role="status">
              <p className="mb-2">
                Manda tu questo link a <strong>{link.email}</strong> (messaggio o email). Funziona una volta sola e
                scade il {new Date(link.expiresAt).toLocaleString("it-IT")}. Lo vedi solo adesso.
              </p>
              <div className="flex gap-2 max-sm:flex-col">
                <label htmlFor="invite-link" className="sr-only">Link di invito</label>
                <input id="invite-link" readOnly className="field" value={link.url} onFocus={(e) => e.currentTarget.select()} />
                <button type="button" className="act-outline" onClick={() => navigator.clipboard?.writeText(link.url)}>Copia</button>
              </div>
            </div>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-[1.25rem] font-bold">Persone</h2>
          {users === null ? (
            <p className="text-soft">Leggo…</p>
          ) : users.length === 0 ? (
            <p className="text-soft">Ancora nessun collaboratore. Sei l&apos;unica persona con accesso.</p>
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {users.map((u) => (
                <li key={u.email} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div>{u.name} <span className="text-soft">· {u.email}</span></div>
                    <div className="mt-1 text-soft">
                      {u.role} · {u.status === "invited"
                        ? (u.inviteExpiresAt ? `invitato, link valido fino al ${new Date(u.inviteExpiresAt).toLocaleString("it-IT")}` : "invitato, link scaduto")
                        : STATUS_LABEL[u.status] ?? u.status}
                    </div>
                    <div className="mt-2">
                      <label htmlFor={`handle-${u.email}`} className="label">Nome sulla bacheca della casa</label>
                      <select id={`handle-${u.email}`} disabled={busy} value={u.houseHandle ?? ""}
                        onChange={(e) => setHandle(u, e.target.value || null)} className="field mt-1.5">
                        <option value="">nessuno: non può dare brief alla casa</option>
                        {handles.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy} className="act-outline"
                      onClick={() => invite({ email: u.email, name: u.name },
                        u.status === "disabled"
                          ? `L'accesso di ${u.name} è disattivato. Un nuovo link lo fa rientrare quando lo usa per scegliere una nuova password. Continuare?`
                          : `Creare un nuovo link per ${u.name}? La sua password attuale continua a funzionare finché non usa il nuovo link.`)}>
                      Nuovo link
                    </button>
                    {u.status === "disabled" ? (
                      <button type="button" disabled={busy} className="act-outline" onClick={() => setAccess(u, false)}>Riattiva</button>
                    ) : (
                      <button type="button" disabled={busy} className="act-outline" onClick={() => setAccess(u, true)}>Disattiva</button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <Agreements />
      </div>
    </div>
  );
}
