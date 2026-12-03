"use client";

/**
 * The small shared pieces of the Olivetti world: one icon set, one sheet,
 * one page head. Anything a room draws itself belongs in that room.
 */

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/* ── Icons: one stroke, one weight ──────────────────────────────────────── */

const PATHS = {
  home: <><path d="M4 11.5 12 5l8 6.5" /><path d="M6 10.5V19h12v-8.5" /><path d="M10 19v-5h4v5" /></>,
  gate: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  question: <><path d="M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.2-1.5 2.3" /><path d="M12 18.5v.01" /></>,
  comment: <path d="M4 5.5h16v10.5h-9L7 19.5V16H4z" />,
  people: <><circle cx="9" cy="9" r="3" /><path d="M3.5 19c.5-3.3 2.6-5 5.5-5s5 1.7 5.5 5" /><path d="M15.5 6.3a3 3 0 0 1 0 5.4M17 14.4c2 .6 3.2 2.1 3.5 4.6" /></>,
  calendar: <><rect x="4" y="6" width="16" height="14" rx="1" /><path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4" /></>,
  site: <><rect x="4" y="5" width="16" height="14" rx="1" /><path d="M4 9.5h16" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  pencil: <><path d="m5 19 .8-3.8L16 5l3 3L8.8 18.2z" /><path d="m13.5 7.5 3 3" /></>,
  chart: <path d="M6 19v-7M12 19V5M18 19v-4" />,
  more: <><circle cx="6" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="18" cy="12" r="1" /></>,
  back: <><path d="M9 6 4.5 10.5 9 15" /><path d="M5 10.5h9.5a4.5 4.5 0 0 1 0 9H11" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  alert: <><path d="M12 4 3.5 19h17z" /><path d="M12 10v4M12 16.5v.01" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" /></>,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 22, className = "" }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" className={`flex-none ${className}`} aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}

/* ── Sheet ──────────────────────────────────────────────────────────────── */

/**
 * A native modal dialog: Escape closes, focus stays inside and comes back.
 * Focus lands on the heading, never on a button, so an Enter that was still
 * on its way cannot commit anything.
 */
export function Sheet({ title, lead, tone = "plain", onClose, children }: {
  title: string;
  lead?: ReactNode;
  tone?: "plain" | "publish";
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement as HTMLElement | null;
    if (typeof dialog.showModal === "function") { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute("open", "");
    heading.current?.focus();
    return () => {
      if (typeof dialog.close === "function" && dialog.open) dialog.close();
      opener?.focus?.();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
    >
      <div className={`px-7 pb-5 pt-7 max-sm:px-5 ${tone === "publish" ? "field-publish" : ""}`}>
        <h2 id={titleId} ref={heading} tabIndex={-1} className="document-title text-[1.75rem] outline-none">{title}</h2>
        {lead && <div className="mt-2">{lead}</div>}
      </div>
      <div className={`px-7 pb-7 max-sm:px-5 ${tone === "publish" ? "pt-6" : ""}`}>{children}</div>
    </dialog>
  );
}

/**
 * False for the first moments of a confirmation, so a double tap on the
 * button that opened it cannot also press the one inside.
 */
export function useArmed(delay = 700): boolean {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), delay);
    return () => clearTimeout(timer);
  }, [delay]);
  return armed;
}

/* ── Page head ──────────────────────────────────────────────────────────── */

export function PageHead({ title, lead, action }: { title: ReactNode; lead?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 px-10 pb-7 pt-9 max-sm:px-5 max-sm:pb-5 max-sm:pt-6">
      <div className="min-w-0">
        <h1 className="document-title text-[2.5rem] max-sm:text-[2rem]">{title}</h1>
        {lead && <p className="mt-2.5 max-w-[42rem] text-soft">{lead}</p>}
      </div>
      {action}
    </header>
  );
}
