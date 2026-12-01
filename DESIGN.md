---
name: GGO Med Content Manager
description: Olivetti. One decision at a time on flat colour fields; red means it reaches the public.
colors:
  ink: "#17130f"
  soft: "#5f574f"
  line: "#ddd6cf"
  edge: "#8d857c"
  ground: "#ffffff"
  stone: "#f4f1ec"
  neutral: "#ececec"
  sun: "#ffc21f"
  rose: "#f7b7c5"
  tangerine: "#f1843c"
  leaf: "#0b7a4b"
  mint-field: "#dcefe3"
  publish: "#cf2a10"
  publish-deep: "#a81f09"
  alarm: "#9a3d00"
  alarm-wash: "#fdeadb"
typography:
  display:
    fontFamily: "Familjen Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.5rem"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Familjen Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Familjen Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  field: "0px"
  control: "12px"
spacing:
  page-x: "2.5rem"
  page-x-phone: "1.25rem"
---

# Design System: Olivetti

## Overview

Chosen by JJ on 1 December 2026 (direction A, with the neutral ground of B behind a post and the free days of C in Proponi). It replaced Il Registro. The audit and the three directions are in `docs/redesign-2026-12/`.

White ground, flat square fields of saturated colour, one grotesque. A screen asks for one thing: the main act is the only filled button, and everything used now and then sits behind "Altro". Function first; the Italian house names are binding, the house metaphor lives in words, not in ornament.

## Colors

A field's colour says whose turn it is:

| Field | Means |
|---|---|
| **Sun** | It is your turn. |
| **Rose** | Work to check, answer or prepare. |
| **Leaf** | Something new starts here. |
| **Mint** | Settled, checked, or said by the house. |
| **Stone** | Reference: there to be read. |
| **Neutral** | Behind a post, and only there. |

Tangerine is ornament beside sun (the quarter circle) and never a meaning.

### Named Rules

- **The Red Rule.** `publish` is worn by what reaches the public (the act, and the head of its confirmation) and by nothing else: not errors, not deletion, not a badge. Only `.act-publish` and `.field-publish` may use it.
- **The Neutral Rule.** No coloured field sits behind a post's images: the field would tint the judgement of its colours.
- **The Words Rule.** Colour never carries a state alone: there is always a word, and an icon where the eye needs one. Late, failed and blocked are `alarm` (6.7:1 on white) with words.
- Every text pair is at least 4.5:1; control outlines (`edge`) at least 3:1.

## Typography

Familjen Grotesk in 400, 500, 600 and 700, self-hosted at build. No capitals, no letter-spaced labels, no small label above a heading. Nothing below 14 px; body is 16 px. Numbers are tabular in tables and counts. Headings say the state of the page ("5 cose aspettano la tua decisione"), not its name, where there is a state to say.

## Layout

- Wide screen (1024 px and up): a 104 px rail of places, then the page. Phone: a bar of five places at the bottom; the rest behind "Altro".
- Page padding 40 px, 20 px on a phone. Fields run edge to edge and are square.
- Il Cancello: the stage (the thing itself, sticky, full height), the sun strip of the queue under it, the side with facts, words and acts. On a phone it stacks: strip, stage, facts, text, acts pinned above the bar.
- Prose is held to 65 to 70 characters.

## Elevation & Depth

Flat. One shadow exists: a soft one under a post's image on the neutral stage, where the image is an object. Sheets dim the page with ink at 72%.

## Shapes

Fields are square. What you press or fill in has a 12 px corner; small thumbnails 6 to 8 px. Counts are round.

## Components

- **Acts.** `.act-publish` (reaches the public), `.act-primary` (the main act that does not), `.act-outline` (beside it), `.act-quiet` (tools of the page), `.act-text` (cancel, go back). 48 px high, 44 px for quiet and text. The older names `.act-seal`, `.act-stamp` and `.act-void` are aliases and are not used in new code.
- **Confirmation (`Sheet` in `components/Ui.tsx`).** A native modal. Publishing, sending to Buffer and the closings are chosen, then confirmed. Focus lands on the heading; the confirming button is armed 0.7 s after it opens (`useArmed`), so a double tap or a stray Enter commits nothing. A sheet belongs to the post it was opened for and goes if the queue changes under it.
- **Altro.** Rifiuta, Già fatto, then Elimina, last and apart.
- **Choices.** `.choice` wraps a radio or checkbox; chosen is ink with white text.
- **Fields.** `.field` with a visible `.label`; placeholder is an example, never the label.
- **Notice.** `.notice` (alarm) and `.notice-ok`, with the problem and the way out.
- **Stage and text.** `PostStage` and `PostText` (`components/cancello/PostPreview.tsx`): the post as it goes out. The text is never folded: JJ approves what he can read.
- **Che cosa è successo.** People's acts on a post in words, from its notes (`lib/cancello/history.ts`). The house's own markers stay readable by JJ, folded.
- **Giorni liberi.** The next fourteen days in Proponi: mint is free, stone says how many posts are there. If the calendar cannot be read no day is called free.
- **Icons.** One set in `Ui.tsx`: 24 px grid, 2 px stroke, round ends.

## Motion

One authored moment: the sheet opening (220 ms, exponential ease-out). State changes are 140 ms colour changes. `prefers-reduced-motion` collapses all of it.

## Do's and Don'ts

Do: say the next step on the button; keep the acts in the same place on every post; say when a source does not answer.

Don't: use red for anything but publishing; put a second filled button on a screen; add a label above a heading, capitals, letter-spacing, accent bars, gradients, nested boxes or a numbers wall; show the same fact twice; recompute a queue outside `lib/house/state.ts`.

## Open Items

- The eleven pages of the old archive inherit the palette and the type only; they were not redrawn.
- The older token names (plate, paper, seal, stamp, sepia, engraving) remain as aliases for rooms not redrawn.
