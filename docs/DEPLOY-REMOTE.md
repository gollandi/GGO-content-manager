# Remote deployment — VPS runbook (live since 2026-08-08)

> The cockpit runs in production on an IONOS VPS. This document describes
> the deployment as it actually exists — provider, layout, and how to ship
> an update. (The original Hetzner/Caddy plan is superseded.)

## The server

| | |
|---|---|
| Provider | IONOS (XL instance) |
| IP | `85.215.37.39` |
| Domain | `cockpit.ggo-suite.co.uk` |
| OS | AlmaLinux 9 |
| Specs | 8 vCPU, 15 GB RAM, 479 GB disk |
| Node | v24.x (system install) |
| Access | `ssh -i ~/.ssh/ionos_ggo_xl root@85.215.37.39` |

## Application layout

- App lives in `/srv/ggo-content-manager` — **copied files, not a git
  clone**. Deploys are file syncs from the Mac, not `git pull`.
- Runs as user `jj` via systemd unit `ggo-content-manager.service`
  (enabled, `npm run start` on port 3010).
- Environment: `/etc/ggo-content-manager.env` (includes
  `COCKPIT_SERVICE_TOKEN`; server tokens are separate from the Mac's so
  they can be revoked independently).
- nginx reverse-proxies `cockpit.ggo-suite.co.uk` → `127.0.0.1:3010`
  (config: `/etc/nginx/conf.d/ggo-content-manager.conf`).
- TLS: Let's Encrypt via certbot; auto-renew via `certbot-renew.timer`.

## Shipping an update

From the Mac, in the repo root:

```bash
rsync -az --delete --exclude .git --exclude node_modules --exclude .env.local \
  ./ root@85.215.37.39:/srv/ggo-content-manager/ -e "ssh -i ~/.ssh/ionos_ggo_xl"
```

Then on the server:

```bash
ssh -i ~/.ssh/ionos_ggo_xl root@85.215.37.39 \
  'cd /srv/ggo-content-manager && npm ci && npm run build && systemctl restart ggo-content-manager && systemctl status ggo-content-manager --no-pager | head -5'
```

Verify: `curl -sI https://cockpit.ggo-suite.co.uk` should return a 307 to
`/login`, and `/api/views/<view>` should return 401 without a token.

## Ernesto integration (R9)

In `ernesto-agents-house`'s `.env` on the Mac:

```
COCKPIT_VIEWS_URL=https://cockpit.ggo-suite.co.uk
COCKPIT_SERVICE_TOKEN=<same value as on the server>
```

Check with `node operations/pif-tick-lookup.js <content-asset-id>` — it
should log "PIF TICK status (cockpit view)".

## Il Carico — media inbox on the server

`/carico` accepts footage straight from JJ's phone, so the Mac is out of the
ingest path. Uploads are chunked and resumable (5 MiB parts, retried with
backoff): a clip that dies halfway up on 4G resumes rather than restarts.

### Server setup (once)

Automated: run the **Carico setup (VPS)** workflow (Actions → Run workflow)
with `mode: inspect` to see the server as it is, then `mode: apply`. It goes
over the same SSH channel as the deploy, so no key is needed locally. The
whole procedure is `tools/vps/carico-setup.sh` — idempotent, safe to re-run,
and runnable by hand if you prefer:

```bash
scp -i ~/.ssh/ionos_ggo_xl tools/vps/carico-setup.sh root@85.215.37.39:/root/
ssh -i ~/.ssh/ionos_ggo_xl root@85.215.37.39 '/root/carico-setup.sh inspect'
ssh -i ~/.ssh/ionos_ggo_xl root@85.215.37.39 '/root/carico-setup.sh apply'
```

What `apply` does, should you want to do it yourself instead:

```bash
mkdir -p /srv/ggo-media/{inbox,staging}
chown -R jj:jj /srv/ggo-media
```

Add to `/etc/ggo-content-manager.env`:

```
COCKPIT_MEDIA_ROOT=/srv/ggo-media
```

nginx buffers request bodies by default and caps them at 1 MB, which would
reject every chunk. The script writes an additive drop-in,
`/etc/nginx/conf.d/00-carico-upload.conf`, rather than editing the existing
server block — nothing to corrupt, and undoing it is deleting one file:

```nginx
client_max_body_size 32m;      # one chunk (16 MiB ceiling) plus headroom
client_body_timeout  300s;     # a slow 4G chunk is not a dead client
proxy_request_buffering off;   # stream chunks through instead of spooling
```

`conf.d` is included inside `http{}`, so these are defaults for every vhost
on the box; a server block that sets its own `client_max_body_size` would
still win. The script runs `nginx -t` and reverts the drop-in if nginx
refuses it, so a bad config never survives to a reload.

### Layout and the handoff contract

```
/srv/ggo-media/staging/<id>/     chunks in flight (reclaimed on completion)
/srv/ggo-media/inbox/<id>.<ext>  the assembled media
/srv/ggo-media/inbox/<id>.json   the manifest
```

**The worker watches `inbox/*.json`, never the media glob.** The manifest is
written by rename only after the media file is complete, so its existence is
the guarantee that the file beside it is whole — which is what removes the
race where a watcher grabs a half-written video.

The manifest carries `storedAs`, `kind` (`dual-roll` | `talking-head` |
`b-roll` | `voce` | `altro` — routes the job to Titti or Greta), `note`,
`operator`, and byte counts. Ingest only: nothing in this path writes to
Sanity or Notion, and the three publish gates are untouched.

Retention is not automated yet — prune `inbox/` once outputs are approved.

### The worker (Family C, second half)

`tools/worker/carico-worker.mjs` consumes the inbox. It ships with the app,
so a deploy updates it; what lives outside the repo is provisioned by
`tools/vps/worker-setup.sh inspect|apply` (ffmpeg static, whisper.cpp with
the `base` model, `ready/`, and the systemd unit + timer).

```bash
scp -i ~/.ssh/ionos_ggo_xl tools/vps/worker-setup.sh root@85.215.37.39:/root/
ssh -i ~/.ssh/ionos_ggo_xl root@85.215.37.39 '/root/worker-setup.sh inspect'
ssh -i ~/.ssh/ionos_ggo_xl root@85.215.37.39 '/root/worker-setup.sh apply'
```

`ggo-carico-worker.timer` fires `ggo-carico-worker.service` every 5 minutes
as `jj`. The service is `Type=oneshot` rather than a daemon: a pass that
wedges cannot wedge its successor, and the journal reads as discrete passes.
`Nice=10` and `IOSchedulingClass=idle` keep ffmpeg from starving the cockpit
JJ is using. One pass handles at most `COCKPIT_WORKER_BATCH` (3) manifests,
so a backlog drains in timer-sized bites.

What a pass does, by `kind`:

| kind | output in `ready/<id>/` |
|---|---|
| `dual-roll` | side-by-side (width ≥ 2×height) split into `roll-a.mp4` + `roll-b.mp4`; a single-camera clip is left whole and noted as needing Titti's transcript pairing |
| `talking-head` | `poster.jpg`, `audio.wav` (16 kHz mono), `transcript.srt` + `.txt` |
| `voce` | audio + transcript |
| `b-roll`, `altro` | probe + `poster.jpg` |

Every pass writes `ready/<id>/job.json` — created exclusively (`wx`), which
is also how a job is claimed, so an overlapping timer cannot double-run one.
A job left `running` for more than 6 hours is treated as abandoned and
reclaimed. Failures are recorded in `job.json` rather than thrown away.

Watching it:

```bash
journalctl -u ggo-carico-worker.service -n 50 --no-pager
systemctl list-timers ggo-carico-worker.timer
```

Transcription is optional equipment: if whisper-cli or the model is missing,
the job still delivers its media outputs and records the gap in `notes`.

**Keep the media root outside `/srv/ggo-content-manager`.** The deploy
rsyncs with `--delete`, so footage stored inside the app directory would be
erased by the next push to main. `/srv/ggo-media` is a sibling path for
exactly that reason.

## ernesto's scheduled jobs on the server

The night runs were failing because the Mac's connection goes soft after
dark. Il Carico took the Mac out of the ingest path; this takes it out of
the batch path — for the jobs whose whole world is Notion or HTTP.

Deployed to `/srv/ggo-ernesto` by rsync from the Mac (the repo is private
and the VPS holds no GitHub credentials), dependencies via pnpm:

```bash
cd ~/Developer/GitHub/ernesto-agents-house
rsync -az --exclude .git --exclude node_modules --exclude .env \
  --exclude secrets --exclude outputs --exclude snapshots \
  -e "ssh -i ~/.ssh/ionos_ggo_xl" ./ root@85.215.37.39:/srv/ggo-ernesto/
```

**`.env` and `secrets/` are excluded on purpose.** The server's credentials
are created on the server, in `/etc/ggo-ernesto.env` (root, 0600), with new
tokens — so either set can be revoked without taking the other down.

Provision with `tools/vps/ernesto-setup.sh inspect|apply|enable`; which jobs
move is `tools/vps/ernesto-jobs.txt`, copied to `/etc/ggo-ernesto-jobs.txt`.

### Wave 1 — prepared, not activated

On 8 September 2026 all eight VPS timers were installed but disabled, and
their Mac counterparts were still loaded. The required Ernesto Notion
credentials and Cockpit service token were empty or absent on the VPS.
The list below records migration candidates, not completed cutovers. See
[the VPS execution plan](VPS-EXECUTION-PLAN.md) for the verified inventory,
read-path improvements and migration sequence.

`nightly-review-due` (02:00), `evolution-review` (05:45),
`morning-sitemap-fetch` (06:00), `morning-orphan-check` (06:30),
`video-pressure` (06:55), `ingester-health-check` (07:47),
`weekly-natascia-summary` (Mon 08:00), `weekly-schema-check` (Sun 22:47).

Times are the launchd times unchanged — the VPS clock is already
Europe/London, so an hour still means what it meant.

### Staying on the Mac, and why

Not scheduling preferences, facts about what the jobs do:

| job | why it cannot move |
|---|---|
| `ernesto-headless`, `consiglio-headless`, `ettore-maintainer` | spawn the `claude` CLI and run skills from `~/.claude`; Ernesto also drives ffmpeg over footage in `~/GGOMed/pipeline` |
| `ambrogio-cartografina` | it *is* a scan of the Mac — `launchctl`, `~/.claude/skills`, the local git clones, the PIF Tick ecosystem JSON |
| `weekly-media-gc` | deletes footage under `~/GGOMed/pipeline/output` |

`daily-throughput-ledger` is moveable but writes its ledger inside the
checkout, so running it here would split the ledger across two machines —
left on the Mac until that state lives somewhere that is not the repo.

### Enabling: the one dangerous step

**A job enabled here while launchd still runs it on the Mac writes to
Notion twice.** So `apply` installs the units *disabled*, and enabling one
is paired with unloading its Mac counterpart in the same sitting:

```bash
# 1. on the Mac — stop it there first
launchctl bootout gui/$UID/co.uk.ggomed.agents-house.nightly-review-due
launchctl disable gui/$UID/co.uk.ggomed.agents-house.nightly-review-due

# 2. on the server — start it here
ssh -i ~/.ssh/ionos_ggo_xl root@85.215.37.39 \
  'systemctl enable --now ggo-ernesto-nightly-review-due.timer'

# 3. prove it ran, the next morning
ssh -i ~/.ssh/ionos_ggo_xl root@85.215.37.39 \
  'journalctl -u ggo-ernesto-nightly-review-due -n 40 --no-pager'
```

Cross-check the 🤖 Agents Activity Log in Notion: one row per run, not two.

## Social staging — prepared, not activated

Turning an approved post into Sanity drafts can also run here, beside the Mac:
units, release script, activation and rollback live in ernesto-agents-house,
`ops/runbooks/social-staging-vps.md` (`ops/vps/`). It is a release of its own
in `/srv/ggo-staging`, not `/srv/ggo-ernesto`, with its own credentials in
`/etc/ggo-staging.env`. It reads `/srv/ggomed-media` and
`/srv/ggo-media/submissions`; `awaitingStaging` in the Cancello state makes the
Mac's media sync ship an approved row's files even after it leaves the register.

## Il Guardiano — the model spend guard

Every Anthropic call the cockpit makes goes through `lib/llm/guard.ts`. The
ledger lives under `$COCKPIT_SNAPSHOT_DIR/llm-guard/` (`ledger.ndjson`,
`state.json`, mode 0600). Defaults: `COCKPIT_LLM_DAILY_USD=8`,
`COCKPIT_LLM_BURST_CALLS=20` per origin in ten minutes (then the origin is
paused for an hour), `COCKPIT_LLM_REPEAT_LIMIT=3` identical request bodies in
24 h (two when the last answer was truncated or failed), all in
`/etc/ggo-content-manager.env`. `COCKPIT_LLM_KILL_SWITCH=1` refuses everything.

Check what was spent and what was refused:

```bash
curl -s -H "Authorization: Bearer $COCKPIT_SERVICE_TOKEN" http://127.0.0.1:3010/api/llm/guard | python3 -m json.tool | head -60
```

A block never lifts itself: JJ lifts it from the same route (`POST {"all":true}`,
`{"fp":"…"}` or `{"origin":"…"}`, admin session) once the cause is understood.

## La Bacheca — the house board

`/bacheca` is where JJ reads and writes the house board (HOUSE-0010). The
board itself lives in git, in ernesto-agents-house (`docs/board/*.jsonl`), on
the Mac. The VPS holds only a copy and an outbox, under
`$COCKPIT_SNAPSHOT_DIR/board/` (`snapshot.json`, `outbox.json`;
`COCKPIT_BOARD_DIR` overrides the path):

- JJ's posts, replies and closures are checked on the VPS by a verbatim copy
  of the house writer (`lib/board/vendor/`, pinned in `SOURCE.json`) and
  queued as `pending`.
- The Mac bridge (`operations/board-cockpit-bridge.js` in ernesto-agents-house,
  with the Mac's `COCKPIT_SERVICE_TOKEN`) calls `GET /api/board/sync`, writes
  each event through `operations/house-board.js`, then `POST`s the verdicts and
  the whole board back. A refusal stays visible on `/bacheca`.
- While the Mac sleeps, JJ's posts wait as pending and the page says how old
  the copy is. No GitHub credential is involved.

The VPS never runs git for the board. When `operations/house-board.js`
changes upstream, run `node tools/board/sync-vendor.mjs` in this repo;
`__tests__/board-vendor.test.ts` fails on the Mac until you do.

```bash
curl -s -H "Authorization: Bearer $COCKPIT_SERVICE_TOKEN" http://127.0.0.1:3010/api/board/sync | python3 -m json.tool
```

## Proposed posts — `/posts`

A collaborator's finished post is taken in, prepared and written from this
server; no new service, timer or variable is needed on it.

1. The browser uploads each file to Il Carico's inbox (kind `post`).
2. The Carico worker cleans and converts it (`ready/<id>/post.jpg|mp4`).
3. The cockpit copies the results to `$COCKPIT_MEDIA_ROOT/submissions/<id>/`
   beside `submission.json`, registers them in Media Assets, writes one Content
   Calendar row at Draft (`[submission:<id>]` in Notes). `ggo-cockpit-warm.timer` moves this
   along every three minutes; an open `/posts` page does too.
4. The Mac's board bridge takes a verified copy over
   `/api/social/submissions/sync` (service token), for Ernesto's check and for
   staging, which still run there. Only then does the cockpit queue the brief
   to Ernesto, in the collaborator's name.

The Mac's token is the bridge's own (`COCKPIT_BOARD_TOKEN`, else
`COCKPIT_SERVICE_TOKEN`) and must equal this server's. Merge this repository
before the house's side: until the route is live the bridge reports a failure
on every pass, after doing the board.

Media Assets uses `NOTION_MEDIA_ASSETS_DB` or the default in `lib/config.ts`;
the Notion integration needs insert access to it. If it lacks it, the post
stays "Non ancora nel calendario" and the service logs `[social/submissions]`.

## Collaborators — access for people other than JJ

Since 26 November 2026 the cockpit admits collaborators besides the env
operator. Today the only role offered is `social` (the Social Media
Manager): the rooms and routes listed for it in `lib/auth/permissions.ts`
(the social queue, Il Carico, `/guida` and the library among them), nothing
else. Design:
`docs/SOCIAL-COLLABORATOR-PLAN-2026-11.md`.

- **Store.** `$COCKPIT_AUTH_DIR/users.json`, else
  `$COCKPIT_SNAPSHOT_DIR/auth/users.json` — on the VPS
  `/var/lib/ggo-cockpit/auth/users.json` (directory 0700, file 0600, owner
  `jj`), outside the deploy tree, so `rsync --delete` never touches it. It
  holds bcrypt hashes and SHA-256 hashes of invitation tokens, never a
  password or a token. There is no backup: if it is lost, collaborators are
  invited again; the owner's sign-in does not depend on it.
- **Invite.** Settings → Collaborators → name and email → *Create link*. JJ
  sends the link himself. It works once, for 72 hours; the token travels in
  the `#fragment`, so it never reaches nginx's logs.
- **Reset.** *New link* on the person's row. The old password works until the
  new link is used.
- **Revoke.** *Switch off*. Every guarded API route re-reads the store, so
  the next data request is refused; page shells still render, empty, until
  the session expires. Nothing is deleted. A new link does not switch the
  person back on until they use it.
- **The owner.** `COCKPIT_USER_EMAIL` and `ADMIN_EMAIL` are always admin, can
  never be invited, are never throttled and never depend on the store — a
  corrupt `users.json` cannot lock JJ out.
- **Sign-in brake.** Eight wrong passwords for one collaborator address from
  one client (the last X-Forwarded-For hop, the one nginx adds) pause that
  pair for fifteen minutes; forty from anywhere pause the address. In-process:
  a restart clears it. An nginx `limit_req` on
  `/api/auth/callback/credentials` would add a server-side brake; it is not
  configured.

Inspect, read-only:

```bash
ssh -i ~/.ssh/ionos_ggo_xl root@85.215.37.39 \
  'ls -l /var/lib/ggo-cockpit/auth/ && grep -E "\"(email|role|disabled)\"" /var/lib/ggo-cockpit/auth/users.json'
```

## The library — internal documents for signed-in people

Since 27 November 2026 `/guida` links to the GGO Med social media guide
(interactive HTML and PDF). The files are internal and this repository is
public, so they are **not in git**: they live in `$COCKPIT_LIBRARY_DIR`, else
`$COCKPIT_SNAPSHOT_DIR/library` — on the VPS `/var/lib/ggo-cockpit/library`
(directory 0700, files 0600, owner `jj`), outside the deploy tree. The table
of what may be served is `lib/library/store.ts`; a file that is not listed
there is never served, and a listed file that is absent answers 404.

Place or replace a document (a new edition keeps the same file name). The
first command creates the folder if it is not there; each file goes up under
a temporary name and is moved into place, so no request reads half a file:

```bash
ssh -i ~/.ssh/ionos_ggo_xl root@85.215.37.39 \
  'install -d -m 700 -o jj -g jj /var/lib/ggo-cockpit/library'
for f in GGO-Med-Social-Media-Guide.html GGO-Med-Social-Media-Guide.pdf; do
  scp -i ~/.ssh/ionos_ggo_xl "$f" root@85.215.37.39:/var/lib/ggo-cockpit/library/.incoming-"$f" &&
  ssh -i ~/.ssh/ionos_ggo_xl root@85.215.37.39 \
    "cd /var/lib/ggo-cockpit/library && chown jj:jj '.incoming-$f' && chmod 600 '.incoming-$f' && mv '.incoming-$f' '$f'"
done
```

A file the service cannot read answers 503 and logs `[social/library]`; a
file that is not there answers 404.

No restart is needed: the route reads the file on each request.

## What stays on the Mac

- The local resident service (LaunchAgent on `localhost:3010`) continues
  to run in parallel.
- Greta's and Titti's full edits: the first pass over the material now runs
  on the server (split, probe, poster, transcript), but the editing
  judgement — Titti pairing two rolls by transcript similarity, Greta's
  micro-cuts — stays on the Mac with the skills.
- Ernesto's skills stay in `~/.claude` on the Mac.

## Mirror retirement (Phase 2 tail)

Once the repointed jobs run clean for a week (no Failed in the 🤖 Agents
Activity Log): `npm run retire:mirrors -- --apply --views-live`. The
weekly `notion-integration` run is switched off by disabling
`weekly-full.yml` (stage 8-keywords stays until the cache tier owns it).
