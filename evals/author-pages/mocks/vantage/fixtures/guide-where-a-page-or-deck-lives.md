### Where a page or deck lives

A document holds one subject in one form, with no exception (VAN-3041,
VAN-3110). Its form is read from what it holds:

| Form | What it holds |
|---|---|
| diagram | a model and picture views of one system, and nothing else |
| pages | one doc view: a page of a guide, a strategy, a runbook, a topic |
| deck | deck views only: a talk |
| roadmap | roadmap views: a perspective someone made |
| kind | a `kind:` block that draws no view of its own: the kind's setup (VAN-3068) |
| style | a `style:` block |

- A diagram's document holds its model and its pictures. It holds no
  page and no deck.
- A page that explains a diagram is a pages document of its own, in the
  same workspace. It names the diagram's boxes as `[[map>orders-api]]`
  and keeps one of its pictures beside the prose with
  `beside: map>requests`. That page is the picture's Story: the reader
  switches between Picture and Story on the stage.
- A page about a topic (a strategy, a quality bar, a set of rules) is a
  pages document too. It names the boxes and embeds the pictures it
  needs the same way.
- One page, one document. A guide of ten pages is ten documents in one
  folder. Folders nest, and they are the only way to group pages: a
  workspace's outline names the folder each document sits in. A page
  links another as `[the runbook](view:runbook>runbook)`.
- A deck is a document of its own: one talk, for one audience. It embeds
  the diagram's views with `![](view:map>seam)`.
- Split a diagram when its pictures stop sharing boxes: two systems are
  two diagrams that link to each other. Finish a split with `vantage_move`
  and `views`, so old links to the views that left still open them.
- A copy that stands alone (an HTML export, an embed, a publication)
  carries both sides: a page's copy holds the picture it walks, and a
  diagram's copy holds the pages that walk its pictures.
- On a disk the folder is the workspace: `map>seam` reads
  `map.vantage.yaml` in the same folder, or in a folder `map`, as a
  checkout lays them out. A document the folder lacks is left for the
  hub to check.
- A document from before this rule that still holds pages or decks
  beside its pictures draws as before, and the check warns
  (`doc-elsewhere`, `deck-elsewhere`). An admin moves every one at once
  with `POST /api/v1/admin/one-form`: a dry run by default, which lists
  each page and deck with the document it becomes; `{"dryRun": false}`
  moves them. The pieces sit in the diagram's folder; a diagram at the
  root of a workspace that holds other documents takes a folder of its
  own name first. Each page keeps its view id, its comments, and its links:
  an old link to it opens the document that holds it now.
- A document from before this rule that holds many pages, and nothing
  else, warns too (`doc-many`). The same call moves it: each page
  becomes a document of its own, the document becomes a folder of its
  name where it sat, and each `group` of its pages becomes a folder
  inside that one. The document itself is gone, and its publications go
  with it; the dry run counts them. Its old address opens the folder,
  and an old link to one of its pages opens that page.
- A person's own workspace (`~`) holds what is theirs alone: their
  journal, and their operating pages, each a document of its own: in the
  folder `Ops` (the pages with no folder, and `_system/`), in one folder
  per operating area (`projects`, `people`, `briefings`, `status`), and
  in one per private area of their own (`career`, `leadership`). The
  journal plugin's page path names the folder by its first part (see
  Journal).
- Writing other people read never goes in a personal workspace. It goes to
  the workspace its readers work in, merged into the document that already
  covers its subject; a new document only when none does.

A reader never opens a container twice. A document with one view opens
straight on it, with no overview, and its card shows what it holds: a
picture, a deck's first slide, or a page's opening lines, with "35 slides"
or "1 page" beneath. So a pages document with one page reads as that page.
Write its `description` for that reader, in a sentence about the topic;
notes for agents (where its source lives, who edits it) go in the
repository's `AGENTS.md`.

The check warns on every page (`doc-elsewhere`) and every deck
(`deck-elsewhere`) that sits in a diagram's document, and on a document
that holds more than one page or deck (`doc-many`): that is the old
shape. Move it to a document of its own: write the new document with the
page or the deck, with the diagram's slug in front of each box and view
it names, then write the diagram without it. Use `vantage_move` with
`views` so old links to the page still open it. The link index then
lists the move's links both ways.

Rules that make a page good:

- Name every box you mention with `[[id]]`. That is what ties the words to
  the pictures: with `beside`, the boxes a section names light up on the
  stage as the reader scrolls to it, and a box's panel lists the pages
  written about it.
- Embed a view where a picture answers faster than a paragraph. Use
  `beside` when the whole page walks one picture.
- Give every heading a reader may be sent to a stable `{#anchor}`. A
  generated page (a specification, a catalog) anchors each item by its id.
- Never type a fact a box already carries (a SKU, an address range, an
  owner). Name the box; the reader sees its facts on the picture.
- A screenshot or a photo is a file attached to the document: put it
  beside the document (an `assets/` folder is usual) and embed it by its
  path. Never list it under `icons:` to keep it: a file a page embeds is
  the document's own, and a save keeps it while any page names it. The
  path stays inside the document folder; `..` and a leading `/` are
  refused. A page that names a file the document does not carry, or one
  that is not a picture (svg, png, jpg, gif, webp), is an error.
- Pictures from the web embed as usual (`![alt](https://...)`). Raw HTML
  is shown as text.

`vantage_validate` reads how well the pages cover the model and answers
three notes. No save refuses them unless the document's contract says so.

| Note | What it found | The fix |
|---|---|---|
| `doc-copied-fact` | a section types a fact a box carries, such as its SKU or address range | name the box with `[[id]]` |
| `doc-section-unnamed` | a section of prose (25 words or more) names no box and shows no view | name the boxes it is about, or embed the view that answers it |
| `doc-box-unmentioned` | boxes with no children that no page names | name each in the page that explains it, or drop it |

In a hub, a page is text at its own address:
`workspace/document/pages/overview.md`. Outline it for its headings, read
one section with `#heading`, and change a sentence with `vantage_patch`. A
new page is written with `vantage_write`, in the same call as the YAML
that names it: a doc view whose `file` the document does not carry is an
error every save refuses, and so is a page no doc view names. A picture a
page embeds is a file in the working copy, or goes in `assets` once: one
already attached stays while a page still names it, and goes with the save
that stops naming it. A page someone else changed since you read it is
merged line by line; when both changed the same lines the conflict comes
back and nothing is saved.
