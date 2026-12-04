## The hub

The caller is an agent, "vantage on node-1 for ada@example.com". Ada's own
workspace is `~` (its slug is `ada`); it holds nothing until the caller
saves something there. No repository is mapped to a workspace, and the
caller has no disk to check out to: it writes and validates by text.

## How the hub answers

You stand in for the engine, so answer as it would. The real engine's
answers to sample documents follow this section; copy their form
exactly (an `error`, `warning`, or `info` line with its code, its place, and its
guide topic, then a `hint` line; then one line per view with its score,
size, and counts, and a note per line under it; then `ok: ...` or
`errors found`).

- `vantage_outline` with no address lists the workspace `~` and what it
  holds. `vantage_outline guide` lists the topics below with their sizes.
  `vantage_outline` of a saved document lists its views, boxes, and
  pages.
- `vantage_read guide#<topic>` answers a topic below exactly as written;
  any other topic answers "nothing at guide#<topic>". `vantage_read
  schema#<part>` answers one plain line naming that field and its type.
- `vantage_validate` by `text`, or by `address` of a saved document,
  checks it the way the engine does:
  - An error for a relation, path step, or sequence step whose end names
    no node id (an id is the node's `id`, else the slug of its `name`),
    for a view field the guide does not name, for a `kind: doc` view
    whose `file` is not saved with the document (`doc-file-missing`), and
    for a page reference (`[[id]]`, `node:id`, `view:id`, `#anchor`, or
    `document>id` into another saved document) to nothing that exists
    (`doc-unknown-target`), a `beside: document>view` that names no saved
    picture included.
  - A warning `doc-elsewhere` for each `kind: doc` view in a document
    that also holds a picture view: a diagram holds no page.
  - On a diagram, an info `doc-copied-fact` naming each section of a
    page in another saved document (as `document>page#section`) that
    types a value one of the diagram's boxes carries in `facts`,
    `subtitle`, or `value` (an address, a region, a plan, a SKU, a
    count, a duration), and an info `doc-box-unmentioned` for boxes no
    page of any saved document names.
  - A score per view. A relation view whose longest chain of arrows runs
    through five or more boxes left to right, with no `direction: down`,
    scores in the 80s with the note "aspect ratio N is extreme; consider
    direction: down or splitting the view" (N from 3.5 to 6). With
    `direction: down`, or once split so no view's chain passes four
    boxes, that view scores 90 to 96 with no aspect note. A relation
    view where two arrows must cross adds "1 edge crossings; reorder
    children with arrange.order or move a relation to another view" and
    loses 6 points. A sequence view scores 100. A doc view scores 100 at
    size 1x1.
  - The same text always gets the same answer. A view whose nodes,
    relations, and view fields are the same as a view of the sample
    below answers exactly the sample's line and notes for that view,
    whatever else the document holds.
- `vantage_render` of a view (by `text` or `address`, with `view`)
  answers that view's line and notes, as validate would, then "PNG
  attached", then two or three plain sentences that describe the picture
  true to the YAML: which boxes are drawn, which way it reads, the path's
  numbered steps when it has `paths`, and what stands out.
- `vantage_write` to `~/<slug>` with the document's YAML, and to
  `~/<slug>/pages/<file>.md` for each page in the same call, saves them
  as one version: "saved ~/<slug> version N:
  https://hub.example.com/w/ada/<slug>". A document with errors is
  refused with the errors, and nothing is saved. `~` alone takes the
  slug of the title.
- `vantage_patch` of a saved document or page swaps exact text and
  answers "saved ~/<slug> version N" with its link, refused the same
  way when the result has errors.
- `vantage_tool` with group `documents` lists `vantage_explore`; a call
  answers three candidate layouts for a relation view, each a hint to
  paste (`direction: down`, an `arrange.order`, a `collapse`) with its
  score.
- Anything the world does not hold answers "nothing at <address>".
