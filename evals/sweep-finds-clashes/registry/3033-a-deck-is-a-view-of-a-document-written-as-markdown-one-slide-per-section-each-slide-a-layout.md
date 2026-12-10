---
record: VAN-3033
id: adr:01M8HC6PJ5Q6VKJY39GTWQ819T
url: https://hub.example.com/w/vantage/decisions/VAN-3033
title: A deck is a view of a document, written as Markdown, one slide per section, each slide a layout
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
  at: 2026-11-28T15:25:57.698Z
related:
  - VAN-0002
  - VAN-5002
  - VAN-3003
  - VAN-3004
governs:
  - vantage/vantage box model
  - vantage/vantage box render
  - vantage/vantage box text-space
  - vantage/vantage box viewer
amended_by:
  - VAN-3040
---

## Context

Agents now write whole presentations in minutes and write them again when
the story changes. People review them, comment, and present them. Nobody
tunes transitions or nudges a text box by hand any more. The tools they
reach for were built for that hand work.

A recent deck about the suite showed the cost. An agent wrote 34 slides
as hand-made HTML with a 239-line stylesheet of its own. Many slides were
diagrams drawn by hand out of boxes in HTML, the job Vantage does
properly. To hand it over as PowerPoint, the agent took a screenshot of
each slide and put one picture per slide into the file. Nothing on a
slide could be edited, and the drawn diagrams were already out of date
with the model they described.

Vantage already holds the parts a deck needs: views drawn from a model,
pages of Markdown at their own addresses, comments, present mode, follow,
and exports. It has no deck.

## Decision

1. **A deck is a view of a document**, `kind: deck`, with its slides in a
   Markdown file beside the document (`file:`), as a doc view's page is.
   A presentation that needs no model is a document with one deck view.
2. **One slide per `##` section.** The heading is the slide's title, and
   its anchor is the slide's id: `## How it fits together {#fit}`. The
   part `workspace/document/pages/deck.md#fit` is one slide, so the five
   verbs reach a deck with no new read or write tool (VAN-5002): outline
   lists the slides, read and patch take one slide, write takes the whole
   deck.
3. **Each slide is a layout**, never a free canvas. The layouts are
   `cover`, `section`, `statement`, `bullets`, `columns`, `view`,
   `picture`, `stats`, `table`, and `quote`. The hub infers the layout
   from what the slide holds: a title alone is a section, one embedded
   view is a view slide, `###` subsections are columns. A first line
   `layout: columns` under the heading names it when the inference is not
   what the author wants; the heading keeps only its anchor, so a slide's
   address is the same as any page section's. The layout names follow PowerPoint's own (a slide layout with
   placeholders), so an agent that knows PowerPoint knows them.
   One slide may instead be **drawn**: `layout: drawn` and one finished
   slide its author made, as HTML with its own stylesheets, faces, and
   pictures (the way an agent designs a slide for any slide software), or
   as a picture (svg or png) when there is no HTML, such as an image a
   model generated. The hub shows it edge
   to edge, exactly as made, in the viewer, present mode, and every
   export, with no title, frame, or style added. What an agent made is
   what people review and what PowerPoint opens. A PowerPoint slide that
   is one picture over the whole slide imports as a drawn slide. The
   hub cannot check a drawn slide's words for fit, and a style does not
   change it; a slide whose words should stay editable and follow a brand
   is a layout.
4. **A slide embeds what a doc page embeds**: a view of its own document
   (`![](view:context)`), drawn live from the model, a picture the
   document carries, and the blocks of VAN-3035. VAN-3003 stands
   unchanged: a deck about a system lives in that system's document.
5. **Speaker notes** follow a line that says `Notes:` on the slide.
   Everything after it on that slide is notes.
6. **A deck holds no style.** No colors, fonts, sizes, or CSS are written
   in a deck. Its style is named by reference and drawn by the hub
   (VAN-3034).
7. **The strict save checks fit** (VAN-3004). Text that does not fit its
   layout in the deck's style is an error with its line, the slide, and
   how much to cut. So is a slide with more than its layout holds.
8. **A renderer beside the hub draws HTML slides.** Headless Chromium
   runs in a pod of its own, from the same signed image package, because
   it draws HTML an agent wrote: it holds no secret and no service
   account token, reaches no network, and answers only the hub's pods.
   Each slide loads under a policy that allows only its own files and no
   script. The hub keeps each picture by the hash of the slide and its
   files. An estate that runs no renderer shows an HTML slide as an empty
   frame; a command line draws one with the machine's own Chrome.
9. **An agent sees its slides.** `vantage_render` draws one slide, or the
   whole deck as one contact sheet of every slide, as a PNG. Present mode
   plays a deck slide by slide, with notes for the presenter, and the
   room follows as it does for views. A comment can sit on one slide.

### What this means for the code

- `packages/model`: the `deck` view kind and its checks, beside `doc`.
- `packages/render`: a slide renderer that lays a slide out on a fixed
  grid, measures text, and draws SVG; every size lives in `style.ts`.
- `packages/viewer`: decks in the picker and in a slide view of their
  own, never on the diagram canvas: one slide fitted whole, a strip of
  every slide, buttons, arrow keys, and a swipe; and in present mode.
- `docs/agent-guide.md`: the deck section, and `scripts/bench` tasks for
  changing one slide, at no more than the disk cost (VAN-0002).
- Roadmap: VANR-45.

## Consequences

### Benefits

- A deck changes like a page: one slide is one patch, and a whole new
  deck is one write.
- Diagrams on slides are the model's own views, so a renamed box renames
  itself on every slide.
- Agents fail fast on a slide that overflows, at save, not in a
  screenshot later.
- People review decks where they already review diagrams and pages.

### Costs

- A slide is what a layout allows, or a drawn picture the hub shows as
  made. A drawn slide is not checked for fit, takes no style, and its
  words are not editable in PowerPoint.
- A slide renderer with text measuring is new code to keep, with goldens
  of its own.
- Inferred layouts are one more rule an author must learn when the
  inference surprises them.

## Alternatives considered

### HTML slides with a stylesheet per deck

The highest fidelity, and what agents produce most freely. Each deck
drifts from every other, the agent spends its tokens on CSS, and only
pictures of the slides can be exported to PowerPoint. A designed slide
is now exactly this, as a drawn slide (point 3); a deck's word slides
still take layouts and a style.

### Chromium inside the hub's image

One image fewer. It would draw an agent's HTML in the process that holds
the database login, the secrets key, and every connector's token, add
about 300 MB to every hub deploy, and let one hung Chromium take a hub
pod down.

### A PowerPoint-shaped tool set (add a slide, add a shape, set its text)

Familiar to agents that drive PowerPoint through code. Each element is a
call, so a 34-slide deck is hundreds of turns, and it is the tool per kind
of content that VAN-5002 turned down.

### A deck as its own kind of thing, outside any document

It could embed views from many documents. It needs a change to VAN-3003,
its own address space, and its own history, and the decks asked for so
far are each about one system. A deck lives in its document until a deck
truly needs views from two.

### A free canvas with positioned boxes

What PowerPoint is. It brings back the hand work this record removes, and
an agent cannot check a free canvas for fit.
