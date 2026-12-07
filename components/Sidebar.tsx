"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import { useEffect, useState } from "react";
import { Icon, Sheet, type IconName } from "./Ui";
import { clearLocalPostDrafts } from "../lib/social/local-drafts";

/**
 * The navigation: a rail on a wide screen, a bar of five places under the
 * thumb on a phone. Everything else sits behind "Altro", one tap away, so
 * the places used every day are never off the edge of the screen.
 */

interface Place {
  href: string;
  label: string;
  /** The phone bar's shorter word, where the name does not fit. */
  short?: string;
  icon: IconName;
  count?: "editorial" | "questions";
}

interface Counts {
  editorial: number;
  questions: number;
}

interface Group {
  label: string;
  links: { href: string; label: string }[];
}

const OWNER_PLACES: Place[] = [
  { href: "/", label: "Oggi", icon: "home" },
  { href: "/review", label: "Il Cancello", short: "Cancello", icon: "gate", count: "editorial" },
  { href: "/questioni", label: "Le Questioni", short: "Questioni", icon: "question", count: "questions" },
  { href: "/comments", label: "Commenti", icon: "comment" },
  { href: "/calendario", label: "Calendario", icon: "calendar" },
  { href: "/casa-di-ernesto", label: "Gli agenti", short: "Agenti", icon: "people" },
  { href: "/editorial", label: "Sito", icon: "site" }
];

const OWNER_MORE: Group[] = [
  {
    label: "Social",
    links: [
      { href: "/posts", label: "Post proposti" },
      { href: "/performance", label: "Risultati" },
      { href: "/carico", label: "Il Carico" },
      { href: "/guida", label: "Guida" }
    ]
  },
  {
    label: "La casa",
    links: [
      { href: "/portineria", label: "La Portineria" },
      { href: "/bacheca", label: "La Bacheca" },
      { href: "/soffitta", label: "La Soffitta" },
      { href: "/ambrogio", label: "Lo Studio di Ambrogio" }
    ]
  },
  {
    label: "Sito",
    links: [
      { href: "/website", label: "Pagine del sito" },
      { href: "/pif-tick", label: "PIF Tick" }
    ]
  },
  {
    /* Read the mirror databases; retire once the parity harness clears. */
    label: "Archivio, in pensionamento",
    links: [
      { href: "/youtube", label: "YouTube" },
      { href: "/content-explorer", label: "Content Explorer" },
      { href: "/validation-hub", label: "PIF Tick Validation" },
      { href: "/evidence-repository", label: "Evidence Repository" },
      { href: "/content-requests", label: "Content Requests" },
      { href: "/feedback-queue", label: "Feedback Queue" },
      { href: "/annual-review", label: "Annual Review" },
      { href: "/assistant", label: "AI Assistant" },
      { href: "/patient-journeys", label: "Patient Journeys" },
      { href: "/keywords", label: "Keywords" },
      { href: "/schema-validation", label: "Schema Validation" }
    ]
  }
];

/** The places of the social role and nothing else, in plain Italian. */
const SOCIAL_PLACES: Place[] = [
  { href: "/review", label: "Oggi", icon: "home" },
  { href: "/posts", label: "Proponi", icon: "plus" },
  { href: "/comments", label: "Commenti", icon: "comment" },
  { href: "/briefs", label: "Brief", icon: "pencil" },
  { href: "/performance", label: "Risultati", icon: "chart" }
];

const SOCIAL_MORE: Group[] = [
  {
    label: "Altre pagine",
    links: [
      { href: "/carico", label: "Carica media" },
      { href: "/website", label: "Pagine del sito" },
      { href: "/guida", label: "Guida" }
    ]
  }
];

const ROLE_LABELS: Record<string, string> = {
  admin: "Amministratore",
  editor: "Editor",
  social: "Social media",
  viewer: "Lettore"
};

/** Five places fit a phone bar: four and "Altro". The rest open from there. */
const BAR = 4;

/**
 * Until the agreement is signed the server refuses every data route; this
 * only takes the person to the welcome page instead of empty rooms.
 */
function useAgreementGate(pathname: string) {
  useEffect(() => {
    if (pathname.startsWith("/benvenuto")) return;
    let cancelled = false;
    fetch("/api/onboarding", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!cancelled && j && j.kind !== "accepted" && j.kind !== "owner") window.location.assign("/benvenuto"); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [pathname]);
}

const PENDING_KEY = "house-awaiting-v2";
const PENDING_TTL_MS = 5 * 60 * 1000;

function SocialGate() {
  useAgreementGate(usePathname());
  return null;
}

function PlaceLink({ place, active, count, hideOnPhone }: { place: Place; active: boolean; count?: number; hideOnPhone: boolean }) {
  return (
    <Link
      href={place.href}
      aria-current={active ? "page" : undefined}
      className={[
        "relative flex min-h-[4.25rem] w-[92px] flex-col items-center justify-center gap-1.5 rounded-xl text-center text-[15px] font-medium leading-[1.05] transition-colors",
        "max-lg:w-auto max-lg:min-w-0 max-lg:flex-1 max-lg:gap-1 max-lg:text-[14px]",
        hideOnPhone ? "max-lg:hidden" : "",
        active ? "bg-ink text-white" : "hover:bg-stone"
      ].join(" ")}
    >
      <Icon name={place.icon} />
      <span className={place.short ? "max-lg:hidden" : undefined}>{place.label}</span>
      {place.short && <span className="lg:hidden">{place.short}</span>}
      {typeof count === "number" && count > 0 && (
        <span className="tabular absolute left-[calc(50%+0.5rem)] top-0.5 min-w-[1.375rem] rounded-full bg-sun px-1.5 text-[14px] font-bold leading-[1.375rem] text-ink">
          {count}
          <span className="sr-only"> in attesa</span>
        </span>
      )}
    </Link>
  );
}

export default function Sidebar() {
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const [pending, setPending] = useState<Counts | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  // The numbers worth carrying on every page: how much of the house
  // is standing still, waiting for a decision only JJ can make.
  // It is the house state's own count — the same the Atrio and Il Cancello
  // show — cached a few minutes so reloads do not wake the Notion crawl.
  const role = session?.user?.role;
  useEffect(() => {
    // The house count is JJ's; the social margin has no use for it and its
    // role may not read the house state. Wait for the session to know.
    if (status !== "authenticated" || role === "social") return;
    let cancelled = false;
    const readSaved = (): Counts | null => {
      try {
        const raw = sessionStorage.getItem(PENDING_KEY);
        if (!raw) return null;
        const saved = JSON.parse(raw) as { count: Counts; at: number };
        return Date.now() - saved.at < PENDING_TTL_MS && saved.count && typeof saved.count.editorial === "number"
          ? saved.count
          : null;
      } catch {
        return null; /* storage unavailable — fall through to the fetch */
      }
    };
    const saved = readSaved();
    if (saved !== null) {
      Promise.resolve().then(() => {
        if (!cancelled) setPending(saved);
      });
      return () => {
        cancelled = true;
      };
    }
    fetch("/api/house/state", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { awaiting?: { total?: number; questions?: number } | null } | null) => {
        if (cancelled || !data?.awaiting || typeof data.awaiting.total !== "number") return;
        const count: Counts = { editorial: data.awaiting.total, questions: data.awaiting.questions ?? 0 };
        setPending(count);
        try {
          sessionStorage.setItem(PENDING_KEY, JSON.stringify({ count, at: Date.now() }));
        } catch { /* storage unavailable — the count still rendered */ }
      })
      .catch(() => {
        /* The margin degrades to no count; the gate is still reachable. */
      });
    return () => {
      cancelled = true;
    };
  }, [status, role]);

  // A place reached through "Altro" closes it.
  useEffect(() => {
    Promise.resolve().then(() => setMoreOpen(false));
  }, [pathname]);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  const social = role === "social";
  // Until the session is known, neither menu is drawn: the owner's, shown to
  // a collaborator even for a moment, would offer pages they cannot open.
  const known = status !== "loading";
  const places = !known ? [] : social ? SOCIAL_PLACES : OWNER_PLACES;
  const more = social ? SOCIAL_MORE : OWNER_MORE;
  const behind = places.slice(BAR);
  const inMore = more.some((g) => g.links.some((l) => isActive(l.href))) || isActive("/settings");

  return (
    <>
      {social && <SocialGate />}
      <nav
        aria-label="Principale"
        className="sticky top-0 z-40 flex h-[100dvh] flex-col items-center gap-1.5 overflow-y-auto border-r border-line bg-white py-5 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:top-auto max-lg:h-auto max-lg:flex-row max-lg:gap-1 max-lg:overflow-visible max-lg:border-r-0 max-lg:border-t max-lg:px-1.5 max-lg:pb-[calc(0.25rem+env(safe-area-inset-bottom))] max-lg:pt-1"
      >
        <Link href={social ? "/review" : "/"} className="mb-4 text-center text-[17px] font-bold leading-none max-lg:hidden">
          GGO
          <br />
          Med
        </Link>
        {places.map((place, i) => (
          <PlaceLink
            key={place.href}
            place={place}
            active={isActive(place.href)}
            count={place.count && pending ? pending[place.count] : undefined}
            hideOnPhone={i >= BAR}
          />
        ))}
        {known && (
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            className={[
              "mt-auto flex min-h-[4.25rem] w-[92px] flex-none flex-col items-center justify-center gap-1.5 rounded-xl text-[15px] font-medium leading-[1.05] transition-colors max-lg:mt-0 max-lg:w-auto max-lg:min-w-0 max-lg:flex-1 max-lg:gap-1 max-lg:text-[14px]",
              inMore ? "bg-ink text-white" : behind.some((p) => isActive(p.href)) ? "hover:bg-stone max-lg:bg-ink max-lg:text-white" : "hover:bg-stone"
            ].join(" ")}
          >
            <Icon name="more" />
            Altro
          </button>
        )}
      </nav>

      {moreOpen && (
        <Sheet title="Altro" onClose={() => setMoreOpen(false)}>
          <div className="space-y-6">
            {behind.length > 0 && (
              <ul className="grid grid-cols-2 gap-x-4 lg:hidden">
                {behind.map((p) => (
                  <li key={p.href}><MoreLink href={p.href} label={p.label} active={isActive(p.href)} /></li>
                ))}
              </ul>
            )}
            {more.map((g) => {
              const list = (
                <ul className="grid grid-cols-2 gap-x-4">
                  {g.links.map((l) => (
                    <li key={l.href}><MoreLink {...l} active={isActive(l.href)} /></li>
                  ))}
                </ul>
              );
              return g.label.startsWith("Archivio") ? (
                <details key={g.label} open={g.links.some((l) => isActive(l.href))}>
                  <summary className="flex min-h-11 cursor-pointer items-center font-semibold">{g.label}</summary>
                  {list}
                </details>
              ) : (
                <section key={g.label}>
                  <h3 className="mb-1 font-semibold">{g.label}</h3>
                  {list}
                </section>
              );
            })}
            <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
              <p className="mr-auto min-w-0 truncate text-soft">
                {session?.user?.name ?? "Senza nome"}, {ROLE_LABELS[session?.user?.role ?? ""] ?? "Lettore"}
              </p>
              {!social && <Link href="/settings" className="act-quiet">Impostazioni</Link>}
              {!social && (
                <button type="button" className="act-quiet" onClick={() => window.location.reload()}>Rileggi le fonti</button>
              )}
              <button type="button" className="act-quiet" onClick={() => {
                clearLocalPostDrafts();
                void signOut({ callbackUrl: "/login" });
              }}>Esci</button>
            </div>
          </div>
        </Sheet>
      )}
    </>
  );
}

function MoreLink({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-11 items-center rounded-lg px-2 -mx-2 hover:bg-stone ${active ? "font-bold" : ""}`}
    >
      {label}
    </Link>
  );
}
