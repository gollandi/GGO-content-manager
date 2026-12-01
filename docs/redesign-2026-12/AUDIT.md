# Cockpit redesign: audit, 1 December 2026

JJ chose A (Olivetti) on 1 December 2026, with B's neutral ground behind a post
and C's free days in Proponi. One change from the plan below: Commenti carries no
count in JJ's menu, because the house state does not hold one and the menu never
recomputes a queue.

The screenshots (`before/`) and mock-ups are kept outside the repository.
Local dev server, synthetic data, no production access, no `.env` read. Both
roles, 1440×900 and 390×844. Screenshots: `before/`. Everything below is
OBSERVED in a screenshot or at the file named, unless labelled.

Not covered: `settings` crashed on an incomplete fixture (not a product
finding); `login`, `invito`, `benvenuto` unsigned and signing flow not captured;
`annual-review`, `content-requests`, `feedback-queue`, `patient-journeys`,
`schema-validation`, `content-explorer`, `evidence-repository`, `youtube` (the
rest of the old archive) not captured, judged from code as the same legacy
family as the three captured. Data-heavy JJ rooms were seen almost empty.

## What matters most

1. **Publishing is one tap, with four other closing acts beside it.** On a phone
   five buttons of similar size fill the lower third
   (`before/jj-mobile-review-open.png`); "Sigilla → pubblica" has no
   confirmation (`app/review/page.tsx:790`) and "Elimina" is the widest.
2. **JJ cannot reach Comments.** `/comments` lets him approve and post replies,
   yet no JJ menu links to it (`components/Sidebar.tsx:28`). Same for `/posts`,
   `/briefs`, `/performance`, `/guida`.
3. **The publishing colour is used for something that does not publish.**
   Diletta's "Pronto per JJ" wears the same oxblood press as JJ's publish
   (`app/review/page.tsx:750`), against DESIGN.md's own Oxblood Rule.
4. **Text that cannot be read.** Alarm text in the Atrio and Le Questioni is
   1.37:1 and 1.57:1; sepia numbers 2.42:1; links 2.13:1; footnotes 2.85:1
   (WCAG AA needs 4.5:1, 3:1 for large). The weakest text is the alarm text.
   File input and board filter text are nearly invisible on paper.
5. **Phone: navigation eats the first screen.** Diletta's eight links plus sign
   out take 195 px on every page; JJ's margin takes about 240 px (153 px on Il Cancello) and hides seven rooms
   off-screen to the right.
6. **Diletta has no home.** A post sent back by JJ appears only at the bottom of
   "Proponi un post", under a 900 px form.
7. **A sent-back post is a dead end.** Once JJ sends it back she can read the
   note but has no action on it: nothing to correct, nothing to resubmit.

## Every page

| Page | Role | Steps / task | Dead ends, unclear labels, what competes | Remove or move |
|---|---|---|---|---|
| `/` Atrio | JJ | See what waits, go decide | "5" shown six times (margin, headline, button, tile, list, room); room list repeats the menu; "2d", "gg", "run" mixed; unreadable reds | Tiles, room list, footer essay |
| `/review` Il Cancello | JJ | Open row, read, set date, act: 3 to 4 taps, none confirms | "Sigilla", "Timbra e rimanda", "Già fatto", "Rifiuta", "Elimina": five closings to learn; raw `CAROUSEL`, `CLIP-SCRIPT`, `HIGH`; date shown three times; rows have no image; second scroll inside the first on a phone; empty sections listed `[0]`; dialog has no Escape or focus trap | Empty sections; rare acts behind "Altro" |
| `/review` Coda social | Diletta | Read, mark, note | Empty seal sockets she can never fill; age bars unexplained; "Aggiungi nota" and "Chiedi modifiche" both write notes; linked titles in "In lavorazione" lead to Notion, which she may not reach (UNVERIFIED) | Sockets, age bars |
| `/questioni` | JJ | Answer | Technical signals and GitHub status come before the questions; "1 domande"; NORMAL / URGENT / LOW; four closings again | Signals to Gli agenti |
| `/posts` | Diletta | Propose: 9 fields, one page | Submit is the faintest control and gives no reason when disabled; native file picker in the browser's language; no preview; status is grey text at the right; raw `[2026-11-30 18:20 · JJ · sent back]` | Split "my posts" from the form |
| `/comments` | both | Judge a draft, reply | Disabled button first; 4 equal boxes; JJ's publish sits under "Dati sanitari" with the same weight on a phone, confirmed only by a browser dialog; no Instagram or Facebook, stated last | Suggestion box closed until asked |
| `/briefs` | Diletta | Write, follow the answer | Threads titled by machine id `2026-11-30-reel-dicembre-varicocele`; "tramite Ernesto" list; no link from a brief to the post it produced | Ids |
| `/carico` | both | Upload footage | Overlaps with Proponi: two places to bring files; "Talking head (Greta)", "in attesa del worker"; file input text invisible | Merge the choice: "un post finito" or "girato da montare" |
| `/performance` | Diletta | Read the numbers | "Social content performance", "Platform", "The social snapshot could not be loaded", an English method note | Translate; method note to a detail |
| `/website` | Diletta | Look up a page | Five-column table on a phone; raw statuses | — |
| `/guida` | Diletta | Learn | 4,600 px on a phone; explains buttons that should explain themselves; Novità section arrived with gollandi/GGO-content-manager#56, after these screenshots | Shorten once labels are plain |
| `/casa-di-ernesto` | JJ | Give a direction | Four entry points on one page (run, directive, asset wall, new run); "Operations wall", "Bidirectional control", "Pending until sealed" | Two of the four |
| `/editorial` | JJ | Diagnose the site | "Publish Queue → Social", "Impact review dovute", "rows"; overlaps Il Cancello | — |
| `/pif-tick` | JJ | Read the register | Owned by JJ: visual reskin only, no workflow change proposed | — |
| `/portineria` | JJ | Read signals | "Read signal · write work", "To smistare", "weighted CTR"; overlaps Risultati | Merge reading with Risultati later |
| `/bacheca` | JJ | Write to the house | Whole page in English while the rest is Italian; invisible filter text; same content as Brief | Translate |
| `/soffitta`, `/ambrogio` | JJ | Read | Low use; same weight in the menu as the gate | Under "Altro" |
| Old archive (11) | JJ | None | English, rounded cards and older styling; "Keyword Management", "AI Compliance Assistant" | Under "Altro → Archivio"; nothing deleted |

## Tasks end to end

| Task | Today | Proposed |
|---|---|---|
| JJ decides a post on the phone | Past 313 px of header, open, read, one irreversible tap | Open the app on the first post; approve opens a sheet that says what goes out, where and when; second tap publishes |
| JJ sends back | Type in a small field, or press and find the dialog | One button, one note, sent |
| Diletta learns a post came back | Open Proponi, scroll to the list | First thing on her home |
| Diletta proposes | 9 fields, no preview, silent disabled button | Same data and checks, preview beside it, the button says what is missing |
| Either follows a post | Inside notes, in machine format | "Che cosa è successo" on every post, and one state word everywhere |
| JJ answers a comment | Type the address by hand | In the main menu, with a count |

## Information architecture (same in all three options)

- JJ: Oggi · Il Cancello · Le Questioni · Commenti · Gli agenti · Sito · Altro
  (Carico, Bacheca, Portineria, PIF Tick, Soffitta, Ambrogio, Risultati, Brief,
  Impostazioni, Archivio). House names stay (binding in PRODUCT.md).
- Diletta: Oggi · Proponi · Commenti · Brief · Risultati · Altro (Carica media,
  Sito, Guida, Esci). Her home is `/review`, so the permission table is unchanged.
- Bottom bar on phones, five places, no wrapping.
- One colour is reserved for what reaches the public, nothing else uses it.
- Rifiuta, Già fatto, Elimina sit behind "Altro"; Elimina last, apart, confirmed.
- "Correggi e riproponi" opens Proponi filled with the old text; it files a new
  proposal through the existing route. The files must be chosen again. No API
  change.

## Psychology lens

Lens: MyBrain `work/tools/graphic-psychology.md`. Mode: Operate. Persuasion: no.

| Dimension | Today | Evidence |
|---|---|---|
| D1 Focus | 1 | Two red blocks on the phone Atrio (margin and button) compete for the same act |
| D2 Load | 1 | Five closing acts; eight or more chunks on the Atrio |
| D4 Colour | 1 | Contrast above; red means publish, late, failed and "ready" |
| D5 Reading | 2 | 57 uses of 10 to 11 px text in app and components; tracked capitals for whole sentences |
| D7 Trust | 3 | Post shown as it will go out; provenance kept |
| D8 Ethics | 2 | Publishing unconfirmed |
| D9 Motion | 4 | One short seal press, reduced motion honoured (DESIGN.md; not re-tested) |

D3 and D6 not applicable to these operator screens.

## Direction roll

Seed deal of seven candidates (provino a contatto, menabò, cassette della posta,
segnaletica FS, prova di teatro, Olivetti, agenda): the assigned one was Olivetti
(A). Tavolo luminoso (B) was the top-ranked candidate; menabò (C) was added as the
option with a different structure. Catalogue challengers were declined as tool
costumes or dark-console looks, which Diletta's note and the current look rule out.
