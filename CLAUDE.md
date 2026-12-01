# CLAUDE.md — GGO Med Operator Cockpit

## Project Summary

The GGOMed Operator Cockpit ("the Shell"): one Next.js application from which JJ — the sole operator — observes and dispatches the entire GGOMed content ecosystem. Four cockpit modules (Editorial, PIF Tick, La Casa di Ernesto, Lo Studio di Ambrogio) plus Il Cancello, the single human review gate. Authoritative spec: `docs/GGOMED-COCKPIT-SPEC.md`; current state: `docs/STATE.md`; product truth: `PRODUCT.md`; visual system: `DESIGN.md`.

## Tech Stack

- **Framework:** Next.js 16.x (App Router; mix of server components and `"use client"` pages)
- **Language:** TypeScript 5.4 (strict)
- **Styling:** Tailwind CSS 4.x + a small set of CSS Modules
- **Auth:** next-auth v5 (Google + credentials; middleware-gated, `trustHost` enabled for the resident localhost service)
- **Data:** Sanity (two projects, live GROQ) + Notion (editorial workflow state) — see Data Ownership
- **Tests:** Vitest (`npm run test`)
- **Fonts:** Familjen Grotesk (see DESIGN.md — Olivetti)

## Data Ownership (truth-per-data-class)

| Data class | Truth lives in | Read via |
|---|---|---|
| Content / PIF assessment | Sanity `gxyjgvr0` (site) + `m05ykm6e` (Compass PIF slice, READ-ONLY) | live GROQ, named views in `lib/views` |
| Editorial workflow state | Notion (Calendar, Topic Pool, Desk, Needs, Ambrogio DBs…) | `lib/notion/*` |
| External metrics | neither | cache tier (Phase 2, not built) |

Named GROQ views are exposed twice: as a library (`lib/views`) and over HTTP (`/api/views/[view]`, session or `COCKPIT_SERVICE_TOKEN` bearer).

## Hard Gates (enforced in code, never weaken)

- Views are read-only; the cockpit observes and dispatches.
- Generative skills write **drafts only** to `gxyjgvr0`; `m05ykm6e` is never written.
- The three publish gates (site publish, social approval, newsletter send) are JJ-only.
- Ambrogio's Notion DBs have **no write path** in this app (asserted by `__tests__/ambrogio-no-write`).
- Red (`--publish`) in the UI is reserved for what reaches the public, and every publishing act takes a second, confirmed step.
- Every Anthropic client is built with `guardedAnthropic(origin)` from `lib/llm/guard.ts` (never `new Anthropic`). Il Guardiano keeps a persisted ledger and refuses calls past the daily budget (`COCKPIT_LLM_DAILY_USD`), a per-origin burst (`COCKPIT_LLM_BURST_CALLS` in 10 min), an identical body repeated (`COCKPIT_LLM_REPEAT_LIMIT` in 24 h) or the kill switch (`COCKPIT_LLM_KILL_SWITCH=1`). Refusals are flagged and visible at `/api/llm/guard`; blocks lift only through that route (admin POST).

## Key Directories

| Path | Purpose |
|------|---------|
| `app/` | Three operating surfaces — `review` (Il Cancello: editorial proposals only), `questioni` (Le Questioni: technical and organisational desk rows + signals), `casa-di-ernesto` (Gli agenti: everything the agents do) — plus the rooms (Atrio, Editorial, PIF Tick, Portineria, Carico, Soffitta, Ambrogio) and 11 legacy mirror pages folded into the sidebar's archive; `helm-pathways` redirects into PIF Tick's Compass filter |
| `app/api/` | notion/*, views/*, ernesto/* (runner), review-dashboard/* (gate), retro, cache |
| `lib/views/` | Named GROQ view registry (editorial-content, asset-identity, pif-ggomed, pif-compass) |
| `lib/house/` | The house state: the ONE read model for every "what awaits JJ" number (`/api/house/state`); `families.ts` declares once which Desk types are editorial (Il Cancello) and which are questions (Le Questioni). Sidebar, Atrio, HousePulse and both registers consume it, no room recomputes a queue |
| `lib/notion/` | Notion integration; `lib/notion/editorial.ts` for workflow DBs |
| `lib/media/` | Il Carico — the server media inbox (chunked resumable upload, manifest handoff to the video worker) |
| `lib/auth/` | next-auth config, roles, API guard |
| `components/` | Shell (AppShell, Sidebar) + `Registro.tsx` (design primitives: Guilloche, Socket, Tally, RoomCrest…) |
| `tools/parity/`, `tools/migration/` | Parity harness and mirror retirement (`npm run parity`, `retire:mirrors`) |

## Deployment

- **Resident service:** LaunchAgent `uk.co.ggomed.content-manager.web` runs `next start -p 3010` (KeepAlive). Canonical URL: `http://localhost:3010`. After code changes: `npm run build` then `launchctl kickstart -k gui/$UID/uk.co.ggomed.content-manager.web` — otherwise the service keeps serving the old build. Optional auto-update: LaunchAgent `uk.co.ggomed.content-manager.update` (template + install one-liner in `tools/mac/update-resident.sh`) checks `origin/main` twice a day (08:30/20:30 + at login) and does pull → build → kickstart when it moved; on-demand: `launchctl kickstart gui/$UID/uk.co.ggomed.content-manager.update`.
- Port 3000 belongs to Edelia; do not take it.
- **VPS (production):** `https://cockpit.ggo-suite.co.uk` — IONOS server `85.215.37.39` (AlmaLinux 9), app in `/srv/ggo-content-manager` (copied files, not a git clone), systemd unit `ggo-content-manager.service` on port 3010 behind nginx + Let's Encrypt. Runbook: `docs/DEPLOY-REMOTE.md`.

## La Bacheca (house board)

`/bacheca` replaced the intercom (Il Citofono, retired for HOUSE-0010). JJ
reads every board thread, open and closed, and writes as `jj` only: open,
reply, close. The board's truth is `docs/board/*.jsonl` in
ernesto-agents-house on the Mac; the Cockpit keeps a snapshot and an outbox
(`lib/board/store.ts`, under `$COCKPIT_SNAPSHOT_DIR/board`). Every write is
checked with a verbatim, hash-pinned copy of the house writer
(`lib/board/vendor/`, refreshed only by `node tools/board/sync-vendor.mjs`;
never edit it). The Mac bridge drains the outbox and pushes the board through
`/api/board/sync` (service token only). The board touches no publish gate, no
Sanity and no Notion. See `docs/DEPLOY-REMOTE.md`.

## Il Carico (media ingest)

`/carico` takes footage straight from JJ's phone onto the VPS, keeping the
Mac's connection out of the ingest path. Chunked and resumable (5 MiB parts,
backoff retries) because phone clips on 4G do not survive a single POST.
Files land in `COCKPIT_MEDIA_ROOT` (`/srv/ggo-media` on the VPS): the media
is assembled into `inbox/<id>.<ext>`, then the manifest `inbox/<id>.json` is
published by rename. **The worker watches the manifests, never the media
glob** — a manifest exists only once its file is whole. Ingest only: no
Sanity or Notion writes, no publish gate touched. nginx needs
`client_max_body_size` and `proxy_request_buffering off` (see
`docs/DEPLOY-REMOTE.md`).

The worker (`tools/worker/carico-worker.mjs`) is the other half: a systemd
timer on the VPS runs one pass every 5 minutes as `jj`, routing by `kind`
(dual-roll → split into two rolls for Titti; talking-head/voce → audio +
Whisper transcript; everything → probe + poster). Outputs land in
`ready/<id>/` with a `job.json`, surfaced read-only at `/api/media/jobs`
and on `/carico`. Provisioning: `tools/vps/worker-setup.sh inspect|apply`.
The worker never publishes — review stays JJ's, through Il Cancello.

## Design System

Olivetti (chosen by JJ on 1 December 2026; it replaced Il Registro). Everything is recorded in `DESIGN.md` + `.impeccable/design.json`; the direction contract is an HTML comment in `app/layout.tsx`. Shared pieces live in `components/Ui.tsx` (icons, `Sheet`, `PageHead`, `useArmed`); the gate's in `components/cancello/`. `components/Registro.tsx` is kept only for rooms not yet redrawn. Never reintroduce: red for anything but publishing, small labels above headings, letter-spaced capitals, text under 14 px, a coloured ground behind a post.

## Commands

```bash
npm run dev          # Dev server (Turbopack)
npm run build        # Production build (required before the resident service picks up changes)
npm run test         # Vitest
npm run parity       # Mirror-DB parity harness (gates retirement)
npm run retire:mirrors  # Retire mirror DBs (guarded: --apply --views-live + parity RECONCILED)
```

## Known Limitations

- The 11 legacy pages still read the doomed Notion mirror DBs (retirement gated on parity + views-live).
- No proprietary cache tier yet (SEMrush/GA4 metrics still ad hoc).
- Atrium reporting lines exist only for rooms with HTTP endpoints; Ambrogio and Helm report "nessun riporto".
- Family C is built end to end on the server (ingest + worker), but the worker's first pass is deliberately shallow: it splits, probes, posters and transcribes. Titti's transcript-similarity pairing of two separately recorded rolls, and Greta's actual edit, still run on the Mac. The Notion→Sanity native-state migration remains a deliberate Phase-2 leftover.

<!-- gitnexus:start -->
# GitNexus — Code Intelligence

This project is indexed by GitNexus as **GGO-content-manager** (1983 symbols, 4077 relationships, 145 execution flows). Use the GitNexus MCP tools to understand code, assess impact, and navigate safely.

> Index stale? Run `node .gitnexus/run.cjs analyze` from the project root — it auto-selects an available runner. No `.gitnexus/run.cjs` yet? `npx gitnexus analyze` (npm 11 crash → `npm i -g gitnexus`; #1939).

## Always Do

- **MUST run impact analysis before editing any symbol.** Before modifying a function, class, or method, run `impact({target: "symbolName", direction: "upstream"})` and report the blast radius (direct callers, affected processes, risk level) to the user.
- **MUST run `detect_changes()` before committing** to verify your changes only affect expected symbols and execution flows. For regression review, compare against the default branch: `detect_changes({scope: "compare", base_ref: "main"})`.
- **MUST warn the user** if impact analysis returns HIGH or CRITICAL risk before proceeding with edits.
- When exploring unfamiliar code, use `query({search_query: "concept"})` to find execution flows instead of grepping. It returns process-grouped results ranked by relevance.
- When you need full context on a specific symbol — callers, callees, which execution flows it participates in — use `context({name: "symbolName"})`.
- For security review, `explain({target: "fileOrSymbol"})` lists taint findings (source→sink flows; needs `analyze --pdg`).

## Never Do

- NEVER edit a function, class, or method without first running `impact` on it.
- NEVER ignore HIGH or CRITICAL risk warnings from impact analysis.
- NEVER rename symbols with find-and-replace — use `rename` which understands the call graph.
- NEVER commit changes without running `detect_changes()` to check affected scope.

## Resources

| Resource | Use for |
|----------|---------|
| `gitnexus://repo/GGO-content-manager/context` | Codebase overview, check index freshness |
| `gitnexus://repo/GGO-content-manager/clusters` | All functional areas |
| `gitnexus://repo/GGO-content-manager/processes` | All execution flows |
| `gitnexus://repo/GGO-content-manager/process/{name}` | Step-by-step execution trace |

## CLI

| Task | Read this skill file |
|------|---------------------|
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->

@AGENTS.md
