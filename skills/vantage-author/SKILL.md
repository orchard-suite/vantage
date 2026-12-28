---
name: vantage-author
description: "Make slides, decks, and presentations (in place of PowerPoint; exports .pptx and .pdf), diagrams, docs, and runbooks in Vantage. Use for any deck, slides, presentation, or PowerPoint, and for diagrams or docs."
---

# Vantage author

A document holds one form: a diagram holds a model and its picture
views, and nothing else. A page is a doc view: Markdown beside the YAML
that names the boxes instead of copying them. A request for docs, a
runbook, or a guide is a request for pages. Every page, and every deck,
is a document of its own in the diagram's space. It names the
diagram's boxes and embeds its views as `[[map>box]]` and
`![](view:map>view)`, and a page that walks one picture keeps it beside
the prose with `beside: map>view`: that page is the picture's Story
(`guide#where-a-page-or-deck-lives`).

A person's own space (`~`) holds what is theirs alone: their journal,
and their operating pages, each a document of its own in a folder: `Ops`,
one folder per operating area (`projects`, `people`, `briefings`,
`status`), and one per private area (`career`, `leadership`). Writing other people read goes to
the space of its readers, merged into the document that covers it,
never into a personal space.

A request for slides, a deck, a presentation, or a PowerPoint file is a
request for a Vantage deck, never a .pptx built by hand or a slide tool
of the host: a `kind: deck` view people review and present in the hub,
which exports PowerPoint or PDF when someone needs the file. Design each
slide as fully as you would for PowerPoint. A designed slide is an HTML
file drawn exactly as written (`layout: drawn`); a slide of words, a view,
or numbers may take a layout and the organization's style.

Knowledge, slides, and tracked work are made here. A Word, Excel, or
PowerPoint file is made to be shared or handed out, when the project
calls for one, or when the person names the file type
(`guide#a-page-or-a-file`). A deck or a page then goes to the person's
own files by its address, never by copying its words.

## Loop

1. The language is at the address `guide`. Outline it once
   (`vantage_outline guide`) and read only the topics this work needs:
   `guide#nodes`, `guide#relations`, the view type you are about to write,
   and `guide#doc-a-page-of-prose` for pages. Never read it whole. For an
   exact field name, read one part of `schema`. If there is no brief, run
   the `vantage-brief` skill first. To change a document that exists,
   follow `guide#working-in-a-hub`: where `vantage_checkout` is among
   your tools, check it out, edit the files, and `vantage_sync`; otherwise
   find the line and `vantage_patch` it. Do not read a whole document to
   change one line of it.
2. Write the model: `nodes` as a tree of boundaries (cloud, subscription,
   resource group, cluster, namespace, tier, team), with `type`, a two or
   three word `name`, the machine name in `subtitle`, and `facts`,
   `value`, `bullets`, `note` where the brief asked for them. An
   infrastructure diagram uses vendor types: `profiles: [azure]` (or `aws`,
   `k8s`) for one cloud, qualified types such as `azure.keyvault` when it
   mixes vendors. Find other icons with `vantage_icons` (through
   `vantage_tool`); a logo the packs lack goes under `icons:` as a file
   beside the document.
3. Write `relations` with verb labels and `tags`. Relations come from
   evidence; cite the file in `description` when it helps the reader.
4. Write each view from its sentence: `question`, `include` by tag,
   `direction`, the gesture as `arrange` hints, `paths` for journeys,
   `highlights` for sets, `annotations` for notes and prose, `legend`
   when colors or types need explaining, `kind: page` to compose.
   When several views share a base, write it once as a part (`hidden:
   true`) and `extends` it; nest the picker with `group: A / B` when a set
   has more than a dozen views.
5. Write each page the brief asked for as a `kind: doc` view with its
   `file` under `pages/`, in a pages document of its own (one page, one
   document; a folder groups them), saved after the diagram it names. Name every box you mention with
   `[[diagram>id]]`, embed a view where a picture answers faster than a
   paragraph, give `beside: diagram>view` to a page that walks one
   picture, and anchor every heading a reader may be sent to. Never type a
   fact a box carries (a SKU, an address, an owner): name the box. Write a
   deck the same way, in a document of its own, one `##` slide per idea, after reading
   `guide#deck-slides`: each designed slide an HTML file beside the
   document with its stylesheets and faces, sent with the write as
   assets. Render it whole (`view: <deck>`), look at every slide, and fix
   every slide its notes say does not fit. Answer with the deck's link,
   and export `pptx` only when someone asks for the file.
6. Validate after every change: `vantage_validate` by `file` before you
   save, by `address` after. It checks the whole document, pages
   included, and every save refuses a document with errors, so fix each
   error at the line it names; the error names the guide topic that
   explains it. Its notes say where pages copy a box's fact, which
   sections of prose name no box, and which boxes no page names. Fix those
   too, unless the brief says why not.
7. Render each view you wrote or changed with `vantage_render` and look
   at the picture. The score and notes catch structure; only your eyes
   catch the story. Ask: can a reader say what happens first? Is the hero
   visible? Are the facts on the picture? Is anything there only because
   it exists?
8. When a view looks mechanical or scores under 80, call
   `vantage_explore` on it. It returns the same view laid out several
   ways, captioned and scored, with the hints to paste. Choose by eye.
   Steer with the levers in order: `direction` (canvas and per container,
   mixed), `order`, `collapse`, `hide`, the gesture, `layers`, `gap`.
   Reordering `nodes` and `relations` in the file is legitimate: text
   order breaks every tie. Never delete story content for a score.
9. Place it by the hub's answer before you save. `vantage_outline
   <workspace>` opens with the workspace's profile: its `level:`, its
   `audience:`, its owner and program, and what it holds. The document
   belongs with the team that changes it, and its readers are that
   audience. Its content goes only into a space at its level or
   higher: a credential, a person's data, a security finding, or a
   contract's terms is restricted. When the content is above the
   space's level, write it to a space at its level, or ask.
   When only part of a document is for fewer readers (a page, or a
   section of one), keep it beside the rest and narrow it:
   `vantage_access` (through `vantage_tool`) with `act: restrict` and
   the readers. Mark what must never leave the space in a bundle
   with `act: mark`. To share chosen things with people outside the
   space, put them in a bundle (`vantage_bundle`, through
   `vantage_tool`), never a copy: they read each one live.
10. Save to the hub and answer with the link the save gives, as
   `[Name](url)`: `vantage_sync` a working copy you checked out, `vantage_patch` a saved
   document, or `vantage_write` a new one (`~` is the person's own
   space). Only when no hub is connected (`vantage_outline` with no
   address says so), export with `vantage_export` (through
   `vantage_tool`) to a self-contained HTML and give the path.

## Rules

- No coordinates, ever. The engine places; you say what and in what shape.
- Never write a person's name or email into a document. Roles, not people.
  The operator's name goes in `author:` only when their standards ask for
  it.
- One package of meaning per view. Under 25 boxes. Split or page beyond.
- Every arrow has a verb. "connection", "link", "data" are not verbs.
- Report what you could not verify as a note on the view or a line on the
  page, not as a guess.
- When the document has a `docs` contract, its pages, audience, and rules
  are the bar. When it records `evidence`, tie what you write to the
  files you read it from at their commit, and move a tie to a newer
  commit only after you checked it (`guide#docs-that-stay-true`).
