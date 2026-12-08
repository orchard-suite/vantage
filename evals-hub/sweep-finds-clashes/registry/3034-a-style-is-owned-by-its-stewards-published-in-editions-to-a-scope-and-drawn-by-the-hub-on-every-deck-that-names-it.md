---
record: VAN-3034
id: adr:01M8HC6SPSKSH24K30JDQFXR7T
url: https://hub.example.com/w/vantage/decisions/VAN-3034
title: A style is owned by its stewards, published in editions to a scope, and drawn by the hub on every deck that names it
status: accepted
category: 3
decided: 2026-11-28
updated: 2026-11-28
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T15:26:00.917Z
related:
  - VAN-3033
  - VAN-3017
  - VAN-3018
  - VAN-3020
  - VAN-0002
governs:
  - vantage/vantage box editor
  - vantage/vantage box render
  - vantage/vantage box scopes
---

## Context

An organization wants its slides in its own colors, fonts, and logos, and
not every team in it does. The people who should own that look are its
graphic designers. The hub's admins are technical people, and the brand
is not theirs to keep.

There were three ways to get a brand onto a deck. Apply it at export:
people would review one look and ship another. Hand the style guide to
the agent and let it write the look into each slide: every deck drifts
from the guide, costs more tokens, and must be rewritten to change brand.
Wrap each slide in a frame with a header, a footer, and a logo: that is
one part of a brand, and it leaves out colors, fonts, charts, and
diagrams.

The hub already has an owner and an edition model for standards: a scope
has a steward, the steward publishes the scope's standard in editions,
and the scopes below build on each edition at once (VAN-3018, VAN-3020).

## Decision

1. **A style is a document with a `style:` block.** It keeps what every
   document keeps: versions, history, comments, files, and the five
   verbs. It holds colors for light and dark, a TrueType face with its
   fallbacks and licence, a logo, the frame (footer words, slide number,
   a fixed line such as a confidentiality notice), and rules for authors.
   It never changes or adds a layout; the palette charts take comes with
   charts (VAN-3035).
2. **A style's stewards are the authors of the workspace that holds
   it.** An admin makes a designer an author there once, and the stewards
   own the style from then on. Only a steward publishes it. An admin
   holds author everywhere and may act in their place, and is never
   needed to. Several styles with different stewards live in different
   workspaces.
3. **A style is published in editions.** A steward changes a draft,
   previews it, and publishes it with a note. Everyone who can see the
   scope sees each edition in the style picker.
4. **A deck names its style by its document's address**
   (`style: brand/acme` on the view). A deck with none takes the `style`
   its workspace's scope carries in its profile, the nearest one up the
   scope tree. A deck may choose another style, or `none` for the plain
   house look. A deck follows the newest edition, and may pin one
   (`style: brand/acme@4`) so a deck already delivered never changes. A
   save refuses a style that does not exist or was never published. On a
   disk, a deck names a style file by its path.
5. **The hub draws the style everywhere**: the viewer, present mode,
   renders, and every export. What a person reviews is what ships.
6. **A variant needs its stewards' leave.** A scope below may hold a
   variant of a style, such as a client co-brand, only where the style's
   stewards allow it, and only for the parts they open.
7. **The agent reads only what changes its choices**: the layouts the
   style offers, how much text fits in each, and the style's content
   rules (a required closing slide, a legal line, words to avoid). That
   is one bounded read (VAN-0002). Changing the style rechecks every deck
   that follows it, and names each slide that no longer fits.
8. **Stewards edit a style in a builder** in the hub: colors with a
   contrast check, fonts with their fallbacks and their licence for web
   use and embedding, logos, the frame placed on a sample slide, every
   layout with sample text, and the scope's real decks in the draft.
   Before a publish it says which slides of which decks would overflow.
   The builder writes the same YAML an agent patches.
9. **A PowerPoint template (`.potx`) imports as a style** (VAN-5009): its
   colors, fonts, logos, and frame. A steward maps its custom layouts to
   the hub's by hand.

### What this means for the code

- `packages/model/src/schema-style.ts`: the `style:` block and its
  checks (contrast, files, variants).
- `packages/render/src/style/`: a style resolved to the theme, face,
  logo, and frame a slide is drawn with; `ttf.ts` reads a face's widths
  so the hub measures what it draws.
- `packages/hub/src/documents/styles.ts` and the table `style_editions`:
  editions, the scope default, the styles shipped with a render, and the
  recheck after a publish, through the `vantage_styles` tool.
- `packages/viewer`: the style picker and the builder (VANR-47).
- Roadmap: VANR-46 (styles) and VANR-47 (the builder).

## Consequences

### Benefits

- Content and look never mix, so a deck changes brand with one line and
  is never rewritten for it.
- Designers own the brand. Admins name them and step away.
- Every deck in a scope looks the same, because nobody writes the look.
- A delivered deck can be frozen on the edition it shipped with.

### Costs

- A brand font that is not installed where a PowerPoint file is opened
  falls back, and the look shifts. Each style needs a fallback set.
- A font's licence must allow web use and embedding, and the hub cannot
  check that for the steward.
- A new edition can make slides overflow. The impact check names them,
  and someone must cut.
- A second thing with stewards and editions beside standards, though it
  reuses their code.

## Alternatives considered

### Apply the style at export

People review the plain deck and ship a branded one, so what they
approved is not what goes out.

### Give the agent the style guide and let it write the look

Each deck drifts, every slide costs more tokens, and a change of brand
means writing every deck again.

### A wrapper with a header, a footer, and logos

Cheap. It covers the frame only, not colors, fonts, charts, or how a
diagram looks on a slide.

### Styles kept by the admins in the hub's settings

No new roles. It puts the brand with the people who do not own it, and
every tweak waits on them.
