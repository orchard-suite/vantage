# Vantage platform specification

Vantage is an organization's source of truth for intent, hierarchy, and
exceptions: its decision records, the standards built from them, and the
exceptions to them, arranged by who each rule binds. Agents write it;
people read, steer, and approve. Beside them it holds the estate's
diagrams. Diagrams are code; the engine draws them; connectors keep the
facts true; the hub serves, shares, versions, and publishes them. It replaces Lucidchart
and Visio as the place diagrams are made and read, and replaces Ilograph as
the interactive multi-view format, for one person and for a whole
organization alike. It also holds an estate's plan and its work: roadmaps
drawn on the architecture they change, and tracked items that people and
agents work, for any module that brings a kind.

This document is the plan of record. Every section below is a requirement.
Phases say in what order they land. The decisions section lists the choices
that were made for the operator to confirm or overturn.

## Decisions

| Decision | Choice | Why |
|---|---|---|
| Database | Postgres only, everywhere | One dialect, one migration path, one set of bugs |
| Identity | OIDC (Entra or any issuer), plus proxy mode behind an estate's front door | One sign-in model; proxy mode matches Orrery |
| Push shape | Vantage batch, a superset of Backstage catalog entities | Existing providers feed it; our extensions ride along |
| Hub location | This repository, `packages/hub`, `packages/connectors`, `packages/publish` | Engine and hub release together; one check gate |
| Deployment | One image, two deployments (web, worker) and an optional connector pool, one Postgres, one blob store | Stateless web pods scale by replica count; workers absorb bursts |
| Agents | Bring your own, over MCP on HTTP with OAuth; in the browser, comments on any part of a page sent to Sprout in one batch and diagrams drawn from a description, on a model API the organization configures | The hub never provides a model; it calls one only with the organization's key and counts each person's use |
| Editing | YAML (in the browser's code editor or any agent) plus steering, never coordinates; pins for imports | Layout survives change; imports keep fidelity |
| Open source | The repository is public and estate-neutral; interfaces (push shape, connector, target) are its public surface | Any estate runs the same hub |
| Name | Vantage, to be checked before any external link carries it | Common product name |
| Decision records | A first-class hub record, in registries held by workspaces, beside the diagrams they govern | Records and diagrams kept apart go stale apart; VAN-3001 |
| Roadmaps | A fourth layer of the model, planned; items are hub records; status is read from proof, never typed | A plan kept apart from the picture shows neither what will be; VAN-3009 |
| Tracking | The hub tracks the item (kind, state, holders, history); the item's owner keeps the content | One layer for states and "my work" without becoming every module's database; VAN-3005 |
| Consistency with a module | Every action commits in one store; writes carry a key; the hub never calls a module | No distributed write, so no saga; VAN-3007 |
| Tracking API | Nine verbs over plain HTTP, keyed by the caller's own id, behind a port the caller owns | A module is never built around Vantage; VAN-5001 |
| First consumer | The agent; reading or changing anything costs it no more than a file on a disk, measured by the hub and held by a benchmark in the check gate | Agents do the work, and whole-thing tools made the hub dearer than a folder; VAN-0002 |
| Agent door | Everything is text at an address, reached by five verbs: outline, find, read, patch, write | A change sends what changed, and a new kind of content needs no new tool; VAN-5002 |
| Working copy | On a machine with a disk the agent edits files and the bridge syncs them; a path is always enough | No file passes through the model on its way to the hub; VAN-5003 |
| Standing cost | A core of seven tools and a few lines of instructions; other tools, the guide, and the schema are read by name when needed | A conversation that reads one record does not pay for the product; VAN-5004 |

## Vocabulary

- **Model**: entities, relations, containment, events, facts. One per
  diagram set. Three layers say what is: observed (connectors), declared
  (parsed from code), narrative (written by people and agents). Precedence
  narrative over declared over observed, per field, with provenance kept
  for every value. A fourth layer, planned, says what will be: the boxes
  and arrows roadmap items add, change, or retire. It never overrides the
  other three.
- **Set**: one `.vantage.yaml` document (with imports) and its views. Lives in
  one workspace. Versioned.
- **View**: one picture over the model. Kinds: relation, sequence, flow,
  page, lifecycle, and later entity, state, timeline. Every kind emits the same layout
  (boxes, edges, extras), so rendering, viewing, scoring, and export never
  depend on the kind.
- **Profile**: a vocabulary of types with roles, shapes, icons, and defaults.
  Data, not code. Built in: `bpmn`, `uml`, and the vendor profiles `azure`,
  `aws`, `k8s`. The built-in catalog applies to every document.
- **Gesture**: an arrangement a container takes: flow, grid, row, column,
  mirror, ring, outline, matrix, tiers. Primitives, not diagram types.
- **Pins**: per-view geometry for nodes and edge waypoints. Imported diagrams
  are pinned. Pinned boxes never move unless unpinned.
- **Connector**: produces a batch of observed entities and relations with
  provenance. Push, pull plugin, or generic fetch.
- **Mapping**: YAML that maps a source's types and fields to a profile's
  types and facts.
- **Bind**: a narrative node linked to an observed entity by stable id; it
  inherits facts, freshness, and drift checks.
- **Publication**: a set, views, formats, a target, a trigger, an audience.
- **Target**: a publish destination plugin.
- **Workspace**: the unit of ownership and sharing. Personal or team.
- **Item**: one piece of tracked work: a kind, a state, holders, dates,
  notes, links, and a history. A work item, a roadmap item, and a module's
  request are all items.
- **Kind**: a file that declares a sort of item: its name, its
  labels, its roles, its parts, and its lifecycle. Data, not code.
- **Lifecycle**: a view whose boxes are states and whose arrows are moves.
  The hub refuses a move it does not draw.
- **Owner** (of an item): the system whose business the item is. It keeps
  the content; the hub keeps the item.
- **Label**: a flat display value an owner publishes on its item. Shown,
  sorted, and filtered, never understood. A label holds one value, but a
  choice a mirror fills from its tracker's list may hold several, and a
  label and each choice may carry a hint that tells a writer when it
  applies.
- **Tag**: a plain word an item carries, with no key or value, such as
  `performance` (VAN-3219). Each space lists the tags its items may carry,
  each with a hint, and refuses one it does not list. A concern that cuts
  across work is a tag, found with `tag:`.
- **Roadmap**: the items of the kind roadmap item in a workspace, and the
  views over them.
- **Term**: one of the estate's own words, on a glossary page (a doc view
  with `glossary:`): a heading, its definition, other names, a steward,
  a source, and a status. It belongs to a scope and is read up the scope
  tree, nearest first (VAN-3099).

## Day-one guards

These are built in the first phase they can apply to and never deferred.

1. **Exit and backup.** Every workspace exports as a folder of YAML plus
   artifacts, its records, its items with their history, and the identity
   of every thing in it, and imports from the same, into the same hub or
   another, with its ids kept. Postgres holds versions and indexes of
   git-shaped truth, never the only copy.
2. **Audit log.** Every write records who, what, when, from which surface
   (browser, MCP, CLI, worker). Every publication run and every guest-link
   open is recorded.
3. **Secrets.** Connector and target credentials come from workload identity
   or external secrets where possible. Stored secrets are encrypted per org
   with a key from the environment, never logged, never returned by any API.
   The hub signs in to a managed Postgres as its workload identity when the
   server takes it (VAN-2003), so no database password exists.
4. **Safe rendering.** Markdown and connector text are sanitized before they
   reach the viewer, the standalone HTML, or an export. The viewer sets a
   content security policy. Standalone HTML embeds no remote script.
5. **Retention.** Versions and artifacts have a retention rule per workspace.
   A garbage collector removes unreferenced blobs. A workspace out of
   service (VAN-3077) is archived, kept whole with no purge date, or
   deleted, purged after a grace period. Either way it reaches no one: no
   list, search, query, notice, MCP answer, guest link, publication,
   connector, or job touches it, admins included, and it is read-only. Its
   owner or an admin archives it; only an admin restores it, as it was, or
   deletes it, from the admin console.
6. **Observability.** Health endpoints, OpenTelemetry spans and metrics,
   structured logs, one JSON line per event: task start and end, key
   resolutions, branch decisions, outcomes with counts. Every job run has a
   readable history.
7. **Search.** Full-text across names, subtitles, facts, descriptions,
   questions, and view titles, scoped to what the reader may see.
8. **Notifications.** Drift found, review changed something, publication
   failed, comment addressed to you, and what an item tells the people it
   names. Stored by the hub and delivered by Dispatch as events: a
   workspace addresses its own to people, Dispatch groups, or escalation
   chains, and every event carries the workspace's label for Dispatch
   subscriptions. A mention, an item's notice, and drift are addressed to
   one person each. Every kind lands in the person's inbox; email starts
   only for a request's steps (VAN-3155) and what an admin must handle,
   and drift starts off (VAN-6003, VAN-6007).
9. **Layout regression tests.** Golden renders of every example set compared
   in CI. A layout change that alters a golden fails the build unless the
   golden is updated in the same commit.
10. **Plugin evals.** Eval cases for the skills so the agent surface stays
    sharp as the language grows.
11. **Accessibility and mobile.** Keyboard navigation, labelled SVG elements,
    contrast in both themes, a reading layout on a phone.
12. **Language versioning.** `vantage: 1`. A breaking change bumps it and
    ships a migrator. The JSON Schema is published per version.
13. **Lifecycle of people.** When a person is disabled, their personal
    workspace gets an owner transfer and their guest links expire. Nothing
    is deleted on departure. A team workspace's owner or an org admin hands
    it to another person who has signed in and is not disabled; the old
    owner keeps it as an author.
14. **Shut doors and counted guesses.** Every route asks for a sign-in
    unless `guard/doors.ts` lists it, and a test walks every route. A
    secret short enough to guess (a guest link's passcode, a device's code)
    is counted in the database before it is judged, so many tries at once,
    from many addresses or on many pods, get no more than one after
    another. Guest links and the push endpoint are also rate limited per
    token and per address, and the address is the one the hub's own proxy
    saw, never one the caller wrote. Someone who seems to be guessing is
    told to every admin.
15. **Stateless pods.** No local disk that matters, sessions in signed
    cookies, live fan-out through Postgres LISTEN and NOTIFY.

## The engine (packages model, layout, render)

Present: model with types, relations, views (relation, sequence, flow,
walkthrough, page, timeline, doc, deck, board, and the two a hub draws from its
items, roadmap and goals), story layer (facts, value, bullets, size, note, frames,
gestures, layers, paths, annotations, highlights, legend), compositor,
orthogonal router, labels, metrics, explore, SVG, PNG, standalone HTML.

Readability is the engine's job, not the author's. Without new authoring,
the engine keeps labels off box text, headers, chips, and other lines and
beside their own line, draws facing boxes with a straight line, straightens
kinks, keeps different lines a lane apart and off borders and swimlane
dividers, routes around container titles and count chips, widens boxes
instead of cutting text, draws a closed story path as a loop, adds a legend
when line styles mix (in as many columns as fit the view), narrows pages too wide to read, and opens every view
whole or at full width, or readable on its first story step when it is too
wide for either. The metrics count each of these, so a score reflects
what a reader sees.

Doc views are pages of prose in the same document: Markdown in a file the
version carries, or in the view. A page names boxes, views, and headings by
id and the viewer fills them in from the bundle, so a page's HTML depends
on its Markdown and the files it embeds: a save that changes a page redraws
no picture. A page embeds a picture from the web, or a file attached to its
own document by a path inside the document folder. In the hub the file
reaches a reader by its content address (VAN-3039): a view entry names it
as `vantage-file:<sha256>`, and the viewer reads it beside the bundle
(`/api/bundle/file/<sha256>`) through the reader's own access, and keeps
it across saves. A box's picture and a drawn slide go the same way. The
interactive HTML export, an embed, and an HTML publication carry the file
as a data URL, with nothing more to fetch. A path that leaves the
folder is refused. A page that names what does not exist, a file included,
is an error, and so is a doc view whose `file` the document does not
carry. Edits bring no files, so an edit that leaves a doc view reading a
file the document does not carry is refused (400) and saves nothing. Raw HTML in a page is shown as text. Exports and publications
of pictures (PNG, SVG, PDF, draw.io, Visio) leave doc views out. The check
also reads how well the pages cover the model and answers notes no save
refuses: a section that types a fact a box carries, a section of prose that
names no box and shows no view, and boxes no page names.

A document holds one form (VAN-3110): a diagram holds its model and its
pictures, and a page or a deck is a document of its own that names the
diagram's boxes and views with its slug. A page read beside a picture
names it `beside: map>requests`; the viewer shows the two as one pair,
Picture and Story, whichever document is open. A diagram's docs contract
counts the pages of other documents that name its boxes, and holds the
ones that walk its pictures, or that it asks for by name, to its checks; a
save of such a page that would add a failure to a contract is refused. A
copy that stands alone carries both sides of the pair. On a disk the
folder a file sits in is its workspace. A document that still mixes forms
draws as before and the check warns; `POST /admin/one-form` moves every
one, with a dry run first, and each page's old links, comments,
reactions, and guest links follow it. One page is one document: a
document of many pages warns the same way, and the same call gives each
page a document of its own and turns the document into a folder of its
name, with a folder inside for each group of its pages. Folders nest,
and they are the only way to group documents. The folder keeps the
document's slug, so its old address opens the folder and an old link to
a page opens the page.

A space is one tree (VAN-3046): folders and documents nest to any depth,
and what sits side by side keeps the order people give it, folders and
documents in one order. A thing nobody placed sorts after the placed ones,
by name. Moving a thing in the tree changes no address. A page put into a
page nests under it: a folder takes the page's name and place and holds
the page first.

A page template says which sections a page of its kind holds (VAN-3046).
Vantage ships eight (meeting notes, a how-to, a runbook, a postmortem, a
system overview, an onboarding guide, a dashboard, a person's page), and a
space publishes its own, in
editions, to its scope and everything under it. A page keeps the name of
its template (`template: runbook`), and the check warns on a section the
template requires and the page lacks. A new page starts from a template in
the Create box, or an agent fills one from a box, a repository, an item,
or notes.

A template defines fields too (VAN-3046): what its pages say about
themselves beside their words. A field is text, a day, a choice, people,
links, or who keeps the page. A folder names a template: a new page made in
it starts from that template, and every page in it, or in a folder inside
that names none, carries the template's fields after its own template's.
A page holds its values in its own text (`fields:`), every field may stay
empty, and the check warns on a value that does not fit
(`template-field-value`) and on one no template defines
(`template-field-unknown`). A person is named by their email, and the page
shows who that is in the directory: a link to them, their role, and their
manager, read as they are now and never copied into the page. When a page
was last updated, and by whom, is read from its versions: the last one that
changed that page. Putting it in a folder, archiving it, or saving its
document with that page unchanged does not count.
`GET` and `PATCH /pages/fields` read and change what a page says about
itself, and a person does it under the page's title.

A document that is no longer in use is archived (`archived: true`), or
names the one that took its place (`replaced_by: shop/prices`). One written
for agents says so (`for: agents`). Each leaves its space's main list: the
tree, the Library's list, and a folder's count. `GET .../tree` answers them
apart, as `archived` and `agents`, and the Library lists each on ask. Each
still opens by its address, and search and an outline mark it. An archived
page is never out of date, files no item, and leaves every reading list.

A person edits a page where they read it, as rich text (VAN-3046), and it
writes the page's one text, the Markdown an agent patches. A block nobody
touched goes back byte for byte. A changed one is written as plain
Markdown and read back before the save: a block that would not read the
same is never written, and the person is told which. A table, a figure, a
chart, or a prompt is drawn as readers see it and edited as its own
Markdown. `GET` and `PUT /documents/:id/page/:view` read and save one page
with the version it was read from. A save over a newer version is merged
line by line, and lines both sides changed come back as both, to pick
from. A page with a part restricted from its reader is not edited this way
(VAN-2012).

A page or a deck names a box, links a view or a heading, or embeds a view
of any document of its own workspace, never another, with that document's
slug and `>` in front (`[[map>catalog]]`, `view:map>seam`) (VAN-3040). A
save checks each against that document's head and refuses one that points
at nothing, and writes what its head names into a link index. A save of
the document named that takes a box, a view, or a heading away saves, and
answers the pages elsewhere that now point at nothing (`brokenLinks`);
those pages show the reference as broken. It answers too the tracked
items still linked to a box or a view it took away (`strandedItems`), save
an item that retires it, and leaves their links as they are: an item's
links show such a box as deleted, and taking a link away never asks that
its target still exist. It queues a draw of every
document that names it, and each view's digest reads what it takes from
the other document, so only the pages and slides that changed draw again.
A document's outline lists what it links to and what it is linked from.

A page embeds any thing of the hub by its address (`embed:SW-12`,
`embed:shop/map#requests`) (VAN-3047): a view, a slide, a section of
another page, an item, a record, a saved query or a set of items, or a
line of a standard. The page keeps the thing's own id in the link index,
so a rename never breaks it. The browser asks for the embeds after the
page has drawn (`POST /documents/:id/embeds`), and the hub draws each for
the reader who asks: one they may not open says only that.

A whiteboard is a view of kind `board` in a document of its own (VAN-3056):
notes, shapes, words, pictures, embeds, and arrows, each at the place a
person or an agent gave it. The layout engine never runs on one; the
renderer draws the marks where the text says. A hand's changes travel as
acts, each naming the marks it touches (`POST /documents/:id/board`). The
hub lays them on the board as it stands and saves a version, so two people's
acts both stand and none is refused as stale. The browser draws each act at
once, keeps it over whatever arrives, and sends it a moment later. A mark's
id is a thing's name like a box's, so comments, links, and items hold it.
`/board/items` files notes as items of a kind, linked both ways, and the
note shows the item's live state; `/board/diagram` makes a laid out diagram
of chosen marks and embeds it on the board. Agents write the board as text
and take both acts by `vantage_board`. An embed is asked for by the browser
after the board has drawn, as on a page, so an export draws its name.

Every document that holds a page has a row in `page_keep`: its owner,
whether that owner's agents may propose its changes, how many days a
confirmation holds, and each reason it is out of date. The reasons are
worked out when something changed (a save of the page, a confirmation, a
run of the detectors), never on a read: code under its evidence changed,
a record it cites was superseded, an item its words name ended, a thing
it embeds is gone. A window that ran out is read from its day. A person's
confirmation is an event in `page_events`; an agent makes none. The
detector `stale-page` files one insight for each page out of date, owned
by its keeper, in the page's own space, and hands it to their agents when
they said so. A proposal's `do: page` change carries the exact words, and
accepting it changes the page as its owner, confirms it, and ends the
item. Search marks a page out of date with why, and `reading/<address>`
is one bounded list for a box, a repository, or an item: positions, then
records, then pages, the freshest first.

A space shows how much of its estate is documented, fresh, and owned
(VAN-0004). A save of a document keeps which boxes it holds, which a page
names, and which files each is tied to (`document_things`); commits keep
who changed each repository and each box (`repository_authors`, and the
document's own row); a person named as owner is in `thing_owners`. The
run of the detectors works the shares out from these into
`space_coverage`, and a page and `<space>#coverage` only read that row.
The detector `dark-spot` files one insight for each diagram, repository,
or area that lacks a page, evidence, an owner, or a second person who
ever changed it, five to an owner, and ends it once nothing is missing.
Its acts are a drafted page, a named owner
(`POST /insights/:item/settle` with `owner`), or why not.

Required additions:

- **Provenance.** Every node, relation, and fact may carry `source`,
  `sourceId`, `observed`, `url`. The layer (`observed`, `declared`,
  `narrative`) is derived from the source. The viewer and the renderer read
  `observed` to draw freshness.
- **Bind.** `bind: <source>:<id>` on a node merges the observed entity's
  facts and provenance into the node. A source may send how a person reads
  each fact (`display`: the source's own label and its value formatted, such
  as "Cost last month: $1,152"); the box then shows that list, while filters,
  colors, and drift still read the raw facts. An author fact wins over the
  observed one it names, by key or by label.
- **Pins.** `pins:` per view: `{ node: {x, y, w, h} }` and
  `{ edge: [points] }`. Pinned nodes skip arrangement; unpinned nodes are
  placed in free space nearest their relations; pinned edges keep waypoints
  unless an endpoint moved.
- **Mental map.** When a node appears in two views and both are unpinned,
  the later view prefers a placement near the earlier one when the score is
  within a tolerance.
- **Shapes.** Ellipse, circle, diamond, parallelogram, triangle.
- **Edge styles.** `style: orthogonal | straight | curved`; arrowheads
  `open | filled | diamond | circle | none` per end for UML and ER.
- **Free text and images.** `kind: text` and `kind: image` nodes; images
  stored with the version and embedded in every export (SVG, PNG, PDF,
  draw.io, VSDX).
- **Custom icons.** A document's `icons:` block names picture files (SVG,
  PNG, JPG, GIF, WebP) as `pack/name` ids; a workspace in the hub holds an
  icon pack of its own. Lookup order: the document, the workspace, the
  shipped packs. A custom icon renders as one embedded picture, so an
  uploaded SVG never reaches the page as markup. Validation warns on an
  icon no source has and a file that is missing.
- **Title block.** Optional on SVG, PNG, PDF: title, subtitle, author, dates,
  version, live link, freshness stamp.
- **Palettes.** Per org brand palette and font; a color blind safe palette;
  a print palette.
- **View kinds.** `entity` (attribute rows, cardinality marks), `state`
  (flowchart shapes for states, guards on edges), `timeline` (lanes by
  owner, bars by date, milestones). Each is one layout module emitting the
  common layout.
- **Sequence.** Lifeline create and destroy; parallel columns.
- **Profiles.** `profiles/*.yaml` with types; `bpmn` and `uml` profiles
  with their shapes. Vendor profiles `azure`, `aws`, and `k8s` restyle the
  generic types with the vendor's icons and add one type per common
  service; a type may list the source types it `matches` (Azure resource
  types, Kubernetes kinds) so mappings and bound nodes find it without a
  table. A qualified name (`azure.keyvault`) reaches any profile type
  without listing the profile, for diagrams that mix vendors.
- **Decks (VAN-3033).** A `kind: deck` view holds slides in Markdown, one
  per `##` section, its anchor the slide's id. Each slide is drawn in one
  of eleven layouts on a 1920 by 1080 canvas, inferred from what it holds or
  named on its first line (`layout: columns`), or is `drawn`: one finished
  slide its author made, as HTML with its own styles, faces, and pictures,
  or as a picture, shown edge to edge exactly as made, with nothing added.
  The viewer shows an HTML slide's own page live, in a locked frame, at
  once; a slide renderer beside the hub (headless Chromium, no network, no
  script) draws the same page to a picture in the background, and the hub
  keeps each picture by its page's hash. A slide names only faces it
  carries or the slide font set, which both draw with. A slide embeds a view of its
  own document, drawn live without the prose under it, a picture, a list
  (numbered or not), a table, a quote, or a `stats`, `chart`, or `table`
  block; `Notes:` starts its speaker notes. Every save measures every
  slide and refuses one that does not fit, with its line and how many
  words to cut. A render draws one slide (`deck#slide`) or every slide on
  one sheet. The viewer shows a deck in its own slide view, never on the
  diagram canvas: one slide fitted whole, a strip of every slide beside it
  (under it on a phone), its number, buttons, and a swipe to move, two
  fingers to zoom in on it (a zoomed slide moves under one finger and
  never turns under a touch), and
  each slide's notes in the view card. The keys slide software uses turn
  the slides, in the slide view and while presenting: every arrow, Page
  Up and Page Down (what a presenter's clicker sends), Space, Home, and
  End.
- **Styles (VAN-3034).** A deck holds no look. A style is a document with
  a `style:` block (colors for light and dark, a TrueType face the hub
  measures and draws with, a logo, a frame, the parts it draws around the
  words (a band behind each title, a rule under it, cards around columns
  and numbers, a callout box, and a cover with its own colors and picture),
  and rules for authors), and the
  authors of its workspace are its stewards. They publish it in editions
  with `vantage_styles`; a publish rechecks every deck that follows the
  style and names each slide that no longer fits. A deck names a style by
  address and draws in its newest edition or one it pins (`@N`); with none,
  it takes the `style` of its workspace's scope profile, the nearest up the
  tree. A variant extends a style and changes only the parts it opens.
  Every save refuses colors that do not read, a missing face or logo, and a
  style that does not exist or was never published. Stewards edit a style
  in the hub's builder (`/styles/<workspace>/<document>`): colors with how
  each reads, the face with its fallbacks and licence, the logo, the frame,
  and the rules, drawn on a sample of every layout and on the decks that
  follow it, with the slides that would not fit, before a publish. It
  saves the same `style:` block an agent patches. A reader picks a deck's
  style, or none, from the published styles in the viewer's Steer panel.
- **Blocks bound to a source (VAN-3035).** A slide's `stats`, `chart`
  (bars or trend), and `table` blocks take an Orrery report layout's names
  and fields. A block holds its rows (`rows:`) and stays static, or names a
  data set the deck view declares under `data:`: an Orrery saved query or a
  report's data set read through an Orrery source of the deck's workspace,
  the entities of one type any source of the workspace observed, or a JSON
  file beside the document. The hub reads them each time it draws the deck
  (a run of the source redraws it), keeps the last rows, and draws those
  marked stale when the source does not answer; a save's check measures
  with the kept rows. A bound block says on its slide where its rows came
  from and when, and an export carries the rows as drawn. `vantage_deck_from`
  writes a deck from an Orrery report (its blocks bound to the report's
  data sets in its newest edition) or from a status edition (static).
- **Decks leave as PowerPoint and PDF (VAN-5009).** `pptx` writes a slide
  per slide on a layout of its name, the title in the title placeholder,
  bullets as bulleted or numbered paragraphs, a chart as native bars and
  lines, other words as text boxes, notes in the
  notes, and the style as the theme; a view of boxes and lines is native
  shapes, any other view a picture. A deck's `pdf` is one 960 by 540 point
  page per slide, its words selectable, in the style's face where its
  licence is `web-and-embed`. From the hub and in a publication a deck also
  leaves as `png` or `svg`, a file per slide, each holding its own pictures;
  an export may name one slide. The style's logo sits on the slide master
  and the footer words, the fixed line, and the number in footer
  placeholders; a table is a PowerPoint table. Import reads a `.pptx` into
  a deck (titles, bullets at their levels, text, the first picture, a
  table, notes) and a `.potx` into a style (theme colors, the master's
  picture as the logo, footer words), and reports what it dropped.
- **Exports.** PDF (page size, orientation, multi view, title block);
  draw.io XML and VSDX from the layout geometry; clipboard-ready PNG and SVG.
  A PNG holds at most 32 million pixels, so a render never takes more
  memory than a pod has: a larger view is drawn at a smaller scale with a
  warning, and one that would need less than half scale is refused with a
  clear error. SVG and PDF have no such limit.
- **Imports.** draw.io, VSDX, Lucid via VSDX: extract text, containment,
  connectors, colors, images into a narrative set with pins, inferred
  gestures and highlights as hints, and the original image attached as a
  reference. Vendor library icons (draw.io Azure, AWS, Kubernetes) match
  shipped icon ids by name; embedded pictures become files beside the
  document, as icons when small and picture nodes when large; the report
  lists what matched, what was kept, and what could not be.
- **Observe.** A node's `observe` block is filled from the observed layer
  on every render: the source's entities of the named types, nested by
  their containment or, per type, by a relation the block names (`nest`),
  so one source draws a physical, a logical, and an environment tree,
  bound, counted, and colored by a health fact. It can
  add a placement view and one failure view per domain, with what the loss
  takes down, whether a voting group keeps a majority, and which data kept
  in copies loses them, and a boundaries view that colors what no policy
  guards and lists the gaps per direction. It draws the relations it names,
  by label or tag, as arrows that keep the source's description, each
  relation in a color of its own when asked, and can keep
  only the boxes those arrows touch. Roles name the source's types; the
  engine names no vendor.
- **Drift view.** A view kind `drift` over the merged model: declared versus
  observed with highlights on disagreements and a narrative of the
  differences.
- **Visual diff.** Given two versions of a set, a diff layout per view:
  appeared, vanished, moved, relabelled, with a narrative.

## Connectors (package connectors)

### Push shape

```yaml
source: orrery              # source id, unique per org
observed: 2026-10-28T10:00:00Z
entities:
  - id: k8s-deployment:relay          # stable within the source
    type: workload                         # profile type, or a source type the mapping resolves
    name: Relay
    parent: k8s-namespace:relay        # optional containment
    facts: { image: ghcr.io/acme/relay:1.4.2, replicas: 1 }
    display:                               # optional: how a box shows the facts, in order
      - { fact: image, label: Image, value: ghcr.io/acme/relay:1.4.2 }
      - { fact: replicas, label: Replicas, value: '1' }
    url: https://orrery.example.com/e/k8s-deployment:relay
    tags: [workload]
    items:                                 # optional: what is open against it now
      - { id: a1f0c2, kind: alert, title: Relay has no ready replicas, severity: critical, status: firing }
relations:
  - from: k8s-deployment:relay
    to: k8s-service:relay
    label: serves through
    kind: sync
    description: 'Evidence: setting, telemetry. Calls in 7 days: 2,043.'   # optional: what a reader sees on click
items:                                     # optional: open items that point elsewhere
  - id: OPS-412
    kind: issue                            # issue | alert | pr | incident
    title: OPS-412 Relay drops long-lived connections
    url: https://example.atlassian.net/browse/OPS-412
    severity: high                         # critical | high | medium | low | info
    status: In Progress
    updated: 2026-10-28T08:15:00Z
    target: { key: orrery:k8s-deployment:relay }   # or { fact: repository, value: acme/relay }
```

Open items are what is open against an entity right now. On an entity they
ride in its `items`; a source that tracks work rather than things (Jira,
GitHub) sends top-level `items`, each pointed by `target` at an observed
key of any connector of the workspace, or at every bound entity whose fact
carries a value (equal, or a URL or path ending in it). Every field is
optional at the batch level, so a Backstage document and an older batch
stay valid.

A Backstage `Entity` document (`apiVersion: backstage.io/v1alpha1`) is
accepted by the same endpoint and converted: `kind` and `spec.type` become
the source type, `metadata.name` the id, `metadata.annotations` facts,
`relations` relations.

### Connector interface

A time system is a `TimeSource` (`packages/connectors/src/time.ts`): it
reads one period, and `timeConnector` turns it into a connector that
reads the months its config asks for, one push a month, each push a
batch's `time` (VAN-3097). NetSuite is the first, through SuiteQL.

```ts
export interface Connector {
  readonly id: string;                       // orrery, azure-resource-graph, azure-app-configuration, kubectl, cloudflare, http
  readonly configSchema: ZodType;            // validated per instance; secrets referenced, not inlined
  keepFields?(config, fields): config;       // the config that also keeps these fields of these kinds
  discover(ctx: ConnectorContext): AsyncIterable<Batch>;   // pull; push connectors are the HTTP endpoint
}
```

A kind that reads only some fields answers `keepFields`: the connector
that feeds the scope tree is served a config that also keeps each scope
kind's facets and profile fields, so its own field list never hides them.

`ConnectorContext` gives the instance config, a secret resolver, a logger, a
clock, a cancellation signal, and what the connector kept from its last
run (`kept`, by key). A batch is the push shape. `fetchJsonTagged` keeps a
GET's answer with the tag its source named and sends the tag back next
time: a `304` reuses the kept answer, so a source that names tags is read
in full only when it moved.

A connector runs outside the hub. A connector with an interval (`every`,
in minutes) runs in the shared pool (`vantage connector pool`, the same
image): the hub's worker queues a `connector-run` job when the interval
comes round (spread over the interval by the connector's id), an author
queues one now (`POST /workspaces/:ws/connectors/:id/run`), and the pool
leases it over `/connector-pool/` as its own app, which carries the pool
role (`CONNECTOR_POOL_ROLE`) and acts as no connector. One run of a
connector waits and one runs at a time. The pool runs each lease as the
connector's own app, signing in with its workload identity token, which
every connector app trusts, so what a run reads is still exactly what its
app may read; the hub's own worker never claims a connector run. A kind
that reads as its machine (`hostIdentity`, such as in-cluster `kubectl`)
never runs in the pool. Memory follows runs at once, not connectors, and a
workspace holds at most `CONNECTOR_MAX_PER_WORKSPACE` connectors on
intervals of at least `CONNECTOR_MIN_EVERY_MINUTES`.

A runner of its own (`vantage connector run <id>`,
the same image) signs in to the issuer as the connector's own OAuth client
with the client credentials grant (a workload identity token file, or a
client secret), reads the connector's settings from the hub, runs
`discover` with the same identity, and pushes the folded batch. What a
connector may read is exactly what its app may read; the hub holds no
credential for it and never runs one. Secrets a kind names by reference
resolve as a Key Vault secret URL read as the connector's app, or, on a
runner of its own, from its environment. The hub's worker merges a pushed
batch into the observed layer, marks entities not seen as missing since,
and records the run. A runner that fails before it pushes reports the
failure, which is recorded as a failed run; a blocked connector's run is
one. A pooled run that fails where it cannot report, such as an app that
cannot sign in, is recorded as a failed run from the pool's word on how
the run ended, so every pooled run that fails leaves exactly one. Before a run the runner reads
what the connector kept (`GET /connector/:id/kept`), and after it pushes it
stores what the run read or wrote, gzipped, when it changed (`PUT`); the
hub keeps those bytes as one blob per connector, never reads them, and
removes them with the connector. An entry the run did not ask for is let
go. A run that fails before its batch lands stores only what it began
with and what it held: progress that stays true whether or not the batch
lands, such as the files the hub now has, never a mark that it read up to
now; so the next run resumes. Every call a run or the pool makes to the
hub asks for its token then, which the runner asks the issuer for again a
minute before it lapses, and a call the hub answers 401 goes once more
with a new token, so a run of hours still pushes. The runner's own scheduler (a
Kubernetes CronJob, a pipeline) decides when it runs.

First connectors: Orrery (`/v1/entities`, `/v1/entities/:bp/:key/related`,
bearer token on the machine surface; per blueprint, a type, a containment
relation (kept as a relation too, so a diagram can nest by another), the
fields kept as facts, which are the only fields it asks for, a subtitle
field shown instead of the key, and the hub's own filter, so a workspace
about one program reads that program alone; outgoing relations only, since
an arrow joins two entities it read; every page asked again with the hub's
tag; each fact labelled and formatted by the field's `title` and `format`
from `/v1/blueprints/:id`; an edge blueprint, whose records say one thing
reaches another, drawn as arrows instead of boxes, records between one
pair folded into one arrow whose description lists the evidence, and a
record that reaches nothing in the catalog drawn to an amber `unresolved`
stub named by what it tried to reach; each box linked to its entity's
page on the web address the hub names in `/v1/whoami`, or on the machine
address when an older hub names none), Azure Resource Graph (KQL per
subscription scope, workload identity), kubectl (in-cluster or kubeconfig;
Deployments, StatefulSets, Services, Ingresses, Namespaces, Nodes),
Cloudflare (zones, DNS records, tunnels, access applications), and the
generic HTTP connector (URL, headers, JSONPath or GraphQL, mapping).

Connectors for open items: Orrery also reads `/v1/alerts` and reports each
firing alert on the entity the Orrery hub matched it to; Jira (Cloud REST
v3, `POST /rest/api/3/search/jql`, one JQL per mapping; an issue names its
thing by a label prefix or a field and points by a key template or a fact;
basic auth with an email and an API token, or a bearer token, by secret
reference; a 429 or 503 is waited out as the site names, by `Retry-After`,
`X-RateLimit-Reset`, or `Beta-Retry-After`, else by doubling waits with
jitter, a few times within the run's timeout, and every run in one pool
process that reads one site pauses together and sends it at most four
requests at once); GitHub (the open issues list of each repository, pull requests
and issues, pointed at the `repository` fact; it reads with a token by
secret reference, or as a GitHub App, minting an installation token per
repository each run from the app's private key, scoped to that repository
and to issues, pull requests, and metadata, so nothing is rotated by hand;
VAN-2007).

### Mapping

```yaml
source: azure-resource-graph
profile: infra
types:
  microsoft.web/sites: app
  microsoft.sql/servers/databases: database
  microsoft.network/virtualnetworks: network
facts:
  location: Region
  sku.name: SKU
parent:
  resourceGroup: azure:resourcegroup:{subscriptionId}/{resourceGroup}
```

Mappings are per org, editable in the hub, versioned.

## Publishing (package publish)

### Target interface

```ts
export interface Target {
  readonly id: string;                      // azure-blob, cloudflare, sharepoint, git, confluence, s3, webhook, teams, email
  readonly configSchema: ZodType;
  publish(ctx: TargetContext, artifacts: Artifact[]): Promise<PublishResult>;
}
```

An artifact is a rendered file (HTML, PNG, SVG, PDF, draw.io, VSDX) with its
view id, version, content type, and freshness stamp. `PublishResult` lists
what was written and where, for the run log.

Triggers: on save, schedule (cron, read on the wall clock in the hub's
`TIME_ZONE`), on demand from the viewer, MCP tool
`vantage_publish`, CI through the API.

Self-refreshing HTML: the standalone file carries the hub URL, set id, and
version. When the hub is reachable and the reader may view the set, the
viewer fetches the current bundle and swaps it in, updating the stamp.
Otherwise it shows the embedded copy and its publish date.

Embeds: `GET /embed/:workspace/:set/:view` serves the viewer in read-only
mode for iframes, with the org's allowed origins: its `frame-ancestors` is
the hub and the origins `EMBED_ORIGINS` lists, so no other site can frame
it. With none listed, only the hub frames it. Sprout's panel at `/beside`
is framed by the apps `MEMBER_ORIGINS` lists, and by nothing else.

Voice walkthroughs are hub only: the standalone and self-refreshing HTML,
embeds, and exports carry no audio and no play control.

SharePoint note: modern pages do not run script from uploaded HTML. The
SharePoint target writes PNG, SVG, and PDF to a library and, for interactive
diagrams, points an embed at a storage account static site or at the hub.

### Index targets (VAN-3084)

An index target keeps an enterprise search index equal to what people may
open in Vantage (`packages/publish/src/index-target.ts`; one file per
index, with fixture tests; `fixtureIndexTarget` holds one in memory).

```ts
export interface IndexTarget {
  readonly id: string;
  readonly configSchema: ZodType;
  register(ctx: TargetContext, schemas: IndexSchema[]): Promise<void>; // resolves once the index is ready
  apply(ctx: TargetContext, changes: IndexChange[]): Promise<IndexResult>; // puts and removals, in order
  syncMembers(ctx: TargetContext, changes: MembersChange[]): Promise<IndexResult>; // people into and out of members groups
  held(ctx: TargetContext, collection: IndexCollection, ids: string[]): Promise<Set<string>>; // which ids the index holds
}
```

- **What is indexed.** One item per Markdown page of a document, per
  decision record, per journal day, and per tracked item, in a workspace in
  service. An archived or deleted workspace yields nothing, and archiving
  one removes each of its items (VAN-3077).
- **An item** carries `title`, `url`, and `iconUrl`, each with that
  semantic label; its text as content (a tracked item's body with its
  comments folded in, never its files); and the filter fields
  `workspace`, `kind`, `state`, `date`, `owner`, and `source` (`vantage`,
  or the system and key a mirror reads it from).
- **Two collections**, whose schemas are data every target registers:
  `documents` (pages, records, journal days) and `work` (tracked items).
  A schema change is registered again before the next push.
- **Access.** Each item's access list comes from its workspace, in the
  identity provider's terms, and never grants anyone Vantage would not
  show it to. A personal workspace grants its owner by their object id,
  kept from each sign-in that carries one (`OIDC_OBJECT_ID_CLAIM`). A team
  workspace whose audience is one identity-provider group (its only
  group, holding its owner and everyone else granted) grants that group.
  Any other team workspace grants its members group: a group the index
  keeps, holding the object id of each person its grants reach (owner,
  people, teams' members, everyone for an org grant). People without an
  object id and disabled people are in no list, and a workspace whose
  list names nobody yields nothing. An org admin's or reader's reach is
  not indexed. Every change to a grant, a team's members, or a person's
  object id or standing queues an access row; the worker brings the
  members group in step from its own record of whom it holds, and when
  the list itself changed, pushes everything in the workspace again.
- **The feed.** Every save (a journal day's too), delete, archive, restore, and mirror switch
  queues a row in the index feed in the same transaction, by trigger; a
  store with no trigger queues with `queueIndex`. The worker's `index`
  job takes the rows in order, builds what the index should hold of each
  thing now, and sends the puts and the removals that make it so, keeping
  a ledger of what the index holds. A push the index refuses keeps its
  rows with a later try, 15 seconds doubling to an hour; nothing is
  dropped. A row for a whole workspace queues a row for each thing in
  it, behind it, so a pass holds at most a batch of things, and a job
  stops taking batches once its two-minute slice is spent and leaves the
  rest to the next job: no push holds a worker for long.
- **Microsoft Graph connectors** (`targets/graph-connector.ts`,
  `graph-connector`): one custom synced connection per collection, the
  app signing in with client credentials (a secret, or a workload
  identity token file). Before the first push it makes each connection,
  sends its schema with the semantic labels, and waits until the
  connection is ready; a schema not ready within the wait is tried again
  on the next push. Each connection has at most 25 calls in flight, and a
  429 or any 5xx waits as told, or longer each time, and tries again. A
  members group is an external group in each connection, named
  `ws<workspace id>`. It finds a person's object id by email
  (`objectIds`), by `mail` or `userPrincipalName`, keeping only a match
  of exactly one user.
- **The nightly pass** (`INDEX_RECONCILE_CRON`, the `index-reconcile`
  job, queued in every minute the cron names; `vantage_index` with
  `run` and `vantage-hub index-reconcile` start it now) first asks the
  index for the object id of each active person with none, by email,
  and keeps a match nobody else holds. It works out every id the index
  should hold, compares it with the ledger, and asks the index which of
  the ledger's ids it holds (`held`); an id it gives no answer for,
  even a refusal of that one id, is unknown, asked again next pass, and
  never fails the pass. Only a failed sign-in or a connection that is
  gone ends it. Each thing
  missing, gone, or lost gets a feed row. Every
  members group is sent whole again, and a changed access list pushes
  its workspace again. Each collection's three counts (vantage, ledger,
  held) are kept in `index_parity` once its check ends. The `held`
  questions are most of a pass's time, so a job asks them for its
  two-minute slice, then queues an `index-reconcile` job that carries
  where the check stands and goes on from there; the command in a
  terminal asks them all in one run.
- **Watched.** `vantage.index.lag`, `vantage.index.waiting`,
  `vantage.index.pushes`, and `vantage.index.items`, while an index is
  kept.

## The hub (package hub)

### Surfaces

- **Web**: the viewer across every set the reader may see, the picker across
  workspaces, search, the steer panel, comments, versions and diff,
  publications, connectors, mappings, workspace administration.
- **API**: REST under `/api/v1`, OpenAPI published at `/api/v1/openapi.json`, to people who are signed in, and readable at `/api`. Everything the web does. `GET /api/v1/guide` answers the authoring guide, so a writer over HTTP reads the same language agents get from `vantage_guide`.
- **MCP**: `/mcp` streamable HTTP with OAuth. The local tools plus workspace
  tools: list, read, save, edit, render, explore, history, diff, comments,
  people to mention, mentions, reactions, publish, search, connectors
  status. Edit applies a list of set, add, and
  remove operations by path to one version and saves once; the API has it
  as `POST .../documents/:doc/edits`.
- **Embed**: read-only viewer for iframes.
- **Connectors**: `GET /api/v1/connector/me` and `/connector/:id` return a
  connector's settings to its own client, and `POST /connector/:id/batches`
  takes its batch; `GET` and `PUT /connector/:id/kept` read and replace
  what the connector keeps between runs. The client presents an app-only access token from the
  issuer for the hub's audience carrying the connector app role
  (`CONNECTOR_ROLE`, default `Vantage.Connector`); the hub matches the
  token's client id (`azp`, `appid`) to the connector's.

### Tenancy and access

- Organization: one per deployment in phase 1; the schema carries `org_id`
  everywhere so a second org is a row, not a migration.
- Teams: from identity provider groups or managed in the hub.
- Workspaces: personal (one per person, created on first sign-in) and team.
  `TEAM_WORKSPACES=granted` keeps team workspaces to admins and the people
  an admin lets, so a hub for a whole organization does not sprawl. The
  Spaces panel offers a new team workspace to the people who may make one.
- Grants on a workspace: viewer or author, to a person, a team, or the org.
- Narrowing retires (VAN-2033 points 8 and 10). Nothing narrows a single
  thing to named readers any more: what few may read sits in an area of
  its space, and `vantage_access` `restrict` and `open` answer with how to
  make one and move the thing in. The hub's migration step moves each
  narrowing it kept once (`packages/hub/src/access/retire.ts`): one whose
  readers are everyone who reads its space is lifted where it stands; any
  other goes to the area of its space that clears exactly its readers,
  made under the next free name of the estate's list when there is none,
  each reader at the role the space gives them and the space's owner as
  its steward. A folder's documents and a document move whole, keeping
  their folder path; a page or a section becomes a document of its own
  in the area, and its old place reads as a link that only the cleared
  can follow. The space's owner is told once what moved and where. A
  narrowing with nowhere to go (in a person's own space, or a space whose
  names are all taken) stays as it is and is logged, so nobody gains a
  read. Until that read path is removed, what stays reads as before
  (VAN-2012): a folder, document, page, or section restricted to named
  people and teams, among those the workspace lets in. Everyone else
  finds no trace of it: lists, search, counts, the outline, embeds, the
  viewer, the text verbs, exports, publications, and the index outside the
  hub leave it out. A page kept from a reader goes with the views that show
  it; a section is cut from its page, heading and all. The cut lives in
  `packages/hub/src/access/narrow.ts`, and every way a page leaves the hub
  reads through it. A reader with part of a document kept from them gets a
  viewer bundle drawn for them (`web/narrowed-bundle.ts`). A save keeps
  what its writer cannot see: a page with sections kept from them is
  theirs to read, not to change, and where a page is kept from them the
  document's text holds too. A whole-workspace export carries every thing,
  so it is refused to a reader from whom any part is kept. Restrictions
  are rows in `restrictions`, judged on every read by `document_hidden` in
  SQL and `hiddenIn` in code.
- Sensitive marks and the save guard (VAN-2012). A workspace, folder,
  document, page, or section can be marked sensitive: no bundle (VAN-3049)
  shows it, and a bundle reader sees a marked section as withheld. A
  workspace names its sensitive patterns (words, regular expressions, or
  the shapes `@ip`, `@email`, `@host`, `@secret`) in its settings; a save
  that adds a matching line is held in `held_versions`, and bundle readers
  keep the version before it until a steward passes it. `vantage_access`
  and `GET`/`POST /api/v1/workspaces/:workspace/access` show, mark,
  unmark, set patterns, and pass.
- Bundles (VAN-3049). A bundle shares chosen things with people outside
  their workspaces. It is a thing (VAN-3045) with a slug, a name, a
  description for people, a summary for agents, stewards, an audience
  (people, teams, scopes, the organization, or the public), and members:
  workspaces, folders, documents, pages, other bundles, and item queries
  that name their kinds (VAN-3042). Only an author of a member's workspace
  adds it; only a steward of another bundle nests it; a bundle never holds
  itself. A reader the audience names reads each member live, through the
  same verbs, links, and pages, by the bundle door
  (`packages/hub/src/bundles/door.ts`): it opens a document's workspace to
  read that document only, at its last passed version. A workspace's
  lists, records, comments, and other items stay closed. A page member
  keeps the document's other pages from its reader, a marked thing never
  shows, and a marked section shows as withheld. An item a query member
  matches, as the steward who added it sees it, reads read only. Taking a
  reader out of the audience closes the door at once. A steward publishes
  an edition, which freezes each document at the version its readers read
  then; `GET /api/v1/bundles/:bundle/archive` (with `?edition=`) answers a
  zip of every document as its caller reads it. The Library lists the
  bundles a person reads or stewards, and those marked `listed` or open to
  the organization, which anyone may browse and ask to read; the stewards
  hear each ask. A person who joins finds the members in search; a
  follower hears, once a burst of saves settles, that a member changed,
  and of a new edition. The root outline names every bundle an agent
  reads, with its summary. `vantage_bundle`, `GET /api/v1/bundles`, and
  `GET`/`POST /api/v1/bundles/:bundle` list, show, save, add, remove,
  delete, publish an edition, export, join, ask, follow, and leave; each
  bundle has a page at `/bundles/:bundle`, and `vantage bundle <act>
  <bundle>` runs the same acts from a shell.
- Public sites (VAN-3089): a bundle whose audience names `public`
  reaches the public only as a static site, a publication with format
  `site`. Each send passes the site checks first and ships nothing when
  one finds anything. Each send keeps a manifest: every file it sent, by
  hash, and each document as drawn, by the hash of what it was drawn
  from, so the next send draws only what changed and sends the whole
  site; the destination takes only the files it lacks, and the send
  takes effect at once. The site carries each document's page as text
  too, at the page's own address with `.md`: a page of words as Markdown,
  a picture as its boxes and relations, a deck as its slides, and
  `llms.txt` at the root lists them all by workspace with a summary each.
  The text is written from the drawing the page shows, so it holds
  nothing the page does not, its links open other texts of the site or
  read as words, and it passes the same checks. A steward acts on the site through the same
  verb, from the bundle's page, `vantage_bundle`, or `vantage bundle`:
  `site` shows each site, its sends, and its holds; `pull` takes a
  workspace, a document, or a page off every site at once and holds it
  off through every later send until `release`; `dark` replaces one site
  with a page that says it is down and stops its sends; `back` sends an
  earlier send again, less what is held, and lights a dark site. Each
  act is audited.
- Scopes (VAN-3017): the organization's tree of owners. A scope has one
  parent, a kind in the estate's own word (organization, division,
  department, team, program), a steward, and facets. The hub never invents
  levels; it only follows parents. A workspace names one owner scope, and
  one with none belongs to the whole estate. Where the tree comes from is
  the organization's setting: `source: hub`, where an admin keeps it, or
  `source: catalog`, where the catalog connector it names
  (`workspace/connector`) reads the organization's kinds (by default
  organization, department, team, and program), each one's parent by its
  containment relation, its steward by the relation the setting names per
  kind, and its facets from one field. Each run that stores what the
  connector read refills the hub's copy, and the hub refuses edits to it.
  Leaving the catalog keeps the copy for authors to keep. A scope carries
  its profile: the fields the setting names under `profile:` (by default
  `description`), read from its catalog entry or kept on the hub's scopes,
  each optional; one a scope leaves empty shows its nearest ancestor's,
  marked as inherited, save `description`, which says what that one scope
  is and is never inherited. The connector that feeds the tree is served a
  config that keeps those fields and the facets of each scope kind.
  `scopes/<id>` reads one scope with its profile, and
  a workspace's outline and page show its scope's. The tree is text
  at the address `scopes`, read and changed through the five verbs and
  the REST text routes; `GET` and `PUT /api/v1/scopes` and
  `PUT /api/v1/workspaces/:workspace/scope` answer and take the same. The
  tree and its source are an admin's to change; a workspace's scope is its
  owner's. A scope may hand out topics (VAN-3075): `topics:` maps a topic
  name to `{ owner: <scope> }` or `{ workspace: <slug> }`, an optional
  steward, an optional `name:` a person reads ("AI"), and `applies:`, the
  sentence that says when a reader is in the domain. `packages/hub/src/scopes/topics.ts` answers which workspaces
  hold a topic where.
- Governance the hub keeps (VAN-3091, VAN-3092). The chart (scopes,
  parents, groups, programs, facets) comes from the catalog when one is
  connected; the topic hand-offs and each scope's `rules_from` are the
  hub's for any tree source, kept as events in `governance_events` (who,
  when, a batch per act, the batch an undo undid) and folded by
  `packages/hub/src/scopes/governance.ts`; `listScopes` lays them over
  the chart. `catalog.topics` is retired, and the topics a tree held moved
  in as the first batch. A change comes from the Organization room's
  Who sets the rules tab (`/admin/organization?tab=rules`), its API (`/api/v1/governance/domains`, with a dry run
  that makes the change and builds every standard in a transaction it
  then rolls back, answering the lines that move per scope and the
  editions built), or a write of `scopes`. An admin changes any of it, a
  steward their scope and those under it; org readers read it. Undo is a
  new batch that sets each thing the batch touched back.
- Domain lines and house lines (VAN-3092). A line with a topic is a
  domain line and reaches from the scope that handed the topic out, down
  the parents. A line with none is a house line: house lines come down
  `rules_from` where a scope names one, else down the parent; the
  estate's own lines come down the parent always. Scopes build after both
  their parent and their `rules_from`. An edition pins the domains its
  lines reach by (`domains`: topic, handing scope, owner or workspace,
  steward, name, applies), and its text and page group domain lines by
  domain ahead of the house lines, one group per domain. A proposed record states its line's reach in
  words on its page and outline.
- Department homes (VAN-3093). The tree's `homes:` names the kinds of
  scope that get a home; a scope's home binding is a governance event
  (`home`) an admin makes, to a team workspace the scope owns, or the hub
  makes one (`makeHome` in `packages/hub/src/scopes/homes.ts`: a team
  workspace named for the scope, owned by it, its grants synced from the
  tree). A home's front page (`/scopes/<scope>`, `GET
  /api/v1/scopes/<scope>/front`) opens to every signed-in person with the
  scope's domains and their lines, its people (the steward and the people
  of its groups and the groups below), its programs (program kinds below
  it, and the scopes it serves), and its workspaces' names. The standards
  library (`/standards`, `/standards/<scope>`, `GET
  /api/v1/library/standards[/<scope>]`, `packages/hub/src/standards/library.ts`)
  lists every scope and, for one, each line with why it binds and every
  scope it reaches, read through the one standards check.
- Workspace audience, level, and work kind (VAN-2015): a scope names the
  identity groups its people sign in with and the scopes it serves; with
  `access:` in the tree, the hub keeps each team workspace's grants from
  it (the owner's groups author, the nearest scope of each viewer kind
  and the program read, a general workspace opens to the organization,
  a restricted one to its owner alone), on every catalog fill and tree
  change. A grant carries its origin, hand or tree; the sync never
  touches a hand-set one. A workspace carries one level (general,
  internal, restricted; internal when unstated) and may name its work
  kind, both on its line under `workspaces:`; a document never moves to
  a lower level. The workspace's outline opens with its profile: level,
  work kind, and audience.
- Restricted reach and areas (VAN-2023): a restricted workspace opens only
  to its own people. An org admin's and an org reader's reach leave it out,
  and so does a job's agent. An admin reads one only on purpose: the
  `x-vantage-restricted: read` header, or `?restricted=read` on a page,
  from the admin themself and never through an agent. Each such read
  leaves a `restricted.read` audit row, and the owner is not told. A
  Platform admin also opens an area from the Control room (VAN-2039): the
  Spaces room lists every restricted area for them alone, with its space
  or person, steward, who it clears, and what it holds, and a space's page
  lists its own; Open (`/admin/a/:area/open`) holds that area open to their
  browser session, read only, until they sign out, and logs one
  `restricted.read` row a session. No page shows a `restricted.read` row,
  and below a Platform admin no page, list, or count shows an area or an
  act on one. An
  admin turns on a person's restricted area (`PATCH
  /api/v1/admin/users/:user` with `area`, or the person's admin page): a
  restricted workspace the person owns, a part of their personal space
  (VAN-2025). Its kind is `area`, never a team space: it sits under no
  scope, its level never changes, and only the admin's switch archives
  it. Its person sees it as a line of Your space in the Spaces panel, named
  Restricted, shown like the space's other lines only while that space or
  the area is open, and its Overview and settings keep none of a team space's
  setup. It takes no grants and no new owner. It is in no admin list. Nothing in it
  leaves the hub: no guest link, publication, export, or search index. A
  thing leaves it only when its person moves it out in their own session,
  never in a background run. An agent finds the area only by its name.
  Once a run reads it or writes into it, that run writes only in the
  areas it touched and its person's own area (a move of a document or a
  journal passage into one is such a write, and the place it leaves is
  not checked against the mark) until its person clears the mark with a
  reason (`vantage_workspaces` action `unmark`). A run's words carry its
  mark: a journal turn it sends keeps the areas its run touched
  (`journal_turns.areas`), the open read of waiting turns leaves it out,
  and only a read that names the area hands it to the journal job, which
  marks the job's run; a sweep takes on a swept thread's mark the same
  way (`POST /journal/turns/carry`). A turn is always kept, never
  refused for a mark: it takes the mark of its own conversation's run
  (`run`, else the conversation), never the calling agent's. A mark
  binds one conversation, never a host, a device, or an agent (VAN-2042):
  only the run a call names, or its connection's session, holds one, and
  an agent's call that names neither is refused at the area with a
  reason that asks it to name its conversation. The journal plugin names
  its session's run on every call, so its writes meet the same mark. The area keeps its own journal, stored apart. A passage a
  move puts there is cut from every version of the open day, and the hub
  keeps where it sat (`area_passages`), so its person's journal day shows
  it in place as a marked block, to them alone; the rest of what the area
  wrote that day follows the day. The area's own journal opens on its last
  written day. A page marks a restricted block with `::: restricted` and
  `:::`, drawn as a marked block. Its person makes the open copy of a
  document in their area (`POST /api/v1/documents/:id/open-copy`, or the
  document's menu): a new document in their personal space without those
  blocks, by their own hand, never an agent or a background run, audited
  as `document.open-copy`. Journal is the first line of a space's panel
  that keeps one, never under More, marked `today` once today has a page;
  away from their own space, a person still sees its Journal line under
  Your space (VAN-5080).
  Turning the area off archives it whole; turning it on again brings it
  back.
- A space's areas (VAN-2033): a team or program space keeps
  what it protects in an area named for it, never in a twin space. Its
  owner or an org admin adds one (`vantage_workspaces` action `area`, or
  `PUT /api/v1/workspaces/:workspace/areas/:name` with `members`,
  `replace`, and `steward`), and names the people, teams, and sign-in
  groups cleared for it; `GET .../areas` lists them, and `DELETE
  .../areas/:name` takes away an empty one. The name comes from the
  estate's definitions (VAN-2040): Legal and Security to start, and an
  org admin sets its own (`vantage_workspaces` action `areaNames` with
  `definitions`, or `PUT /api/v1/area-names`). A definition says what an
  area of that name is for, the kinds it holds (each a short word and
  what it means), and what it does not hold. The area list, `GET
  .../areas`, and an area's outline show it. A thing stays in its space
  unless it surely must be hidden: every move into an area of a space,
  and every new document or record written straight into one, names one
  of the area's kinds (`as`: on `vantage_write`'s entry, the document
  create body, `?as=` on a record create, a drawing import, or a file
  import), or is refused with the definition, and the audit keeps
  `area.in` with the kind. The app's Create asks for it when the space
  is an area. Only the hub's own one-time acts (a fold, a narrowing
  retired, an undo, a document split into pieces, a whole-space import
  that keeps its ids) carry a thing in with no kind. An area is a workspace of kind `area` with no
  owner, tied to its space (`area_of`), at level `restricted`, named
  `area_name`; its clearance is its grants, and being a member of its
  space clears nobody. An admin's and an org reader's reach leave it out,
  as for any restricted workspace. A cleared person sees it inside its
  space in the Spaces panel, by its name; nobody else sees that it
  exists, and an agent finds it only by name. It holds documents, pages,
  records (by moving their registry in), and items of its space's kinds:
  an item moves in or out with the work verb `area` (the area's name, or
  false for the space), one `relocated` event, keeping its key, its
  history, and its links. Nothing in it leaves by any way out (guest
  link, publication, export, search index), and a run that reads or writes it is
  marked as for a person's own area. Its steward (the person who added
  it, until its owner names another cleared person) is the only one who
  moves a thing out, in their own session, saying why (`why` on
  `vantage_move` and on the verb); the audit keeps `area.out` with who
  and why, and `area.in` with its kind for each move in. The steward clears a run's
  mark. A part in an area shows on its parent outside by its state
  alone, never its key or title; a goal counts such a child and never
  names it (VAN-2035). A space keeps no restricted twin beside it: a
  Platform admin folds one in (`vantage_workspaces` action `fold`, or
  `POST /api/v1/workspaces/:twin/fold` with `into`, `area`, `split`, and
  `dryRun`). The twin's row becomes the area named `area`, so its id, its
  address, and every key, history, and link stay; the documents and
  registries `split` names go into another area of the space first, made
  when there is none, each document under its folder's path. Each area it fills clears
  the people and teams the twin cleared by hand, waiting invites with
  them; a grant the scope tree made, or one to the whole organization,
  never carries into an area. `clears` (`[{ area, members }]`) names who
  an area clears instead. The twin's owner stewards each area the fold
  makes, an area that is there already keeps everyone it cleared, and
  `dryRun` lists who each area would clear and who would not carry. The
  twin leaves the scope tree. The old address answers
  with the area for the cleared and with nothing for anyone else. An
  agent folds only with `dryRun`.
- A space's Everyone area (VAN-2033 point 11): one area is wider than its
  space, for the few things a closed space lets the whole organization
  read. Its owner or an org admin opens it by the same doors (`area`, or
  `PUT .../areas/Everyone`), with no members and no steward: a space has
  at most one, and the estate's definitions never name it. It is an area
  row at level `general`. Its access is grants, so the one workspace
  check decides it as it decides every space: `everyone_area_sync`
  writes a viewer grant for the organization, and an author grant for
  each author of its space and for its owner, and triggers keep them in
  step in the transaction that changes the space's. Nobody grants, hands
  over, or relevels it by hand. A reader outside the space opens the area
  and sees the space's name in the area's (Shop (Everyone)), and
  nothing else of the space: no link to it, no count, no parent. An
  author moves a thing in from a space that is not restricted, by the
  move's usual doors, in their own session and saying why (`message`, or
  `why` on the verb); the audit keeps `area.in` with who, why, and where
  it came from. A thing marked sensitive, or one in a restricted space or
  another area, is refused, and so is marking a thing that is in it. A
  type of work never goes in. A new thing written straight into it asks
  nothing. Any author of the space takes a thing back. It marks no run,
  since it protects nothing, but it is an area still: no guest link,
  publication, export, bundle, or outside search index takes a thing from
  it. An archive, a restore, a delete, or a rename of a space carries its
  areas with it.
- Roles: org admin (everything), org reader, workspace author, workspace
  viewer, and a flag an admin sets on a person: may make team workspaces.
  An org reader (VAN-3081) opens every workspace but another person's own
  as a viewer, and changes nothing there (VAN-3203); the Spaces panel lists
  the ones beyond their own grants under Across the org: what their own grants give them stays as it was, and
  the role adds viewer everywhere else. An org admin grants the role and
  takes it away (`PATCH /api/v1/admin/users/:user` with `reader`, or
  Make org reader on the person's admin page). Every token of a reader's
  carries the role, and a token never holds more than its maker, so it
  never reaches past viewer where only the role lets them in. An
  admin's or reader's wider reach opens a place a read names (a space, a
  scope, a kind, an item); a read that names none, and every view of a
  person's own work, holds what a person without it would see (VAN-3132).
- The window never scrolls (VAN-5017). The shell is the window's size, and a
  page scrolls inside it, so the rail, the Spaces panel, and the dock stay
  whole at any depth of the page.
- The hub's pages share one shell (VAN-5010, VAN-5017, VAN-5044, VAN-5075):
  a narrow rail in three parts above the person's face. The top keeps
  Today and Inbox pinned, and Orchestrate (`/orchestrate`, VAN-3180),
  Goals (`/goals`, VAN-5054), and Library scroll under them, fading where more waits. The middle pins two large
  buttons: Spaces, which shows and hides the Spaces panel (lit while it
  shows; `[` does the same), and Sprout, which opens and shuts the dock
  (VAN-5042) and wears Sprout's working face while the dock is shut. The
  bottom is Recent: the work items, records, and documents the person
  opened, newest first, as small tiles that name the thing on hover.
  Opening one again moves it to the top; it is never kept twice. The hub
  keeps the last 30 per person (`recent_visits`), reads them through the
  spaces the person may open now, and keeps no visit made while viewing
  as someone else. A rail label's popup opens after 300 ms. Orchestrate and Goals
  show once they apply to the person (VAN-5066 point 2): Orchestrate once
  they own or hold an item, lead a program, or an agent works for them,
  Goals once a goal they may see is set this year;
  each person, or an admin for everyone, may show one always or hide it
  (`rail.orchestrate`, `rail.goals`), and the place the
  person is on always shows. There is no Agents place (VANW-1516): the
  agents' day is Today's runs under Orchestrate's At work now, and the list of agents is
  under Settings. Nothing floats over the content; beside it the Spaces panel, a flat list: the
  person's own space (with no star: it always sits first), Starred, then,
  under a rule and an All spaces heading (VAN-5034), one heading per scope that owns a
  space they see, the organization first and the rest A to Z, never
  nested. A heading is the scope's team space, the space it owns that
  bears its name, and opens its Overview. A space serving a program sits
  under the nearest scope above the program; a space no scope owns sits
  under the organization; a mirror follows its sister. Each person hides
  any space from the panel (`spaces.hidden`); a mirror they hold no item
  in and were not granted by name starts hidden; hidden spaces wait under Show hidden at the foot,
  and search, the palette, and links still find them. The open space shows its Journal first when it keeps one, then its Overview; one Work line, its
  whole work list, with no count, since the list's own head says what it holds (VAN-5073); a starred document names
  its space only when the names differ; its Goals (one line
  for every kind built on goal, which leaves the Work line, to the
  Goals place cut to the space, so there is one Goals page); its Records, its Standard, its Docs (one line to the space's
  documents in the Library), and its other parts under More, each with its count
  (items, records, the standard's edition, documents) from one count the
  pages share. A person's own space orders them Journal, Overview,
  Work, Goals, Docs, Records, Orchestrate, and hides a registry that
  holds nothing yet unless the page is on it. The panel folds from its toggle at the top bar's start or
  with `[`, and the hub keeps that per person (the preferences below); at
  1100px and below it lays over the page. One place is current: a rail
  place, or a row in the panel, never both. The top bar holds the panel's
  toggle, the breadcrumb from the scope path (a key as a key chip), up to
  three page actions, the hub's pulse, the search field that opens the palette, and "+ New"
  that opens create (not on Preferences or Admin). On a narrow screen the breadcrumb
  keeps only the page's name, with a way back to its parent, and the
  search field is its icon. On a phone a bottom bar, the same on every
  page, holds five equal places: Today, Inbox, Orchestrate, Sprout, and
  More. Orchestrate shows by the same rule, and More opens it when the bar
  does not; More opens Goals, Library, Admin for those who open it, and Preferences, then Spaces (the panel as a
  sheet) and New, and is lit on each of them, so every place stays a
  press away.
- The hub's pulse (VAN-5067) sits at the end of the top bar on every page:
  the last hour's agent events in thirty bars, then how many builders are
  at work (Orchestrate's own count), how many Sprout chats are active (a
  turn runs, or it moved in the last five minutes), and how many people
  have the hub open, left out under five. They are totals for the whole
  organization, the same for every reader. It gives way to the page: a
  narrow bar keeps the graph and the first count, and a phone the graph
  alone; with nothing at work it says Quiet. A press opens a card: the
  numbers, today against yesterday by the half hour, what shipped, was
  decided, and was answered today, and the last four things that happened,
  where a thing has a name only for a reader who may open it (VAN-3081).
  Each person may hide it (`bar.pulse`). Its cost does not grow with the
  open pages: each process says who it holds streams for every ten
  seconds, one of them counts for all, and one notice hands the count to
  every stream (`event: hub` on the person's own stream).
- An empty spot says what would be there, how it fills, and one act
  (VAN-5066 point 1): every widget kind, and the Inbox, Orchestrate, its
  Work, Goals, and Library, carries its words in the hub
  (`widgets/empty.ts`), a full record over its keys so a new one cannot
  build without them. The act hands Sprout's open conversation a question
  for the person to send, or their chief of staff when it asks about their
  day or many things at once, or links a page. An empty widget never draws a
  big zero: at zero it says its sentence alone. A read that fails says
  what is missing and that it tries again, in the same words, never the
  error. Platform admins change any spot's words on Hub settings, Empty
  spots (`/api/v1/admin/empty`); they are live at once and audited.
- The palette (Cmd K, `/`, or the search field) answers a typed phrase
  four ways in one box. Its first row asks the person's chief of staff the
  phrase, with `?` as its key; a phrase that starts with `?` or reads as a sentence has
  that row chosen. Then live results, a few each of what the person may
  see, from `/api/v1/palette` (a key matches as it begins, a word
  anywhere in a name or title): Work (items, each with its state mark
  and its state in its kind's words), Records (decision records), Docs
  (documents), Filter (the phrase as a filter on the work list on the page), and Go
  to (spaces, people, and the commands that match: go to a place,
  create, switch the look, fold the panel). Tab turns the chosen result
  into a clause on that list's query: an item narrows it to what sits
  under it, a record to what rests on it, a space to its items, a person
  to what they own. Enter
  with nothing chosen opens the full search, `/search?q=`: everything the
  words find by kind (items, records, documents, people, spaces), each
  kind with its count, narrowed to a space on request; documents and
  records match by name and by their text, with the passage under the
  title. It replaced the home page's `/?q=`, which is sent there.
  A phrase that reads as a query (it names a field, as `state: ready
  space: platform`) takes the words every list bar takes (VAN-3042): the
  palette lists the items it names under how many there are, in the
  kind's name when they share one, and says why when the hub cannot read
  it. Enter opens the chosen item; Cmd Enter opens its card on
  Orchestrate's map, where it starts; and Tab puts the whole query on the list on the
  page. Above Work the palette lists the themes the words name, so a
  theme's work is found in one step (VAN-3180): an epic (by title, short
  name, or key, with its parts shipped of the total), a sprint (running,
  draft, or closed, with its items), and a tag (with how many items carry
  it). A plan opens on Orchestrate (`/orchestrate?tab=plans&at=<key>`), an
  epic on its map, and a tag opens the search for it.
- The Library (`/library`) is one list of every document the person may
  open and the records decided lately: shared documents that changed
  today, then the records accepted lately (newest decision first), then
  the rest, newest first or by name. The person's own pages sit apart in
  one folded line. Across the top,
  the views (Recent, Mine, Diagrams, Pages, Decks) are each a query, and
  the query bar reads the item query's words (VAN-3042) as a document
  has them: `space:`, `kind:` (a form of document, or `record`),
  `owner: me` (what the person made), `is: starred` or `is: shared`,
  `updated:` as the item query reads a date, `sort: key` for by name,
  and plain words its name holds. Any other clause says what the
  Library reads. List or Tiles draws the documents as rows or as tiles
  with their pictures (`look=tiles`). It replaced All
  documents, Starred, and Shared with you (`/?show=all|starred|shared`)
  and each space's Documents tab (`/w/:space?tab=documents`); each old
  address is sent there. Narrowed to a space it is that space's Docs:
  its folders, Download all, and Import. One star serves every kind of
  thing: starred documents sit in the panel's Starred under the starred
  spaces.
- A document opens inside the shell (`/w/:space/:doc`): the Spaces panel
  with the space's Docs line lit, the top bar with the document's star and
  link, and the canvas in the rest of the window with the viewer's tools
  floating over it (the view tabs and list at the top left, the document
  tools at the top right). Every viewer feature stays: edit, comments,
  follow, export, presence, present, and keys. A guest link (`/g/:token`)
  and an embed keep the viewer's own bare page. A deck shows the
  presenter's panel under the slide (its speaker notes, the next slide,
  and the time since it opened, restarted with a click), folded from the
  slide bar, left out in present mode and on a phone. History is a
  timeline of versions; comparing two draws the diff with a legend and a
  summary card: the span, how many versions and authors lie between, what
  changed in the view, and Restore for the older one.
- Create (C anywhere but in a field, "+ New", or the bottom bar): title
  first, then an item of any kind, a record in a registry, a page, or a
  diagram, in any space the person writes in, the open one first. An item
  may be handed to the person's agents as it is made. It writes through
  the items, records, and documents APIs and opens what it made; the full
  diagram editor and Import are one link away.
- A person's preferences follow them to every device: `GET` and `PUT
  /api/v1/me/prefs`, each name with its own shape, an unknown name or a
  value of the wrong shape refused. The first is `spaces.open`; the look
  stays on the account (`/api/v1/me/theme`).
- The Inbox's Updates has four parts, one shown at a time (VAN-3135,
  VAN-5040):
  Shipped, the reader's own items that reached a shipped state (done, or
  a state entered only on proof) in the last two weeks, each with its
  title, its pictures, and a link to the live thing (the address of the
  newest deployment that carried its commits), with nothing to act on;
  Working now, the Floor; Delivered, what their jobs made; and
  Timeline, what the reader and their agents
  and jobs did in the last two weeks, newest first, filtered by who, what
  kind (moves, changes, runs, jobs), and which space. The timeline reads
  a person's events from a kept table (`actor_events`, VAN-3123), then
  the log by position. It opens on the part its address names
  (`?part=delivered&run=<run>`), else Working now when an agent works,
  else Delivered when a delivery is new, else Shipped. On a phone a bar
  above the queue reaches each part in one tap.
- A job run's delivery (VAN-5040) is read, never stored: one function
  (`packages/hub/src/desk/delivery.ts`) folds the run's item events
  (notes, measures, moves, files, items filed), the pages it made or
  wrote (one act per page per run), its
  moves and ticks, and its report into things one tap away and plain
  words ("2 notes, a measure"). Delivered lists each run's delivery
  newest first, grouped by day, each a fold; a kind with more than three
  things folds again under its count. A delivery is new until its person
  opens it (`delivery_looks`, `POST /api/v1/desk/deliveries/:run/look`)
  or marks every run seen. Undo takes back the whole run as the person's
  own act: `GET .../undo` says what it would take back, `POST` does it
  (every change the run made on items, and each move that can go back;
  notes and pages stay). The Timeline shows the run as one line that
  opens its delivery and leaves out the run's own events and acts. The
  run's one notice opens it, and the hub tells the person's open pages at
  once. A run that made nothing is not listed and tells nobody. The
  page a run gave an item as its showcase is no delivery (VAN-3143): it
  is read in the showcases list and removed on its item, so a run that
  made only that is not listed and tells nobody, unless it failed. A
  workspace job's run (no person) is its workspace's admins' (VAN-5040
  point 8): its owner and the org admins each read it in Delivered with
  the workspace's name, each get its notice, and any of them may undo
  it in their own name; other members do not see it. A personal job's
  run stays its person's alone.
- A person says what is wrong with their own shipped work (VAN-3135),
  from its row in Shipped or from its page: one row for each problem,
  each a choice (it does not work, it is not what I asked for, it looks
  wrong, something else), a comment, and any number of files, a photo
  taken on the phone among them. Before the send the form says what it
  will do, in the hub's words (`GET /api/v1/desk/feedback/:item`): one
  problem reopens the item by the move back into the work its kind opens
  to the person, with the row as the move's note; several, or one on an
  item the person may not reopen, each become a new item of its kind that
  came from it, handed to the agents it was handed to. The form says
  whether a run starts at once (a routine on a hand-off to that agent) or
  the work waits in the agents' queue. The send (`POST`, multipart, with
  an Idempotency-Key) writes through the item verbs. Shipped work needs
  no press to accept: a person with nothing to say sends nothing.
- What jobs did for a person shows in Delivered and the timeline
  (VAN-5022, VAN-5040): each job run (how it ended, what it made, and
  Ask), the runs since they last looked marked new with Mark seen, and
  each move a job made for them with Undo and Dismiss, in its run's
  delivery, or in the timeline when no delivery holds it. Each job run
  has its own page at `/runs/<run>`, also when the runtime never started
  it: its state in the one set of words every page uses
  (`packages/hub/src/jobs/run-state.ts`), why it waits, its times, cost,
  what it made, and its report, runtime, and log. Today's agents list
  opens it. A job's run that makes a document,
  writes a journal day, or moves a document to another workspace leaves
  an act (`job_acts`, `packages/hub/src/desk/acts.ts`), found by the
  run's fire. A run that ticks lines of an item's Done when leaves one
  act for each item on the item owner's Desk (VAN-3129), and one that drops
  a task leaves one with the drop's note, kept in the same write and closed
  when the task comes back, whoever brings it. Undo moves the
  thing back as the person's own act (`POST
  /api/v1/desk/acts/:act/undo`), or opens the run's ticks on the item
  again and takes back the finish the hub made in the same write, or puts
  the dropped task back where it stood; Dismiss keeps it and clears it
  (`.../dismiss`); one left alone stays and counts as accepted. The admin
  Jobs page shows, per template, the share of moves people undid, and
  the hub counts each act and what became of it (`vantage.job.acts`, by
  template and outcome). Ask on a run opens Sprout seeded with the run:
  how it ended, what it made and moved, and what the person undid, so
  they correct it as themselves (VAN-5039).
- The Inbox (`/inbox`, VAN-5044) holds only what asks the person for
  something, from the one fold of who moves next (ORC-4026 point 6): by
  what they must do, Approve, Answer, Do, and Decide, each lane under its
  colored diamond, beside the open row's card. A row leads with what to
  do, then what it is about. When three or more items ask one question
  with the same choices they are one row, and its card answers each by its
  own buttons or all at once; the count stays the items'
  (`desk/stack.ts`). What the person may start, and what they own that
  someone else moves next, is work, not an ask, and lives in
  Orchestrate's Work tab. Started work, a request, a follow-up, a question, and
  an approval are rows, never parts of their own. Its tabs are Needs you,
  Upkeep, Updates, Your requests, and Snoozed, each with its count; an
  admin also has Admin.
  Upkeep (what the hub found to
  tidy: shipped and unclosed, runs that stopped,
  what Vantage noticed, and due soon) shows as
  one batch per kind, each a sentence that counts it, its keys, each of
  which opens its own card with its own acts (a run that stopped offers
  Start it again there, VANW-1516), and one act that
  clears every row of it in one call (`POST /api/v1/desk/upkeep/:form`:
  start, close, give back, dismiss, or snooze), and
  never counts toward the asks or the page title, nor toward the badge
  unless the person chose a badge that counts it (`badge.counts`). Updates
  holds the week's notices, the mentions that ask nothing, and the parts
  below. Admin (VAN-5048) holds the Control room's Needs an admin, one ask
  per kind (every token that never expires is one ask), each with the
  room that fixes it and a line saying what that act opens. Asks are read
  live from the hub, so one leaves on its own once its cause is gone; a
  connector that waits on approval stays in Approve. The asks also lead
  Needs you, and their count is the tab's own, apart from the badge. Each person keeps how it shows (`inbox.view`): the list beside the
  card, the card alone (Focus, the list under it), or the list alone, where
  a row opens as Focus for that visit; with too little room every view is
  Focus, so a phone opens on the card. An old Desk address (`/?tab=<lane>`,
  `/?tab=check`, `/?tab=mentioned`, `/?open=`) opens the Inbox tab that
  holds it now.
- Home is Today (`/`, VAN-5044, VAN-5057): one line, then the widgets
  the person keeps (VAN-5058). The line is the date in the display face
  and the counts that matter, each a link: what waits on them opens the
  asks; what shipped today, the goals behind pace, the agents that stopped,
  and the programs that need a look open their widgets, or their pages
  while a widget is hidden. On a page wide enough for it, the line sits in
  the top bar in place of the breadcrumb, so the day starts right under
  the bar.
  The hub places each widget by its kind and size; the page has three
  places. Across the top, the day at its large size (VAN-5052, VAN-5056):
  a ribbon of the day on one elastic axis that fills its width. The hours
  that held something, the hour now, and an hour to come with a meeting
  or an entry share the width. A stretch with nothing in it, gone or
  still to come, folds to a hatched sliver, or into the cap at its end of
  the day, and a press opens it. Now splits its hour: what is left of it
  is a short lead, and the next hour opens as that lead runs out, so the
  room ahead of now stays about the same. Early in the day, when
  the hours lived cannot fill the width, the room goes first to the folded
  hours before now that held something, the night's among them, nearest
  first, and only what they leave to the empty hours ahead. Both fold
  again as the day fills. The ribbon
  scrolls sideways, opening on now, only when the hours that held
  something cannot fit at their least width. Over it, on today, one line says Now (the meeting on,
  with Join, or how the calendar shows the person, such as out of
  office), Next with how soon it starts, and the meeting that just ended
  with its transcript; a second line says what came since the person
  last looked (the hub keeps when each person last looked at their day,
  and a look after 30 minutes away starts a new since), each part a
  link that opens its mark. Under it, a Calendar lane: a strip of each
  entry that is no meeting, drawn as it shows the person's time (out of
  office hatched, busy solid, tentative an outline), over a block for
  each meeting or Teams call at its length, naming the app it is joined
  on with Join while it is on or about to start. Each block leads with
  the faces of who it is with, never the person, whose calendar it is:
  up to three as room allows with a count of the rest. A block with
  room says its title beside them; a shorter one shows only the faces,
  with the full title on hover; an hour still to come that holds a meeting is as wide as a
  lived hour. A Comms lane
  (VAN-5056): each mail and each Teams message from a real person that
  came as a mark above a line and each one sent below it. A Teams chat is
  a speech bubble and a post in a channel of a team the person is in, a
  shared one among them, a bubble with #; a run of one conversation's
  messages, each within 20 minutes of the last, is one mark that opens a
  card with its messages, read live from Teams as the person and never
  kept, and Open in Teams. A post by a bot, an app, a Workflow, or a card
  with no words is no person's, kept in the copy but hidden by default. A
  mail's mark: a
  colleague's photo (their initials when they have none) when the
  directory names the sender a person, a bell when it names an inside
  mailbox that is no person, a ring when it came from a domain the
  organization does not own, and a dot when the directory cannot say; a
  mark the organization's domains and directory cannot back is left off,
  never guessed. A small dot when sorted into
  Other, an amber halo from the person's manager, a red corner when
  marked important, struck through when deleted or archived since, and
  an arc from a reply to the mail it answers, with how long the answer
  took. A mail a real person wrote to them trails a dashed line to now
  until they reply, archive it, or delete it. The lane is as tall as its
  busiest moment. A Calls lane, for a person who answers or runs a call
  queue the estate's catalog holds (`DAY_CALLS`): their own phone on
  top, each call as long as the talk, and under it what the team owes,
  each missed call with a line until someone reaches the caller, for four
  days at most. One who runs queues has a line for each: a tick for each
  call, a ring for each one missed, and the stretch where calls rang no
  one. It names a gap in cover, never a person, and it ranks nobody.
  Where the catalog knows no name for a number, the person says who it
  was, through the catalog's own action. A Work lane: each ask as a
  line as long as it sat, from when it came to when the person settled it
  (approved, declined, or answered), in from the left edge when it came
  before, still open to now while it waits, with the agents that wait
  behind it and the work a yes started; and each item closed as a pin,
  green for the person's own and grey for their agents'. A Made for you
  lane: one mark for each page, its versions as ticks that end in the
  newest: the person's journal; each
  delivery of a job that ran for them or for a space they are an admin
  of, which opens what it made and names the space a page
  is for (VAN-5071), hollow when made by hand; each showcase on an item
  they own; a job that did not run, in red; and what is due next. A dot
  marks one not opened yet. The journal
  job's runs are never deliveries: the journal's marks are what they did.
  Pins of one kind that crowd each other, closes among them, fold into
  one with their count, at their own time, and its card lists each. An Agents lane of each piece of work the person's agents did, named by
  the work, tall where an agent worked and thin where it was only open, with how it
  ended, three rows at most with what needs the person first, the chats with no
  item as one small line, and the job runs as one strip of ticks. No lane
  or card of the timeline shows what a thing cost. It is the one lane of runs (VAN-5059 point 8, VANW-1517) that
  Builders' open shipped column, an item's runs, and the `runs` widget kind draw too, from one
  layout (`runLane`), one drawer, and one reading of a run's span (`laneRunOf`). Each kind keeps its color, and a
  lane shows only while a source fills it. Each lane's name is one line:
  the name, its count, and a small funnel whose tip says what the lane
  shows in two words and which opens its filter; it takes the accent and
  a dot once the person changed it from the default. Over the lanes is
  one strip: the day's name and counts, then on today what is on now and
  next, the meeting just ended, and what came since the person looked,
  then the key, Full day, and the day's arrows. Comms
  picks mail, Teams chats, and Teams channels, each in and sent; real
  people only (on by default), with a line that counts what it hid today
  by channel and Show them; people outside the organization; channel
  posts from anyone in the person's teams or only those that name them or
  sit in a thread they posted in; Focused mail only; and mail to them
  rather than lists. A Teams source the person's tools cannot read is
  greyed there with why, never an alert over the day. Calendar picks
  meetings, calls, busy blocks, and free time; accepted, tentative, and
  declined; and hiding meetings over 20 people. Work picks asks waiting,
  asks settled, and closes; asks by what they ask; and closes by the
  person's agents. Made for you picks the journal (off by
  default), job reports, and showcases. Calls picks the person's own calls, those a teammate took, and
  the queues they run. Agents picks the busy line, and every run or only those that
  need the person. The picks are one preference that follows the person
  (`day.lanes`), and the day an agent reads follows them too. An arrow by
  each lane's name folds it to one line, and `Slim all` folds every lane
  (VAN-5062 point 12): each kind of mark on one track, marks that crowd
  each other as one with its count, and a thing that needs the person
  never folded into another kind. The queues a person runs fold into
  their Calls line. The folded lanes are a preference that follows the
  person (`day.slim`); every lane starts open. A calendar with no meeting,
  and a lane with nothing in it, is one line by itself. In Work, two asks
  that wait name themselves, and the rest that wait share one line. A lane of a source read
  through the person's tools shows only once a read found that source
  reaches them, which the hub keeps for each person. A mark names itself
  on hover and opens a card over the ribbon at the mark: a meeting's
  people, app, Join, Outlook, and transcript; a mail's marks, the mail
  it answers or its reply, and Outlook; an ask's wait; a made thing's
  link. The full day opens in a view that fills the window, the day as
  one line of nodes over its chapters as cards, whose counts open their
  rows in place. It is read as the person through their tools at the
  gate (VAN-3157) and kept as the hub's copy of their day (VAN-3192):
  the worker reads again each minute a day the person asked for in the
  last half hour, and every ten minutes today for everyone who opened
  Today in the last thirty days, so a page answers from the copy at once, a transcript
  shows soon after Teams posts it, and a rollout keeps it. The copy
  holds what the Timeline shows and the faces it names, two weeks of
  days; a switch turned off drops the organization's copy, and a view
  as the person reads it and writes nothing. On a phone, and at its small size, the day is an instrument:
  how many conversations, the working hours as one strip, and the
  meeting just ended. In the main column, the asks: the Inbox's own rows,
  the one that frees the most as one raised card answered in place (the
  acts that need nothing pressed where they stand, a question in its own
  form), then the queue under it with a filter for each lane, each row
  with its acts and a question's form opened under it (five at the medium
  size, twelve at the large, the rest in the Inbox). The chief of staff
  heads the column beside them (on a phone, right after them). Its card says
  what it is doing and up to three lines of its news, and holds one button
  for the time of day (Start my day, Catch me up, or, from 4 PM, Wrap up my
  day), which sends in one press and keeps what the person was typing, up to
  two questions built from the page's numbers, which only fill the message
  box, and a way into the chat. Under it, the instruments, each a big
  number, one sentence, and a small picture, and at the medium size, Today's
  own, the first four of the list behind the number with the rest a press
  away; at the small size the list opens in place, and opens at first while
  it counts
  something that needs the person:
  the person's journal today, how many subjects and when it was last
  written, each subject opening the day (VAN-5080);
  the agents' runs since yesterday, a failed or stopped one first and in
  red, and one whose session waits for its person as waiting, as the
  day draws it; what their jobs delivered today, newest first, each
  opening what it made, one not yet opened marked new, and More opening
  Delivered in the Inbox (VAN-5071); the year's
  goals, one more than 12 points under its own period's pace (VAN-3159)
  reading behind; upkeep in batches; what shipped today by hour; and
  each program the person stewards, with its health and why. A widget
  that lists goals, items, or programs, on Today, a dashboard, or a
  space's Overview, draws one small row: the row its home draws, folded
  to a card's width, with the item's ring (a program's health dot), its
  key where it is an item, its title as a link, and one word on where it
  stands (a goal's progress, marked behind). The side keeps each instrument, in rank
  order, while it still ends near the asks; one that would run it past
  moves to a row under both columns, so neither column ends in a void,
  and Customize holds that placement still while the person arranges. Past 1500 pixels the asks keep a
  readable width and the instruments take two columns; under 900 they
  flow under the asks in full rows; on a phone the asks come first, then
  the day, then the instruments. Customize hides a widget or
  picks its size among those its kind offers, kept for each person
  (`today.widgets`: what is hidden, each size, and what is shown early); each change saves at
  once, Undo puts back the one before it, and Reset takes the hub's own.
  A kind that does not apply to the person yet (VAN-5066 point 2: agents
  once an agent works for them; upkeep and shipped once they hold work;
  programs once they lead one; goals once one they may see is set) is
  left off and never read; Customize lists it with how it fills, and Show
  anyway keeps it. Customizing takes no row of the page (VAN-5067): its
  controls (More widgets, which lists what is hidden and what does not
  apply yet, then Undo and Reset) sit on the date line beside Done, and
  its one line of help closes for good on that browser. The start page (`start.page`) is Today
  by default, and the Desk for someone who works a service desk
  (VAN-5108); a person may pick the Inbox, Orchestrate, or a program's space,
  which opens when they come from outside the hub. A first visit meets
  Today too, with what applies and each empty spot's words.
- Dashboards sit beside Today (VAN-5058 as VAN-5059 points 5, 11,
  and 12 amend it) in one switcher at the start of its line, which
  says how many there are and opens a list with a box to find one:
  Today first, then the person's own under Mine
  (`/dashboard/<workspace>/<slug>`), then, under From my programs, those of the
  spaces they belong to, each with its space's name, each opening on its
  space's page (`/w/<space>/dashboards/<slug>`); a space's Overview is
  the space's page itself, never a tab here. There is no place for them
  on the rail. A dashboard is a name and widgets in order, each
  with its size; they sit across twelve columns, each as wide as its size
  spans and as tall as what it shows, packed in order so no hole sits
  under a short one, six columns under 1100 pixels and one on a phone.
  A panel (VAN-5072) shows any source as Orrery's grid, a table, a list,
  one number, a gauge, or a chart (line, area, stacked area, bars,
  stacked bars, horizontal bars, pie, donut, heat map), at a width of a
  quarter, a third, a half, two thirds, three quarters, or the whole
  row. Its source is one or more Orrery blueprints sorted and narrowed
  as in Orrery, the trend field of resources picked (each a series), a
  saved Orrery query, a query made in place, an Orrery dataset over a
  time range (ORY-3012), the hub's own numbers, or a note; each Orrery
  source is read as the person (ORY-5021). A panel says in words what
  its own result says, from columns its view names: a caption under a
  number or a table, a number's change beside it, a light or a table
  cell's dot picked by tones the panel names for a column's values (a
  budget's light wins), a target drawn as a dashed line on a chart, and
  what a chart's value means. Every chart colors a value by what it
  means: what the panel says, else what its Orrery field's colors say,
  else a word every chart shares, and a value with no meaning never
  wears green, amber, or red. Every widget takes its own
  title and subtitle. A section heads the widgets under it and folds
  away, the fold kept on the reader's device. A dashboard sets the time
  range its panels read over and offers choices at its top, each the
  resources of one blueprint, that a trend or a list reads; a reader's
  range and choices go in the address, so a link opens it as they saw it.
  Its owner builds a panel in a builder that reads each list as them
  (blueprints, fields, resources, saved queries, datasets) and draws the
  panel as it will read at each change, or writes it as YAML. Every kind
  Today draws can be added, each part of a space's Overview, which shows
  the space it names or, named none, the space whose dashboard holds it,
  and five more that only a dashboard holds. Four
  point at one thing: an item (its state, whose move, its goal's bar, and
  at the medium size its Done when line by line), a program (its health
  and its work), an Orrery saved query (its first 8 or 25 rows, as Orrery
  shows them to the person, and a link that opens it in Orrery), and an
  Orrery self-service action (its section, its last run, and Run). The
  fifth is the list of every Orrery action the person may run, by
  section, six at the medium size and every one at the large. Orrery is
  read and asked through the catalog `for=` the person, never with the
  hub's reach (VAN-5058 point 8). Run opens the action's form in a
  dialog when the hub draws every input (one line, several lines, a
  switch, one value of a fixed list, and up to 50 things to run it on),
  as an approval's act does (VAN-5013); the run is asked in the person's
  name, an action that asks for a check shows what was filled in first,
  and what the run did shows in place with a link to it in Orrery. Any
  other form opens in Orrery. Only a person runs one; an agent's token
  is refused. A thing the person may not open, or that is gone, says so
  in its place. New dashboard, under the switcher's list, names a new one of the
  person's own, and a space's one the person hid shows again from there; the plus on a space's page, for its owner, names one for
  every member. Its owner changes it in
  place (Customize, as on Today): Add a widget (a gallery of every kind,
  built from the catalog), each widget's sizes by its buttons or by
  dragging its corner, arrows and dragging to move it,
  Remove, a new name, and Delete, each change saved at once from the
  version read. An item's page, a goal's, and a program's offer Pin to
  dashboard, onto any dashboard the person changes or a new one; a pin
  never lands on Today. A person's own dashboards live in their personal
  workspace; a space's are its owner's to change, and each member reads
  them, keeps one off their home from its page (`dashboards.hidden`), or
  copies it to their own. A
  dashboard is text at `<workspace>/dashboards/<slug>`, read and changed
  with the five verbs.
- Orchestrate's Work tab (VAN-5044; `/mine` and `/work` open it) is
  every open thing the person works with, in the one work list they
  narrow by views and picked filters (VAN-5073; see Orchestrate, below).
- The Inbox's queue (VAN-5017, VAN-5024) holds what waits on the
  person by what they must do, with tabs and counts, in the order that
  unblocks the most (Approve: approvals from other systems and, for an
  org admin, connectors and publications that wait for approval
  (VAN-2028) first, then
  proposals and moves that wait on their yes; Answer: questions on items
  and mentions that ask them something, each question naming the agent
  that asked it and whether it still works or stopped, and drawn as the
  Markdown its agent wrote: at most 600 characters, the ask in bold with
  its link by name first, a bare address named by the hub for its page and site (VAN-0010); Do: the steps
  only they can do, each a card on the work it blocks and never an item
  of its own (VAN-3188). A step says how the hub can tell it is done,
  and the hub looks by itself when the card is made, opened, and come
  back to, when an event or a save says the thing changed, and on a
  clock as the net, and ends a step it finds done, so nobody is asked whether
  they did what a machine can see; only a step the hub cannot see has
  I did it, and a note if they like. That press ends the step and proves
  nothing: the step names what the agent runs after it (`verify`), and
  the line is met by what that shows. A step that asks its person to
  test, compare, or judge work is refused, and every step has Not needed. They sit
  beside their own tasks, each ended with Done; Decide: proposed
  records and conflicts they rule on; Upkeep: what the hub noticed (an
  insight, shown with what it means, what it saw, and the item it is
  about, and two choices: follow up in that item, or nothing to do with a
  reason), work released and not reported,
  runs that stopped, and what is due). On Today every approval
  comes before every other ask; Today lists the first asks of the queue
  and the first of each group past them, so a group's filter lists its
  own asks. Inside a group, and on
  Today, work in flight comes before new work: an approval another system
  waits on, then an ask on work under way (an agent's question, an item in
  progress), then the rest, then a move that starts an item not yet
  started. Inside each, the row that moves the most work comes first: the
  item and every open item it frees along waits-on links, each by its
  horizon or priority, then the nearest milestone, then the oldest; each
  row says what it frees, and
  Upkeep folds the rows nothing waits on. A review stage draws the
  selected row on why it is here (what it frees, up to the milestone),
  what it changes, and how it got here (the newest agent run that acted on its
  item: its steps, how long it ran, and what it cost, as the run's page
  reads them), with one-key acts (j and k step, a approves, d declines or
  sends back, r goes to the note, Enter opens the page), each the hub's
  own call (a ruling, a settle, a move that accepts the ticked parts of a
  proposal, an answer, a reply); and the Floor of their agents at work,
  each card with Steer (a note on the item) and Stop (letting go of the
  claim). A proposed record's card is its whole case (VANW-1179): the
  ask written from its title, its Context, Decision, Consequences, and
  Alternatives considered, each folded open or shut and kept so on the
  next record, and what it rests on (the records it supersedes,
  inherits, and names, the documents it governs, the links and files in
  its text, and the notes left on it); Accept and Decline with a note
  stay pinned at the foot of the pane while the case scrolls. A record
  that carries an ask (VAN-0024) is answered with its question card in
  place of Accept and Decline. A link on
  any card opens beside the queue, drawn from that page's own model, in
  a third column where there is room and over the card where there is
  not, so the person keeps their place; j and k still move the queue.
  A move from row to row (a click, j, or k) reads only the card it
  opens, never the whole Inbox again, so it answers at once on a busy
  hub; an act that changes the queue reads the page whole.
  Mentions that ask nothing sit under a "Mentions, no reply needed" filter, the
  notices of the week sit under Updates, and
  `/?show=mentions` lands on the Inbox. Every card about an item says who
  is on the other end first (an agent's run that works it or waits on the
  answer, an agent that asked and let go or whose session ended, a
  person, or nobody), what each act will cause before it is pressed (the
  run that holds the item reads it, a routine starts a run, it waits in
  the owner's agents' queue, or nobody reads it, with what would start a
  run), each move the reader may expect and the gate closes, with the
  gate's reason, and what the act did once it lands (VAN-5039). A move's
  line leads with the state the item goes to, and ends with whether it
  comes back to the reader, read from the kind's way on from that state:
  the first later move only people make that names the reader's role, or
  that its release moves it on proof, or that nothing more comes to them.
  A check with no proof says so. A card
  offers every move its line names, and asks for what each move's
  `needs` in the kind wants that the item lacks: a choice label as a
  list, an owner, a scope, a date, a number, a link by key, and a Done
  when list as lines, started from what the body says done is. The act
  sends them with its move in one batch, the list joined to the body it
  was read from, and waits until they are set. A need no card can meet
  (an answered unknown, ticked lines, an alignment) names its fix, and
  its act is never a button: it is a line of where it leads, what it
  still needs, and what the item has already, so no button can only fail
  (VANR-392). Where that act is the one the card would lead with, the
  card leads with the fix: its headline names the step, Sprout's work on
  the item's step comes first, and the part of the page that meets it
  second (VANW-1492). Where a `suggested` event stands on the item (values
  proposed for a move's needs, each with one line of why, the item it may
  repeat, and what it could not tell; it changes nothing and stands until
  the item moves), the card fills its inputs with them and says who
  proposed them, so one press sends them (VANR-391). Suggestions on
  requests that share one need may name one set (VAN-3155): the need and
  the one piece of work they become. The Inbox folds a set of two or more
  into one card, with each request and its pick; the owner may change a
  pick or take a request out, and one press files or links the work once
  and sends each pick through the gate as its own move. A refused pick
  stays on the card with why, and the rest go (VANW-1280). A row lands in
  Approve only when its move is an approval the reader may make.
  Triage is an agent's job, installed per space (VAN-3134). A kind that
  marks its triage moves `job: triage`, as the request does, shows them
  only where the agent is installed, and a person works its items from
  the start state otherwise. In a kind that names no job, an item that
  waits on triage waits on no person's Desk, and no card offers the
  triage move. A move on leads a card, and a move that parks the item
  follows. Send back is only a move to an earlier state. Ask opens
  a Sprout conversation on the card's item, seeded with what the card
  shows; it moves nothing and wakes nothing. A note box on an item's page
  says the same before a note is sent. The card leads with a question in plain words (Do we take
  this on? Approve it?) only where someone asked one or the kind names
  a move that waits on the reader; every other card says what it is,
  and offers no move its row does not name (VAN-3188). Then who asks, the item's own words,
  and a strip of verdicts, each with its key and the line it leads to (to
  Ready, back to its writer, never raised again); a verdict that needs
  values or a note opens them before it sends.
  A new item that is not started names the open item of its kind it may
  repeat: an agent's `suggested` repeat first, else the open item of the
  same kind whose title shares most of its words, with no link between
  them either way. Compare draws the two side by side, the one filed
  first marked and on the left, and only the words one side says marked;
  its three acts keep the first and fold the other in, keep the other
  instead (`POST /items/:item/merge`, which carries the folded item's
  notes and links and closes it as a duplicate), or link them as related,
  so the pair is never offered again (VANR-391). A link a card asks for
  is picked by searching titles, never by typing a key. A
  workspace opens on its Overview (`/w/<slug>`, VAN-5044), a dashboard
  (VAN-5059 point 12) whose parts are widgets of the space: a health word
  and a short story first, with the reasons for the word as chips. Its
  owner sets the word and story (`status` in the space's settings, on
  `PATCH /workspaces/:workspace`); until they do, the word is the health of
  the program read of the program the space serves, else its owner scope,
  and the story says the word, the move to make first, and the week's
  count of what shipped. Then its next moves, in two columns: the moves
  wide, the rest in a column beside them. The moves come from the program
  read and the space's room, ranked by the hub (`web/space-moves.ts`): the
  one to make first as a card with the items it names and its acts, then
  the rest in lanes by color (Unstick, Decide, Tidy in batches), each a
  sentence, the items it names, and its acts, then the ways to start
  something new (file work, shape an epic with Sprout, write a decision,
  hand out the next item, write a doc with Sprout). A space with spaces
  under it lists only its own work's moves: an item belongs to the scope
  it names, else to what its space serves, and the work of a scope under
  it that a space keeps is that space's (`scopeSql` with `own`). It is
  asked for a roadmap only when nothing in its whole tree lines up what
  comes next. A line under the lanes says each one's moves are on its
  own Overview, and names the card that lists them by the title it
  shows (Departments, Programs under it, else Under it). A move's buttons
  say "it" for one and "them" for more. Its
  health still grades the whole tree, and when it reads more than its
  own work its drafted line names what it read ("Drafted from Shop and the 3
  programs under it"). An act opens a page,
  hands the person's chief of staff the words to send, opens a new
  conversation to make something new, files a thing, or
  starts items, each through its own start ask (VAN-3211); a start whose
  items sit in another space asks that space's lead through the
  chief of staff instead. The column beside them starts with its numbers, chosen by
  what the space is, by the items it holds, never only the kinds it
  keeps: one that holds work, or has no areas under it, counts its last two weeks
  (shipped, filed to shipped, epics building, agents at work, filed and
  decided this week; Analytics); one whose work runs in another tracker
  (live copies under it, and no item of its own, whatever kinds it
  keeps) counts that work as it stands across every copy (started, no
  move in 14 days, waiting to start, with no owner), draws the copy with
  the most work started by step, each step by its kind's name and in its
  kind's order, with the share that has not moved, and
  lists the work on its lineup that other spaces hold; one
  that holds no work and has areas under it counts what they finished, the
  roadmap items they closed, the insights they acted on, the decisions
  waiting on the reader, and its goals behind. Then its lineup by
  horizon (Orchestrate); its goals furthest behind, each against its
  own period's pace (VAN-3085, VAN-3159); Decided this week, or lately
  when it decided nothing this week (Records); the scopes under the one
  it serves, worst first, each with its word and why (the program
  read's `#programs`), one with nothing tracked not graded and one no
  space works for saying so; each of the six it shows that a space
  serves names that space's first move and how many more, as that
  space's own Overview ranks them, and opens that Overview; and its library in one line: docs, the
  edition of the standard that binds it, and its records. A space with no program and no scope reads its moves from its
  room alone. Its work by class as four counts, In motion, Incoming, How
  long work takes, the agents on its work since last night, and its
  documents stay widgets any dashboard may add. On a dashboard, a group
  that holds a widget that leads (the moves) draws as these two columns,
  the side one column on a phone.
  The hub lays the Overview out from what the
  space holds (a work kind with no item in it, or goals alone, lay out as no work) until its owner customizes it, as any dashboard; from then
  every member reads the owner's layout, and the owner may give it the
  hub's layout back. Each other dashboard the space owns is a tab beside
  the Overview (`/w/<slug>/dashboards/<dashboard>`), made, changed, and
  removed there by its owner, and the boards by state follow after a
  rule (VAN-3060). Titles wrap and never cut. Its records are one list at `/w/<slug>/records`
  (who rules them under the ruling policy, what waits on the reader first,
  ruled from its row, then each category, each row naming who approved
  it, its owner when the hub never saw it accepted, or who a proposed one
  waits on, never who wrote it (VAN-3022); J and K step through the rows,
  and on a record's page to the next and previous record in that order),
  the standard that binds it is `/w/<slug>/standard` (each line
  with its binding word, record, and the scope it came from, its
  conflicts, exceptions, and editions, and any two editions compared line
  by line), and one exception is
  `/w/<slug>/standard/exceptions/<n>`, which its steward renews or ends.
  An old `?tab=decisions` link leads to the records. Items and records
  read as case files: a record opens with what it decides in a sentence,
  the rule it adds to the standard, and the work it owes with each
  item's state; beside that, a small picture of the records it leans on
  and the boxes and views that use it (a list on a phone), and who rules
  it; then its text with contents beside it that name every section
  (context, decision, consequences, alternatives, cited by, history, and
  comments), and Accept or Decline with a note in a bar at its foot when
  it waits on the reader; an item is one column: its
  title, a track of its kind's states that lead to done with the ones it
  passed filled and the one it stands in ringed (an item parked aside of
  them shows its state instead), a band that says whose move it is with
  every move open to the reader as a button (the first move on the
  primary one, a move back or aside quiet), its facts on one line (owner,
  size, horizon, when it is likely and surely done, its days), then the
  work and its Done when, which the body no longer repeats. Its notes
  (what is open, what was settled and how, and what only informs, then one
  line each for its agents' turns and for its history, with each field
  change old to new), its links, and its properties in groups are folds at
  its foot.
- Favorites (VAN-5012) are the panel's Starred, above the spaces: a person's own, starred in
  the panel and ordered by dragging or Alt with an arrow, and the
  workspaces the organization pins for everyone, each at its position (0
  is first). A favorite stays in the spaces list too. A person cannot
  remove a pin, and hides one only when the organization's `hideable` is
  on. An admin keeps the pins on the admin console, at `/api/v1/favorites`,
  and at the text address `favorites`; a person's own are at
  `/api/v1/me/favorites` and the same address.
- A person's library (the Spaces panel, the Library, search, the API's
  and MCP's workspace lists) holds the workspaces they own or were shared,
  the same for an org admin as for anyone. An admin reaches every other
  workspace from the admin console, and opening one says they are there as
  an admin. The API (`?all=true`) and MCP (`all`) list every workspace
  for an admin who asks; the API's `?all=true` lists every workspace for
  an org reader too, at the role each one gives them.
- Moving a diagram to another workspace: the person must be able to
  delete it where it is and author where it goes (org admins always may).
  It keeps its id, versions, comments, stars, guest links, and
  walkthroughs; its publications follow it; it leaves its folder; the
  workspace icons it names are copied; it is drawn again with the new
  workspace's connectors. A slug the new workspace already holds is
  refused. Both workspaces' activity records the move.
- Deleting a diagram: an author may, as the workspace's delete rule says.
  `makers` (the default) lets the person who made the diagram; `authors`
  lets every author; `owner` lets no one else. The workspace owner and org
  admins always may, and only they change the rule. A delete takes the
  diagram's versions, comments, guest links, publications, and voice
  walkthroughs (their audio too) with it and cannot be undone; the audit log keeps it in the workspace's activity.
- Guest links: signed URL to one set or one view, with expiry, optional
  passcode (six characters or more, typed on the page and never read from
  an address; after 30 wrong ones the link closes), revocation, and an org policy that allows or forbids them:
  `GUEST_LINKS=false` makes none and opens none anywhere on the hub; a
  workspace may also turn them off for itself.
- Sign-in: `SIGN_IN_GROUPS` admits only people in one of the named groups,
  for an issuer that also signs in outsiders (an organization's invited
  guests).
- Publications: with approvals on, as they are unless Hub settings or `PUBLICATION_APPROVAL` says no, a publication runs only once an
  admin approves it, and a change to what it sends or where takes the
  approval back, unless an org admin made the change (VAN-2028). One that carries a stored key waits for an admin
  whatever the setting says, and so does a connector the shared pool runs:
  each makes the hub use its own keys on an address an author typed.
  An admin may stop any publication; a stopped one never
  runs until an admin approves it again. Every run path (manual, MCP,
  on-save, schedule, and the job itself) asks the same rule. Exports by
  hand are not publications and need no approval.
- Connectors: each belongs to one workspace. Its authors add, change, and
  remove it; its readers see it and what it observed; nobody else does. A
  second workspace that wants the same data adds its own connector, which
  may use the same name and the same OAuth app; the two never share an
  observed model. With approvals on, as they are unless Hub settings or `CONNECTOR_APPROVAL` says no, a connector's pushes are
  refused until an admin approves it, and a change to its kind, client, or
  settings takes the approval back, unless an org admin made the change
  (VAN-2028). One that waits is a row on every org admin's Desk, under
  Approve, until it is approved or stopped. An admin may stop any connector.
- Settings has one nav (VAN-5017), the same on every settings and admin
  page: Your account (Your Sprout, General, Notifications, Tokens, and the rest),
  Spaces you own (each space's settings), then Admin for org admins.
  `/settings` lists every page, and on a phone the nav gives way to it.
  - Preferences (`/settings/preferences`, VAN-5044 point 5) opens on
    where the person starts and the pages they open first: Home as four
    cards with a small picture each (Today, the Inbox, Orchestrate, or a
    program's space); the Inbox (shown in the rail or not, always or only
    while something waits, how it opens, and whether its badge counts the
    real asks alone or the upkeep too, each choice with the number it
    would show); Today's widgets, each one switched on or off with the
    sizes its kind offers. Each pick saves at once to the account. Then
    the look (on the account), and
    in the preference store density, the reading width (how wide a page
    of text grows: comfortable, wide, or full), Orchestrate, Goals, and
    Library in the rail (the first two also "once it applies", the
    default) and Starred in
    the Spaces panel, the date form, the clock, the time zone (the hub's,
    the device's, or a named one), the first day of a week, how names
    read in rows, and key hints; and the person's deputy. A person's own
    value wins, then the default an admin set for everyone (`?tier=
    organization`, `/api/v1/admin/prefs`), then the built-in one; each
    row says which applies, with a way back (`DELETE /api/v1/me/prefs/:name`).
    The hub honors each: the shell carries density, the reading width
    (a doc's page and a record's or text page's column follow it), key hints, the date
    form, and the zone, every `<time datetime>` reads in the picked form
    and zone (a date alone stays the day it names), a journal month starts
    on the picked day, a rail place or Starred the person hid leaves the
    frame, a row's person reads as full name, first name, or face, and
    opening the hub from outside it (a bookmark, a typed address) lands
    on the picked start page. How Sprout's chat draws a conversation is
    picked here for everyone, and by each person on Your Sprout.
  - Your Sprout (`/settings/sprout`, VAN-5096), first in the nav where the
    hub runs Sprout, is the one page a person shapes Sprout on: a grid of
    cards (a list on a phone) and a meter of how much their sessions are
    told. About me, How to talk to me, Mail and people, My work, and My
    week are short forms (`packages/hub/src/cards/fields.ts`): switches
    that write a fixed line, words, people, and days. Their answers are the
    `sprout.cards` preference, kept in versions, and the hub writes them
    as words into the person's layer. A card read always is in every
    session; one read only when needed is one line with its address
    (`cards/told.ts`), and a blank one costs nothing. How to talk to me asks
    the person to pick between two answers side by side, with fine tuning
    and a preview. My writing voice is below. In my own words is the
    standing instructions, What each session reads is the whole stack in
    order, and Engine holds the model, the computer, the chat's
    look, and the jobs. What your agent can do lists each tool the person
    holds under where it comes from, in plain words, with their own use; one
    that gives trouble says so with no count, and Tell an admin makes it
    their request (VAN-3225). Tune, at the top of every Sprout
    conversation, opens the page. In a conversation the person is in,
    their agent changes a card when they ask, and a row there says what
    changed, with Undo; no agent writes one anywhere else. An admin sets
    which cards are asked, adds the organization's questions, and sets a
    way of talking for everyone (`/admin/sprout/voice/form`).
  - A writing voice (VAN-5097, `packages/hub/src/voice/`) belongs to a
    person, a team space, or the organization, in versions (`voices`). A
    person's has groups of readers, each with its own words, three dials
    (formal, guarded, humor), examples, and the people in it, and what is
    true for all of them. The hub picks the group for a message from who
    it goes to: a person placed by name first, then a title in the
    company directory, then everyone else, and the most careful reader
    settles a message to several. An agent reads the one it needs at
    `voice/@me/for/<to>`; a held draft names its voice on its card, with
    the others to pick, and a message whose voice was not read goes back
    to its agent. A team's (Space settings, Publishing voice) has a sound,
    what it never does, and a part for docs, blog posts, and news; the
    organization's is on the admin's Writing tab.
    A study reads what the person sent, mail and Teams, as far back as the
    hub is let, with the person's own sign-in and only when they press the
    button. It sorts messages by reader and by how they were written (a
    draft they edited counts most, one that reads like an assistant wrote
    it is left out unless that is most of what they send), asks the model
    once, and leaves suggestions to take, change, or refuse. It keeps
    counts and never a message (`voice_studies`). A team's study reads its
    published pages and what people changed in pages agents wrote. No
    study and no agent changes a voice that says something: a write by an
    agent is a suggestion (`voice_suggestions`). A page or a file is
    brought in the same way.
  - In my own words, on Your Sprout, is
    the person's standing instructions for their own Sprout
    (`sprout.instructions`, at most 40,000 characters to save, and only the first import more, every version kept in `person_pref_versions` with `person.facts`'s (VAN-5081): the person's layer of their stack, which holds what their laptop's agent is told in their own words), and the persona
    their conversations follow when they pick none (`sprout.persona`),
    and their default model (`sprout.model`). The page's Your tools
    section shows the packs the estate's Toolshed says they hold, on
    laptops and in sessions, by pack and ring (`/api/v1/me/packs`); the
    hub keeps no copy and writes nothing to Toolshed (ORC-0080 point 3).
    Those are the person's alone: an organization keeps no default for
    either (`/api/v1/admin/prefs` refuses them), and only the person,
    signed in, sets or clears them (a token, which an agent may hold, is
    refused). The standing instructions ride on no page's frame.
  - The rail's badges: Inbox counts the asks that wait on the reader as the
    Inbox counts them, with upkeep only for a person whose badge counts it
    (`badge.counts`), and Orchestrate the reader's agents at work now, both read
    from the reader's Desk row (see Read models), with the approvals
    other systems hold, as last read, beside it; a page that read the
    queue (Today, the Inbox) hands in the count it read, so nothing is read twice.
  - Notifications (`/settings/notifications`): each kind as one row with
    its channel: Desk and email, Desk only, or off. The `job` row says
    that email there is the opt in to email from the person's jobs.
  - Tokens and connections (`/settings/tokens`): a link to the Agents
    page, which lists what acts for the person and disconnects it,
    tokens (make one and see it once, revoke one), connected apps, how to
    connect an agent, and the sign-in ID. `/account` redirects here.
  - A space's settings (`/settings/spaces/:slug`): its name, scope,
    program, and level, its members and invites (authors), its kinds of
    work, connectors, publications, journal, Authority, and source and
    access. The workspace page's old tabs
    (`?tab=members|connectors|publications|settings`) redirect
    to their section. What happened in a space is a section of the space,
    Activity (`/w/:slug/activity`), one line in the Spaces panel; its old
    links (`?tab=activity`, and `#sp-activity` in the settings) open it.
  - First run: a person meets Today, as everyone does (VAN-5066); a
    space that holds nothing yet opens on what it can hold, each with its
    next move.
- Admin's Control room (`/hub`, VAN-5048, VAN-5075;
  `packages/hub/src/web/admin-pane/`): the one page an admin reads. A
  sentence names the people, the tools, the month's money, and what is
  wrong. Under it, Who has what is the suite's data grid (ORC-5013): each
  person once, on a row of their own (`rows.ts`), with their department,
  when they last used AI, what they spent, what was never reported, and
  their failed calls, then a column for each tool they hold (or space they
  open, or day of the month's money). A tool's cell says one of five
  things: used in 30 days and how many times, held and not used, held with
  nothing that counts its use, failing for them and how often, or missing
  where most of their department has it. A column's name sorts, the
  toolbar's Group puts the rows under departments as the organization's
  tree has them or under every team a person is in, and Columns hides what
  its person does not follow (`control.columns`). A department is where
  the organization's tree puts a person (`departments.ts`); a hub that
  knows none has no such column and judges a missing tool by team. Below it
  stand Needs you, Money (by day, person, space, model, job, and seats),
  Use, What fails, What runs (each part of the hub with one number and a
  tone), and Changed by people with an undo where one stands.
  - It covers who has an agent or could have one, and nobody else
    (`people/counted.ts`, `web/admin-pane/counted.ts`): a name the hub
    knows from an issue tracker's import alone is in no list, total, or
    warning of the page, the API, the text, or the Sprout section. One
    sheet holds those names (`?sheet=names`, `names.ts`) with who each
    looks like, and joins one to its person (`person.join`). Work filed
    under a name stays there until it is joined.
  - A source is called one thing everywhere (`source-names.ts`): the title
    the Toolshed gives its entry, else the person whose own entry it is,
    else the unit it alone stands for, else its id in words. The entry that
    stands for the organization is the organization's own row.
  - The hub answers one model (`model.ts`) and the page narrows it by
    itself (`facts.ts`, which both read): a department, a team, a person, a
    tool, a space, or a ready list (`paths.ts`, `LISTS`) narrows every
    panel, and the address says what is shown. Only another month reads
    again. A person opens a page of their own, and a tool, a source of
    instructions, and a part of the hub each open a sheet, read when it
    opens (`/api/v1/admin/pane/people|tool|source|part/<id>`), with their
    acts.
  - What each agent starts with is read at three depths (VANW-7929).
    Everyone (`/hub?across=reads`): each person with what is wrong, how
    long their instructions are of what an agent may start with, and a
    column for each source; below it each source once, in the order an
    agent reads them, with its tools, its skills, and who should have it
    and does not. One person (`/hub/people/:id`, `person.ts`): what is
    wrong first, then what a chat, their chief of staff, or a builder
    starts with, in no space or in one, by source, by tool with where it
    came from and who took it away, or as words; then how the agent is
    set up, its sign-ins, what acts in their name, their computers' copies,
    and where they can go. One source (`?sheet=source:<id>`, `source.ts`):
    its words, what comes with it, and who has it.
  - The length of a person's own instructions is kept beside them
    (`own_words`), told by a trigger and counted whole once a day, so the
    everyone page reads no words. A length is for every system role. The
    words are for whoever may act on people, a System or a Platform admin
    in their own name, by one door (`openWords`), which writes a line of
    Changes before it reads them (VAN-2038). No page tells anyone that
    an admin can. The page, the API, and the text address all pass that door.
  - A session that starts says which version of each source its computer
    holds (`computer_reads`), so the page names a computer that reads an
    old copy, and asks its open sessions to read again.
  - What each person holds is read from the estate's Toolshed (ORC-0080),
    and what they used from the hub's own counts by day, by person, and by
    act (`sprout_person_counts`) and from what their computers told Tally. A
    Platform admin gives a tool or takes one back there (`POST
    /api/v1/admin/tools`, `packages/hub/src/toolshed/give.ts`), audited,
    with its undo. The Toolshed judges each press: it holds at once, or it
    waits for a second yes among what needs an admin, with its link. A
    person whose teams changed in the directory has their tools moved with
    them; the hub reads each such move, lists it with the changes, and
    tells the Platform admins once (`moves.ts`). The hub keeps no list of
    its own, only how many changes it knows of (`toolshed_reads`), so each
    of its processes reads again after one.
  - Numbers about a person are in the model only for a reader who may see
    them (VAN-3094); anyone else gets the hub's counts together, and the
    page says so. An org reader with no system role opens no part of it,
    unless they look after a team.
  - A scope's steward with no system role opens the same page as their team
    alone (point 8; `open.ts` is the one gate for the page, its text, and
    its sheets, and `team.ts` narrows the model on the hub): the people who
    work in the scopes they lead, and those scopes' spaces. What the reader
    may not see of one person stands in one line for the rest of the team,
    and in no total at all under three people, so a sum never names one.
    Other spaces' money has no name. What runs, what people changed, the
    seats, and every act stay with the system roles. Their admin menu holds
    Records and standards and Organization.
  - Agents read the same page at the text address `hub`, by section.
    `/admin` redirects here, and `/admin?q=` to Workspaces. The pages it
    took in answer 301 to where their answer is now: `/admin/people`,
    `/admin/people-and-agents`, `/admin/people/:id`, `/admin/money`,
    `/admin/spend`, and Sprout's first page, Adoption, and Cost.
- The Hub's rooms, built on what the hub keeps on disk (the version YAML
  with its imports and pins, the rendered pictures of every version kept,
  what connectors observed, voice walkthroughs, and workspace icons,
  summed per diagram, workspace, and owner) and what it records. Each
  room carries Admin's menu (`ADMIN_MENU`): the Control room, then what
  agents get, how it runs, and the organization. Pages that answer one
  question are the tabs of one line, each at an address of its own. Preferences holds
  only the reader's own account and spaces.
  - Workspaces (`/admin/workspaces`): a map of every workspace sized by
    its bytes and colored by kind (team, personal, archived or deleted),
    every workspace in service ranked by bytes with its owner, diagrams,
    views, and the people who can open it, and the archived and deleted
    apart, each with its bytes, including its work items and their
    files. Its search (`?q=`) finds workspaces, people, and diagrams by
    name; `/admin?q=` redirects there.
  - People and agents have no room of their own (VAN-5048 point 4). A
    person's page holds their role, their teams, the other addresses they
    are known by, their deputy, their agents, computers, keys, tools, and
    spaces, and every act on them; where the estate checks its runtime
    grants, whether agents can start in their name. The agents' sheet lists
    every agent that is not disconnected, with its person, what it may do
    alone, and when it last called the hub; one named only by its app's id
    is flagged. An admin renames an agent (`PATCH /api/v1/agents/:agent`)
    and revokes a token or a delegation. Teams are a tab of Organization:
    make a team, and add or remove its members; a team mirrored from a
    sign-in group keeps its members there.
  - Keys and secrets (`/admin/keys`, VAN-5048 point 4): every credential
    the hub holds or gave out, and when each ends. Tokens: each live token
    with its maker, what signs in with it, its reach, its last use, and its
    end, the ones with no end first; an admin sets or clears one token's
    end (`PATCH /api/v1/tokens/:token`), and its maker is told. The hub's
    default end (`/api/v1/admin/token-ends`): a new token a maker gives no
    end takes it, and setting it previews, then dates, every live token
    with no end and tells each maker; a job's tokens may keep no end. An
    app's own sign-in keeps its short life. Secrets and apps: each secret
    with the connectors and publications that name it, the model key's
    state (never its value), and the modules' apps. Guest links: each live
    link with its document, maker, opens, and end, revoked in place. Space
    key codes: the check of the move to space codes (VAN-3144), each space
    still to move with what it will touch, and the move itself.
  - Connectors (`/admin/connectors`, VAN-5048 point 4; the old
    `/admin/flows` opens it). Connectors: every connector as one square,
    colored by its last read (read, failed, waits for approval, never
    read, stopped) and grouped by kind. One opens below the squares: the
    one asked for, else the one that has failed longest. It says since
    when its reads failed and what that stopped, lists its recent reads
    with each error, and offers Open what failed, Read now, and Stop.
    Connectors that wait for approval follow. Drift: every document,
    across the organization, whose boxes disagree with what was read,
    and the hub's links to the catalog (inventory sent, approvals read
    back, diagrams bound). Publications: each with its last send,
    approve or stop each.
  - Data lifecycle (`/admin/data`, VAN-5048 point 4): what the hub keeps
    and for how long, each kind of data with what lets it go (versions
    past each document's count, run history past `HISTORY_DAYS`, Sprout
    conversations past their days, a journal turn's words, archived and
    deleted workspaces, and the audit log, kept for good). Every archived
    or deleted workspace, largest first, with its size, what it holds,
    and its purge date: an archived one has none and offers Restore and
    Delete, which starts its grace; a deleted one offers Restore. The
    cleanup and the purge each say what they would free now before their
    button (`POST /api/v1/admin/retention/run` with `what: cleanup` or
    `purge`; both when absent). Every restore from a backup follows, with
    whether the database held the same rows once loaded.
  - Health (`/admin/health`, VAN-5048 point 4): why the hub is slow or
    failing, and what to do. Four tiles lead, each with its state:
    workers, failed jobs, the search index, and the stores. Below them,
    each lane with its kinds, slots, jobs due, and how long its oldest
    has waited; each worker holding jobs; the leases a worker lost; the
    jobs that ran out of attempts in the window, by kind, with the
    newest error; the index's counts against the database for each
    collection, the changes waiting, and the last pass, with Reindex
    (`POST /api/v1/admin/index/reconcile`); and the database and the
    file store with their growth since the census a week before. The
    load follows: hub time, Needs a look ranked worst first with what
    to do first (five open, the rest folded), the budgets, and every
    list. `/admin/load` redirects here.
  - Changes (`/admin/changes`, VAN-5048 point 4): the organization's audit
    log as sentences by day, people apart from machines. An act by a
    person is one line: who, what, to what, and the agent or token they
    acted through. What machines do (a connector reading in, a
    publication sending, a worker's sweep, and any act from a worker or
    the hub itself) folds into one line per source and hour, with how
    many failed. Filters by who, kind of act, workspace, and day go to
    the address; with no day it shows the last 7 days, 200 acts at most.
    An act whose inverse still holds has Undo, which says what it puts
    back before it runs: an archive or a delete while the workspace is
    off restores it, a reorganization nobody undid moves back, and a
    team member added or removed is taken out or put back. Only the
    newest act on a thing offers one. The Control room's Changed by
    people reads the same log and offers the same Undo.
  - Hub settings (`/admin/settings`, VAN-5048 point 4), by tab.
    Approvals and limits holds the hub's own settings that the
    deployment once fixed: whether connectors and publications wait for
    an admin, how many versions each document keeps, how many days a
    deleted workspace waits for its purge, and what one Sprout turn, and
    one that turns out to be a big job, may cost and how many steps it
    may take.
    The deployment's values are the defaults; what an admin sets wins,
    with no redeploy, and every reader asks the hub, never the
    deployment. Save first shows who the change touches and saves
    nothing: the connectors and publications that stop or start
    sending, by name, the versions the next cleanup would let go, the
    deleted workspaces a new grace leaves on their dates, and the people
    who used Sprout this month with the turns a lower cap would have
    stopped. Only a second press saves, audited with each value before.
    The same settings are YAML at `hub/settings` for an admin's agent,
    with the organization's tiers under `delivery.tiers` (VAN-3171): the
    tiers a delivery path names, test, staging, and production to start.
    A tier a kind's path names cannot be dropped, and a kind is refused
    when its path names a tier the organization does not hold. Each
    catalog binding maps the environment names it reads to tiers once
    (`deployments.tiers` on an `orrery` connector), and each switch store
    binding its labels (`tiers` on an `azure-app-configuration`
    connector); a name that is a tier needs no entry, and a name that
    reaches no tier is listed on the run.
    An apply the catalog records as a deployment reads as one, and who
    approved its run in the catalog meets a gate whose role they hold.
    What only the deployment sets is listed under them, read only.
    Pinned for everyone holds the organization's pins (VAN-5012).
    Notices names who the organization's notices reach while it rolls
    out (VAN-6004). Defaults sets the preferences each
    person starts with until they pick their own. Writing holds how
    work items are written (VAN-3150). `/admin/writing` answers 301 to
    its tab.
  - Money is a panel of the Control room, and three columns beside each
    person (VAN-5048, VAN-5074). With `TALLY_URL` and `TALLY_TOKEN` the hub
    reads the AI gateway's count from Tally (ORC-4016) for every gateway
    key, each a person's by email or an app's; that is Used. Reported is
    what agent runs sent the hub, read live (VAN-3200). The total is Used,
    and what was never reported is the use on days its person reported
    nothing. A chart shows each day as one bar in up to three shades: reported to the
    hub, seen only by what a person's computer sent Tally
    (`/v1/agents/people`), and used with nothing reported, with the month's
    pace under it. The counts are never added: the gateway's is the total,
    and a day where computers sent more than the gateway counted is said in
    a line. Apps' keys sit apart, since no person stands behind them.
    Every limit is one press away (`/admin/money/limits`). The
    same month is cut by person, space, model, and job, and beside them the
    bought seats. A person is matched to a member by email, else by name. A
    gateway or a computer read that fails keeps its last good count and
    says how old it is; with no gateway the page shows what runs reported.
    A month picker reads past months, and the month downloads as CSV
    (`/admin/money.csv?month=`). `/admin/money` and `/admin/spend` answer
    301 to it.
  - Limits (`/admin/money/limits`; `/admin/revisions` opens it). Every
    limit is a row that opens in place to change it: agent spend for the whole house and for each
    person, builder spend in each space, the hub model a person and the
    whole organization may spend, with each person's own line or block,
    and builders at once.
    A space's builder limits are a day and a month
    (`packages/hub/src/tracking/space-budget.ts`). The row opens as a
    table: the first line is what a space with none of its own gets, then
    each space with its normal day, its busiest day, and its month so far,
    then what was spent in no space, which only the company limit holds.
    A run's spend counts on the space of the item it works, else on the
    one space its changed repositories point at. At a space's limit no new
    builder starts there, one at work finishes its step, and both go on
    when the window turns or an admin raises it. The space's settings show
    the same two limits (`#sp-builders`): its owner reads them, an admin
    sets them.
    An admin keeps a monthly cap on every agent in the house and a limit
    on each person's agents together (`PUT /api/v1/admin/limits`, and
    `person` and `house` lines at `budgets`); a run past one stops where
    an agent's own budget stops it: the queue gives no work, a claim is
    refused, and a routine holds back. `spaces` in the same call sets a
    space's day and month, and `*` sets every space's. All are fuses on
    every builder (VAN-3200): read live from each run's own spend reports
    (beside an AI gateway a space's counts none of what ran on a
    subscription), they hold every start once tripped, tell each builder at work once, and
    tell its person in one line with where the cap is raised.
  - Money, by work item (`/admin/money/items?month=`, VAN-5106). One row
    for each item builders worked on in the month: how long they worked,
    how many stretches were long, how often one went on by itself after it
    was cut, and what it spent, the costliest first, or that its runs named
    no price. Work in a restricted
    area is one row together, and names nothing (VAN-2039). Under it are
    the two limits on one stretch, an answer's and a builder's, and each
    opens where it is set (`/admin/sprout/limits`). A price is shown here
    and on the other money pages, to admins; an item, its card, and its
    conversation show how the work went and no price.
  - What jobs cost (`/admin/money?tab=jobs`) reads the same job runs
    the Jobs room meters (VAN-3082), each with its cost, its job
    version, and its model, by day and hour in the estate's zone. A job
    is its template, across every space it is installed in. A bar for
    each day is split by job; a day that cost at least three times a
    usual day, and five dollars more, is a jump, and it names the job
    behind it and one of three causes: a new version whose runs cost
    more, more runs at the usual price, or costlier runs on the same
    version. Runs with no price are one row that says what spend they
    hide. Each job's row shows its runs a day and each run's cost
    against its usual, with a mark where each version first ran, red
    when that version's runs cost more. A job opens its own page
    (`/admin/money/jobs/:template`): every run's cost against its
    versions, its runs each day, the hours it starts in, and its latest
    runs. Whoever acts in the Jobs room changes how it runs there, on
    every space it runs in: what it does, its model, its budget, what
    it adds to its instructions, and a fixed schedule. The month's runs
    download as CSV (`/admin/money/jobs.csv?month=`).
  - A workspace (`/admin/w/:slug`): its bytes and share of the
    deployment, its diagrams as a map, who can do what (each grant
    against open and comment, edit, share, connectors and publications,
    delete under the workspace's delete rule, and set the rule), every
    diagram with its bytes, views, score, versions, comments, and who it
    reaches (move or delete each), its connectors and publications, its
    settings, and its latest versions. Open it, go to its members,
    archive it, delete it, or restore one out of service.
  - A person is a page of the Control room (`/hub/people/:id`;
    `/admin/people/:id`, `/admin/sprout/help/:id`, and
    `/hub?sheet=person:<id>` answer 301 to it), above.
  - Organization (`/admin/organization`, VAN-5048 point 7): the scope
    tree, each row with its steward, the spaces under it, its spend this
    month (agents' priced work and job runs), and its health, filtered to
    All, Needs a look, Programs with no space, or No steward. A scope
    opens beside it: who may open each of its spaces as a grid of people
    and teams by spaces, with View as on each person; its jobs and spend;
    and the findings in its spaces. Its tabs: Teams, Who sets the rules
    (VAN-3091), Move things (VAN-3045: a document to another space or a
    record to another registry, previewed with every source it rewrites
    before it applies, with recent moves and Undo), and Access. Admins
    and org readers read every scope; a steward reads the scopes they
    lead, with no Access tab. `/admin/access` and `/governance` open its
    tabs.
  - Access, in Organization (VAN-2017): people and their rights, teams
    with their members and where each came from, every workspace's
    grants, live tokens and their reach, standing delegations in force
    with their acts, deputies, and a person lookup that answers what one
    person opens, where they rule records, and what they hold.
  - View as (VAN-2019): an org admin signed in through the browser picks
    a person on Access or in a scope's grid in Organization, on the person's admin page, or in the banner's
    switcher, and sees the whole hub as that person: the principal their
    own sign-in would make, so every check runs unchanged. A sealed
    cookie bound to the admin carries it; a token, an agent, and MCP
    never view as anyone. It only reads: writes are refused, reads sent
    as a POST (preview, check) pass, presence beats are dropped, and
    browser telemetry stays the admin's. Every page shows a banner with
    the person, a switcher, and Exit. A start or switch is audited as
    `view_as.start` in the admin's name; request logs carry `viewAsBy`
    and spans `vantage.view_as.by`. Signing out ends the view. Today's
    day and its transcripts read in a view as the person's own visit
    would, through their tools at the gate (VAN-2036), kept apart from the
    person's own reads and changing nothing of theirs; each day viewed is
    audited once a view as `day.read_as`, and each transcript opened as
    `transcript.read_as`, in the admin's name. An admin's look at a
    person (a view, a read in it, a restricted read) names that person in
    `details.about`, and no audit read shows it to them: a space's
    activity, the audit list, Changes, and the hub map leave it out, a
    System Reader included. A restricted read shows on no page at all,
    and an act on a restricted area or a thing in one shows only to a
    Platform admin (VAN-2039).
  - Records and standards (`/admin/records`, VAN-5048 point 7, VAN-2017),
    by tab. Rulers and proposals: governance findings by severity, who
    rules each workspace's records now with its policy, the tree of
    layers with the policy each sets, its lock, and an editor that
    previews who gains and loses before it saves, deputies, proposals
    waiting oldest first, recent policy changes, and the standard's
    settings. Findings: the open insights across the organization, the
    most severe first, then the oldest, each assigned to a person from
    its row, or dismissed with a note by its owner. Standards: each
    scope's published edition, the next one waiting with its problems,
    and every exception, asked ones first. Kinds of work: every kind,
    grouped by the shipped kind it ends at, with its workspace, its
    stages, and the stages it adds, renames, or leaves out, the moves it
    narrows, and the fields it adds against what it builds on, with how
    many changes that is; the kind that moved furthest is listed first. Admins and org readers read the whole organization; a
    steward opens it narrowed to the scopes they lead, with no estate or
    kind layer, policy history, or deputies. `/admin/governance` and
    `/admin/organization?tab=approvals` send here. Access and Rulers
    read the functions the gate and the sign-in use; findings count in
    `vantage.governance.findings` by kind. Agents read the same at
    `governance` (admins only).
- A team space's settings carry its Authority: the ruling policy
  that applies, each field with the layer it comes from, who rules its
  records now, who reads and authors it, and, for its owner or an admin
  under no lock, a form for the workspace's own layer. A person names
  their deputy in their Preferences.
- Observed model: workspace scoped, through the workspace's connectors.

### Identity

- `AUTH_MODE=oidc`: authorization code with PKCE, Entra or any OIDC issuer;
  groups claim to teams; session in a signed, encrypted cookie. The client
  signs in with a secret or with a token file (a workload identity token
  the issuer trusts), for tenants that allow no client secrets.
- `AUTH_MODE=proxy`: trusted headers from the front door
  (`X-Forwarded-User`, `X-Forwarded-Groups`), as Orrery does behind an
  estate's sign-in.
- A browser opening a page never gets JSON. Signed out under OIDC, any
  page sends the reader through sign-in and back to the same address. No
  access, a missing diagram, or a fault shows a short page that says so.
  Scripts, API and MCP clients keep the JSON error.
- Tokens: personal access tokens (act as the person) and automation tokens
  (scoped to a workspace, author or viewer). An automation token made with
  `agent` signs in a new agent acting for the person who made it, so a
  service that works items (claims them, notes them, asks on them) reads as
  that agent and reaches only the workspaces its token names; disconnecting the agent
  ends the token. An automation token names one workspace, a set of
  workspaces (`workspaces`), or every workspace its maker may open
  (workspace `*`; for an org reader, the estate), or, made by an org admin or an org reader, every workspace in the organization as a viewer (workspace `estate`, VAN-3081), which reads at org reader reach only while its maker still reads the estate; each at one role, viewer or author (VAN-2014). In each it
  holds the lower of that role and its maker's own, so it never reaches
  past its maker. A viewer token for more than one workspace is refused
  every method but GET, HEAD, and OPTIONS, so a service such as a cost
  meter follows the change feed across workspaces and writes nothing. A connector has no hub token;
  it signs in with its own OAuth client (Connectors, above). Agents obtain a personal token through device code flow, by
  signing in through the hub (below), or by pasting one. All tokens are hashed at rest, named, listed, revocable. A person
  makes, sees, and revokes their own under Tokens and connections (`/settings/tokens`),
  which also shows the ID their sign-in service gave them.
- The person's menu: their face at the foot of the rail opens one menu
  with their name and email, Preferences (`/settings`), Admin for
  system roles and for whoever looks after a team (a flyout with the Control room and every room, by
  group, so a room is one move away), the Timesheet, Tokens and
  connections, the API, View as for admins, the look (Auto, Light, Dark),
  sign out, and the release the hub runs (VAN-5075). The face is lit on
  any Preferences or Admin page.
- Connecting an agent: the Spaces panel's "Connect an agent" fold shows the
  ways the hub's operators set in `AGENT_SETUP`, one per assistant the
  organization offers: a command to copy (a plugin install for Claude Code)
  or a link to open (the Copilot agent in Teams), or, for Claude Desktop,
  the hub address to paste as a custom connector. With none set it shows
  the MCP address.
- Agents sign in through the hub: the hub is the OAuth authorization
  server for its own `/mcp`, so an MCP client that signs people in (Claude's
  custom connectors) needs no registration at the identity provider. The
  resource metadata at `/.well-known/oauth-protected-resource/mcp` names the
  hub; `/.well-known/oauth-authorization-server` describes it. A client
  registers itself (RFC 7591) as a public client with https or loopback
  redirects; the person approves it on `/oauth/authorize`, behind the hub's
  own sign-in; the client trades the code and its PKCE (S256) verifier at
  `/oauth/token` for a personal access token that lasts an hour and a
  refresh token that rotates on every use and lapses after 30 days unused.
  A refresh token shown by another client revokes the grant.
  A client that cannot send a token in Authorization without turning off
  its own sign-in (a Claude Code plugin's static header) sends it in
  `x-vantage-token`. The hub tries that header first, then Authorization,
  so a token the person set wins, and one the hub refuses still lets the
  client's sign-in through (VAN-2021).
- An agent acts as itself for one person (VAN-2009). The hub keeps an
  agent row: the person it acts for, its name (the client's), the client,
  and the host it runs on. Every device-flow token and every OAuth grant
  names one, and its token carries both the agent and the person. Its
  reach is the person's. The person sees each agent under Tokens and
  connections and disconnects it, which ends its tokens and grants at
  once. A grant made before agents becomes one on its next refresh. A
  person's own token used at `/mcp` (one given to a plugin by hand)
  becomes an agent the first time, named after the token, so every call
  with it is that agent's and its session's key is kept (VAN-3167).
- Issuer tokens: with `OIDC_API_SCOPE`, `/mcp` also takes an access token
  the OIDC issuer signed for the hub with that scope, acting as the person,
  so an agent platform set up by hand to sign people in with the issuer
  (Copilot Studio) needs no Vantage token. A token through a client that
  is neither the hub's own nor a registered module is an agent for the
  person (one per person and client), never the person's own hand.

### Things, addresses, and links (VAN-3045)

- **One identity.** Every thing the hub keeps (a workspace, a document, a
  page, a section, a view, a box, a record, an item, a comment, and later
  a bundle) has a permanent id in one table (`things`), minted when it is
  made, never reused, and carrying no meaning. Workspaces, documents,
  records, items, and comments keep their own rows' ids; database triggers
  keep each one's place (its home and its name there) as its row changes,
  so no write path can forget. A document's parts have no rows of their
  own: every save names its views, boxes, pages (by file), and each page's
  sections (by heading id), and a part keeps its id across saves. A part a
  save drops is gone from then on; one that comes back takes its id again.
  Migrations give existing things their ids, and a backfill after them
  names the parts of every document's head.
- **One alias history.** A rename, a renumber, or a move appends the old
  place to `thing_aliases`, the one alias table for every kind, which
  replaced `decision_aliases`, `document_aliases`, and `view_aliases`.
  A place a thing holds now wins over another thing's alias there. An old
  address is never given to another thing: a new document named like one
  that moved away takes the next free slug, and a move to it is refused.
  The one exception is the number of a record its writer discarded while
  nothing pointed to it (VAN-3023).
- **One resolver.** `identity/resolve.ts` answers any address a thing ever
  had (`ws`, `ws/doc`, `ws/doc/pages/x.md`, `ws/doc#view-or-box`, a page's
  `#heading`, `SHOP-2001`, `adr:<ULID>`, `SHOP-12`, `#comment-<id>`) with
  the thing and where it is now. Citations, the text space, the document
  page, a split view, and the away links of pages all read through it. A
  tool that reads an old address reads the thing where it is now, and its
  answer names that address.
- **Permanent link.** `x/<id>` names any thing by its id alone: a tool
  reads it as the address the thing has now, `/x/<id>` opens its page, and
  `GET /api/v1/x/<id>` and `GET /api/v1/things?address=` answer its id,
  kind, address, permanent link, and every address it held before.
- **Never not found for a thing that exists.** Access follows the thing's
  current place (VAN-2008). A reader who may not open its workspace gets a
  403 that says it exists, in which workspace, and who can grant access
  (the workspace's owner and authors), on every surface that opens a
  workspace, a document, a page, a record, or an item. A deleted thing
  answers 410 with the day it went. Three answer not found, as if nothing
  were there: a thing in a workspace out of service, for everyone, admins
  too (VAN-3077); a thing restricted from the reader, which stays out of
  every answer to them (VAN-2012, today a workspace at the restricted
  level; `hiddenFrom` in `identity/reach.ts` is where a thing that narrows
  its own access answers too); and an id no thing ever had.
- **One link index.** Every link between things sits in one index, kept
  by the target's id: `links` holds what the hub reads from text (a
  document's box `decisions:` and page citations, a record's prose and
  Related, and what a document's pages and decks name in other documents
  of its workspace: a box, a view, a heading, a figure), and the view
  `link_index` reads it with the two link stores of record, an item's
  links (`item_links`) and a record's governs links (`decision_links`). It
  replaced `decision_citations` and `document_links`; the migration
  carries their rows. A link to a part of a document is kept by the
  document's id and the part's name there. A source that is deleted takes
  its links with it; a link to a thing that is deleted waits, as a
  citation that names nothing yet.
- **What a text names.** The same index holds what a text names with no
  link (VANW-267): an item's or a record's key, and a person by their
  whole name. A page, a record, an item, and a journal day each write
  theirs in the save that changes the text, and a name keeps when the text
  first said it, which a page's freshness reads (VAN-3047). The words a text uses are kept
  beside it (`link_words`), so a glossary word is found by its exact
  letters without reading any page again, and a term defined today is
  found in every page written before it. A thing filed, or a person named,
  after a text that says its name is found by the `link-names` job, which
  also reads the texts from before the index held names.
- **What links to a thing.** Every thing shows what links to it: its
  outline (documents, pages, records, items) ends with its permanent
  address (`id: x/<id>`) and `linked from:` with each source the reader
  may open and how it links, and `/api/v1/things` answers the same as
  `linkedFrom`. A source in a workspace the reader cannot open is a
  count, never a name. A page a person reads ends with the same list, by
  title (`GET /api/v1/documents/:id/linked`), read each time it is drawn;
  an item, a record, and a person list the pages and passages that name
  them, and a glossary page lists them under each term. An embed is a link
  to what it shows: the view, the page, the item, or the record. A journal is
  named only to the person it is of.
- **Reorganize at any size, in one act.** A reorganization is a plan of
  many steps, each a thing by any address it had and its new place: a
  record to a number, a category, or a registry in the same scope; a
  document to a workspace, a slug, a folder, or more than one; a folder
  made, renamed, moved under another, or dropped when empty
  (`POST /api/v1/reorganizations`, or `vantage_move` with `plan`). Folder
  makes and moves run first, then documents and records, then drops, so a
  document names its folder as the plan leaves the folders. A dry run reports every move, every
  source it rewrites, every source the mover cannot write, and the
  inverse plan. Applied, it moves every thing (records in one
  transaction under their registries' locks), rewrites every link the
  index knows once per source (a page that cites ten moved records and
  names a renamed document saves one version), keeps every old address as
  an alias, writes one audit entry (`reorganize`) for the act, and keeps
  the plan, its inverse, and its report (`reorganizations`). Each thing it
  rewrote keeps its own new version or revision. It undoes by applying its
  inverse as an act of its own, which the first names, and drops each
  folder the plan made. An agent drafts and dry-runs a plan; a person
  applies and undoes it. A plan that only files documents and moves
  folders changes no address, so an agent applies it too. A record that
  would move to another scope is a promotion (VAN-3073) and moves alone.
  A page names only documents of its own workspace, so one that names a
  document the plan moves to another workspace is reported, not
  rewritten; the moved one's old address still resolves for tools and
  links. The move of one record (`vantage_decision_move`) and of one
  document (`vantage_move`) use the same moves and rewrites.
- **Identity travels.** A whole workspace's export carries, under `_hub/`,
  the identity manifest (`identity.json`): every thing in the workspace
  with its id, kind, place, and every place it held before, each place
  written against what travels with it (the workspace, a thing in the
  export, a registry or a kind by prefix, or another workspace by id and
  slug). Beside it: each registry and each record, as its text form
  (`records/SHOP/SHOP-2001.md`) and as its row with its revisions and what
  it governs (`.json`, which the import reads); each item of every kind the
  workspace defines, with its whole event log, its bodies, and its files
  (`items/REQ/REQ-1.json`); the comments on its documents and records; and
  the people those rows name, by email (`people.json`). An import into
  another hub keeps every id: a document is made with its exported id, its
  parts wait in place as gone things that its first save names back with
  their ids; a registry keeps its prefix (and its id when free), a record
  its id, number, and category; an item its id, key, and number, its
  events appended as they were (id, time, actor) through the store's
  `restore`, which folds them with the one fold and writes the state once,
  telling neither the broker nor the routines, since history arriving is no
  change; a comment its id. Then every old place is put back as an alias of
  the same id. A person is named by the user here with the same email, or
  by no one. A thing whose id this hub already gives to another thing, a
  registry prefix another workspace holds, or a key another item holds is
  refused with a line that says why; a document whose id is taken comes in
  as a copy with an id of its own, and its result says so. An import into
  the workspace it came from finds each thing already there.

### Documents and versions

- A set is a document: YAML text, imports, attachments (the pictures,
  icon files, and Markdown pages the YAML names, and the pictures those
  pages embed, content addressed in blob storage), pins. A
  save lays new files over the head's by path and drops files neither the
  YAML nor a page names any longer. A file the save itself brings that
  nothing names is refused (400 naming its paths) and nothing is saved:
  a page needs a doc view whose `file` is its path; retention deletes a file when the last version holding it
  goes. Export writes the files beside the YAML; import reads them back.
- Every save creates a version with author, surface, message, and the parent
  version. Optimistic concurrency with a YAML-aware merge when the base
  differs; conflicts are returned as a diff.
- Pages save with the YAML (`pages`, path to Markdown) or alone
  (`PUT .../documents/:doc/pages`, `vantage_page`). When the head moved
  since the version the caller read, a page both sides changed is merged
  line by line like the YAML; the same lines changed on both sides is a
  409 that names the page. So a person's edit survives a generator that
  rewrites the page from an older read.
- Every save passes one gate (VAN-3004): the hub checks the
  document whole, pages included, as the version would hold it after any
  merge, and saves nothing when it has errors. The answer is 422 with each
  error's code, message, path, and line. Warnings save. Create, save,
  source save, edits, steer, page saves, restore, drawing
  import, and the MCP save tools all write through it; a zip import names
  each refused file and imports the rest. `POST
  /workspaces/:workspace/check` runs the same check without saving and can
  answer each view's layout score.
- The head version's page text joins the document's search index when it
  is drawn: every heading, and the body up to a bound.
- A workspace's journal (VAN-3083): one Markdown page a day at
  `<workspace>/journal/<YYYY-MM-DD>`, kept by every personal workspace and
  by a team workspace whose owner turns it on (`settings.journal: on`,
  off by default; nobody writes a team journal until the workspace agent's
  journal job ships). Each day keeps its own versions (`journal_versions`,
  text in the page store by hash; `journal_days` holds the head), each with
  its author, the agent it came through, and its surface. A day's revision
  is the first 12 hex digits of the SHA-256 of its trimmed text; a whole
  write names the revision it read (none is the empty page's), and one against a moved day saves
  nothing and answers the day as it stands. Edits apply to the day as it
  stands and need no revision: each edit's old text, found once, holds
  them to the page. A day holds up to 256 KB. A rollback
  writes the old text as a new version. A strike (VAN-0031) replaces
  passages the day no longer holds with `[struck]` in every saved
  version, and the old text leaves the page store. The five verbs reach it with no
  verb of its own, `/workspaces/:workspace/journal` serves it over HTTP,
  and the workspace's Journal tab reads it by day, with the day's subjects
  beside its text, the month as a ribbon of how much each day holds, the
  day's writes on a clock by writer, and its versions in sittings, and
  edits it by hand. On a person's own journal, what their jobs delivered
  that day (VAN-5071) shows in the day where it arrived, folded to one
  line and opened in place, before the first subject written after it,
  in the subjects list, and on the clock; it is shown, never written into
  the day, and the journal job's own runs show none, since they are the
  journal. An admin viewing as the person sees each delivery where the
  person would, but never what one kept in their restricted area. A day
  has notes under it (`journal_notes`, JNL-5005): one fact each, with its
  subject, who did it (`me`, `agent`, or `other`), and the turn it came
  from. The journal job keeps them through `POST /journal/notes` and
  writes the day's story from them; a turn that names notes again loses
  the ones it left before. The page never points at them. One switch on
  the tab's header line, kept as the person's choice (`journal.notes`),
  shows each subject's notes under it; an agent reads them at the day's
  `#notes`. A strike reaches them, and a passage moved to a restricted
  area takes its subject's notes. A turn waits with what the person wrote,
  what they answered on a question card, and the agent's messages, and one
  the hub opened is named as the hub's. A turn whose agent still has work
  of its own running is `open`: it comes again, and alone it fires the job
  only at the most a turn waits. A turn sent `again` is taken even when it
  was settled (`POST /journal/turns/again` for a person's Sprout chats),
  fires nothing, and waits for a read that names its `day`, which a run by
  hand asked to write that day again makes. No
  document takes the slug `journal`. Follow-ups and a
  person's own decisions are items and records, not pages (VAN-3116).
  The journal's companion pages are each a document of its own (VAN-3110): a page's contract
  path names a top folder of the workspace by its first folder, and the
  page sits at `pages/<rest>` in its document, anywhere inside that
  folder; a page with no folder, or under `_system/`, sits in the folder
  `Ops` (JNL-3001). A new page makes its document and its folders. A
  pages document that still holds many pages is read and written where
  it stands until the move splits it. A link on a page to another by its
  path (`projects/plan.md`, or one relative to the page's own) opens the
  document that holds that page: the text stays as written, the hub
  works out where each path leads when it draws, and the link index keeps
  where it led last (`path:` rows of `links`), so a page that is filed,
  renamed, moved, added, or taken away draws again every page that links
  it (the `page-links` job). A path no page holds warns as
  `doc-unknown-page`. The rule holds in every space.
- Only a personal journal's owner writes it, or an agent acting for them
  in a session they started (VAN-2018). A background run names itself in
  the `x-vantage-run-kind` header (`delegation:<n>`, `routine:<id>`) and
  writes only where the owner set `settings.journalBackgroundWriters: on`;
  its versions name the run. An automation token, a connector, a module,
  and a mirror never write a journal. One check at the store's write
  covers every way in.
- The hub's MCP door serves the journal plugin's six tools (`estate`,
  `read_journal`, `write_journal`, `list_pages`, `read_page`,
  `write_page`) with the plugin's names, arguments, and words, against the
  caller's personal workspace (VAN-5015). The door lists them for a client
  that connects at `/mcp?tools=journal` (an office chat assistant) and
  answers them by name for any client, so the default tool list keeps its
  budget. A contract fixture, copied from the plugin, holds both stores to
  the same answers.
- An edit is a list of path operations applied in order to the version it
  names and saved as one version; if one fails, nothing is saved and the
  answer names it. Lines the operations do not touch keep their text and
  comments.
- A save queues a draw of the document's head; saves and source refreshes
  while one waits share it, so a burst draws once, and one document never
  draws on two workers at once. A version a burst passed over is drawn when
  a reader first asks for its artifacts.
- Every drawn version is rendered by a worker into artifacts keyed by version hash:
  the bundle's shell and one entry per view. The shell carries a layout
  kit (the relation views, their nodes, and the icons and pictures they
  draw) and lists the views by id and digest; the viewer reads each view's
  entry from its own address, which names its digest, so a browser keeps
  an entry it has and a save sends only the views it changed. The viewer
  lays out opened, folded, zoomed, and depth pictures from the kit in a
  worker in the browser.
  A render writes into its own folder and swaps its rows in one
  transaction. A view's SVG and PNG and the standalone HTML are made on
  first request. Serving reads artifacts, never lays out again.
- A render records the drawing that made it: a digest of the code and
  files that shape a picture, never the release number, so a release that
  changes none of them redraws nothing. A reader opening a document made
  by an older drawing queues its redraw. Every view's digest names the
  drawing, so a new drawing would make the next save of each document lay
  out every view again. Instead the first worker of a new drawing redraws
  every document an older one made, one at a time, in the background,
  before people save; it runs once per drawing and goes on where it
  stopped after a restart.
- A render takes the last render of the document as a cache: each view has
  a digest of what its picture reads, and a view whose digest matches is
  taken as it was, its stored entry and all. A save lays out only the views
  it changed. A relation view's digest reads the boxes it draws in full and
  the boxes it only holds by their place in the tree, so a source refresh
  lays out only the views whose pictures it changed.
- A save's draw goes ahead of a source refresh's, and both go ahead of a
  new release's redraw: the worker claims them in that order, and the
  render threads run their tasks in that order.
- A render is drawn in ranges of views side by side, one per render thread.
  A relation view breaks layout ties with the box centres the relation
  view before it left, so a range that starts mid-document starts from the
  centres the last render stored there; the render checks that guess
  against the centres that view has now and draws the range again where
  they differ. The pictures are always those one pass in order draws. A
  document drawn for the first time is one range.
- A save is heard by open viewers as it commits. While the hub draws it, a
  viewer reads the new version's layout kit and lays the view on its stage
  out itself, and the hub's picture replaces it when stored.
- **Target:** after a save, a reader sees the new picture within 4 s, and
  the objective is 1 s, on a hub's own workers. While a version draws,
  readers get the newest drawn version, marked as drawing, never a blank
  page. `vantage.render.first_picture.duration` measures it.
- Editing in the browser: an author opens Edit YAML in the viewer and
  the document's text opens in a code editor (CodeMirror, its own bundle,
  `editor.js`, loaded only when an author opens it) in place of the view
  list, with YAML highlighting, line numbers, and the checker's problems
  marked at their lines. A moment after typing stops, the hub draws the
  view from the edited text with the document's imports, pictures, and
  workspace icons (`POST /documents/:id/preview`, on the web's render
  threads), and the stage morphs to it; the editor shows the view's score
  and layout notes. Save makes a version with a message from the version
  the editor loaded (`POST /documents/:id/source`): a head that moved is
  merged, and when both changed the same lines the text comes back with
  conflict markers, which the author clears before the next save. A save
  heard from elsewhere while the author has changes is offered to merge
  into theirs (`POST /documents/:id/merge`) or to load; with no changes it
  loads. Readers never see the editor; the routes are for authors only.
  The New page uses the same editor.
- History shows versions with scores per view (a version a burst of saves
  passed over is scored once something draws it); diff shows YAML and the visual
  diff.
- Export: a workspace or a set as a zip of YAML and artifacts; a whole
  workspace adds its records, items, comments, and identity manifest under
  `_hub/` (VAN-3045). Import: the same zip, or any `.vantage.yaml`; a
  whole-workspace zip answers a line for each thing besides the documents.

### Collaboration

- **Notes** are one thing everywhere (VAN-5017): on an item, a request, a
  goal, a record, a page, and a diagram, a reader sees the same groups.
  Open is what waits on someone: a question nobody answered, a note
  that names a person who has not replied, or a change that waits for a
  yes. Settled is one line for what
  came of a thread, over the question it answers, with the talk kept
  under it. Notes is what only informs. On an item, one line each for
  Agent work and History closes them. A thread is settled by whoever may
  write there, with that one line, and can be opened again. A person's
  note on an item reaches everyone who follows it (kind `note`). The mark
  on a passage, a box, or a slide opens the same note the section draws.
- What a document or a record holds is kept as comments, on a view, on any
  number of its boxes (nodes and groups), or
  on a decision record (VAN-3022): author, text, resolved by whom and
  when, and what came of it. One comments table holds both; a comment is on a document or a
  record, never both. A reply names the comment it answers (`replyTo`); a
  reply to a reply joins the same thread, and sits where the thread does.
  In the viewer a person points a
  comment at the selected box, or picks boxes on the diagram; a click in
  empty space picks the nearest box, never a spot, because the layout moves
  after every edit. Agents list, add, and resolve comments through MCP,
  naming a document or a record. A record's comments are under
  `/api/v1/decisions/:ref/comments` (list, add, edit, resolve, delete) and
  `.../people`, with the same mentions; a mention of one links to the
  record's page. A comment an agent writes for a person keeps the agent
  beside them (`agent`, VAN-2009). `@Sprout` in a person's comment
  (VAN-5042 point 1) opens a Sprout conversation for its author about the
  comment, with its words sent; Sprout answers with a reply under it, as
  that person, naming what it read with links. An agent's comment never
  calls Sprout.
- A comment keeps its part (VAN-3048). It may sit on a passage of a page or
  a record, on boxes or a line, or on a slide or a part of one: its
  `anchor` is the same part a person's own comments sit on (VAN-5068),
  with the words it was on and what stood around them. Every save looks
  for each part again (`page-comments/places.ts`): a part found keeps its
  comment, moved to where it stands now (`place: found`); one that is gone
  is `changed`, and the comment shows what it was on; one put back is found
  again. A passage is matched on its letters and digits, so the hub and the
  browser find the same words; a short one needs the words around it. A
  part the hub cannot read, such as one a page draws from elsewhere, has no
  `place`, and the page itself says whether it holds the words. In the app
  one card takes both kinds of comment, For Sprout or For everyone here,
  and one not sent to Sprout yet can be posted for everyone instead. The
  page lights each open thread's words and marks their end; a document
  lists its notes in the panel beside it, a record at its foot.
- A thread settles (VAN-3048): `POST .../comments/:comment/resolve` takes
  `note`, a line on what came of it. The line stays in sight under Settled,
  the talk folds behind it, and it can be opened again.
- An edit proposed in a thread (VAN-3048): a comment may carry `edit`, the
  exact words to change and what to say instead (`{ old, new, page }`),
  refused when the old words do not stand there once. The one who answers for the
  thing is told. A person who may write it accepts it in one act
  (`POST .../comments/:comment/edit`, `{ accept }`): the change is saved as
  theirs through the patch every door uses, and the thread settles. An
  accept over words that moved on is refused, and the edit still waits. An
  agent never accepts one. A record's edit goes by the record's own rules,
  so from someone who may not change it alone it waits as a revision
  (VAN-3087).
- Mentions: typing `@` in the comment box offers the people who can read
  the document (the workspace's owner, its grants with teams expanded, the
  organization when it is granted, and org admins). A mention is stored in
  the text as `<@id>`, the person's stable user id, and shown as their name;
  a writer may send `<@email>`, which is stored as the id. A mention of
  anyone who cannot read the document refuses the comment with a 400 that
  names them. On add, and on edit for the people the edit newly mentions,
  each mentioned person gets a `mention` notification addressed to them
  alone, with a deep link to the view and the first box; when the workspace
  is connected to Dispatch it is sent there as a `vantage.mention` event
  addressed to their own email, without the request waiting on it. Workspace
  notification lists leave person-addressed rows out. The Inbox's Updates
  (`/inbox?tab=updates`, `GET /api/v1/me/mentions`, `vantage_mentions`) lists
  where the signed-in person was mentioned, in documents and records they
  may still read.
- Reactions for review sessions: a reader puts a thumbs up, "looks wrong",
  or a question on a box (a node or a group) in a view; one of each per
  person per box, toggled. The hub viewer draws the counts as a small badge
  on the box with who on hover; exported pictures never carry them. "Looks
  wrong" takes an optional sentence and files a comment on the box, so it
  enters the comment flow. The Notes panel sums up the view's
  most flagged boxes. A box a later save drops keeps its reactions, marked
  orphaned. Reactions go to open viewers on the document's live channel.
  REST under `.../reactions` (list, add, remove) and `vantage_reactions`.
- Comments on a page, sent in one batch (VAN-5068): on any page of the
  hub a reader selects words, a box, a group, or a line in a diagram, or
  a part of a slide, and presses Comment (C) beside Ask Sprout. A comment holds its
  words and up to four pictures, and is saved at once in the reader's own
  state (`page_comments`), which no one else reads. The page lights each
  passage and numbers it; the header line counts the comments not sent and
  opens a tray to edit, remove, add a note, pick the conversation, and
  Send. Send hands every comment on the page to Sprout as one message with
  its pictures (`POST /sprout/conversations/:id/send`, type `comments`),
  numbered, so one turn handles them all. The chat shows that message as a
  card: each comment under its slide, with its part's name and a small
  picture of it. A press on one turns the page to the part and lights it,
  and a press on a mark lights its row. On a slide, comment mode outlines
  and names the part under the pointer; a click picks it, a drag draws an
  outline, never a fill, and takes every part it covers, and Shift adds or
  takes away. A press where no part is, the Whole slide tab on its top edge,
  or C again picks the slide itself. A comment keeps its slide by the
  slide's id, so it stays on it as others come and go; one sent before ids
  were kept finds it by its title. A finished comment (changed or answered)
  leaves its slide: its number sits in the bar under the slide, where
  pointing at it outlines the part and a press opens it. Sprout writes each
  comment's result (open, changed, answered,
  needs-you) and answer at `comments/<batch>`. A comment that orders
  something built has its work filed, started, and tied to it
  (`comment_items`); one that only asked offers the work with Start,
  and a small close puts the offer away. A comment with work takes its result from that work each
  time it is read, so it needs the person while an approval or a question
  waits on them, and is done once every piece shipped. The work's own page
  shows its person the comment it came from. The page shows results for 14
  days, and a comment that still moves for as long as it does. Leaving a page
  with comments added on the visit asks Send, Keep for later, or Stay;
  nothing is thrown away. REST under `/me/comments`.
- Diagrams from words: with the same model API, the New page offers
  Describe it: the system in words, optional pasted notes, a model, and
  Generate (`POST /generations`). A worker job asks the model for a whole
  `.vantage.yaml` through a forced tool call, with the authoring guide the
  MCP server hands agents as its system context, checks the file and lays
  out every view, and asks once more with the errors and the layout notes
  when it has errors or a view scores under 60. The better answer opens in
  the editor as an unsaved draft for the author to adjust and create. One
  generation runs per person at a time.
- A conversation on a host (ORC-0077): Vantage owns every agent
  conversation, with its words, its person, and the host it runs on, and
  talks to every host with one contract of six verbs (start, send,
  interrupt, stream, resume, stop), written in `docs/host-contract.md`
  and held by one suite (`packages/host`, `vantage host check`). The
  first host is a person's own machine. Where a Platform admin turned
  `hosts.own_machines` on in Sprout's settings, a person names a machine
  under Your machines on Tokens and connections (or with `vantage host
  on`), and the listener the plugin set up there holds its line, in
  either edition, with no checkout. A new chat in Sprout may be started on it:
  the box says where the conversation runs, and a machine's conversation
  runs there in the agent the machine has, with the person's own sign-ins
  and none of the hub's model or tools. Sprout is for everyone, and a
  template says what a person's Sprout can do (ORC-0077 point 13).
  Vantage runs no chat of its own (VAN-5033 is retired): where
  `hosts.shared` is on, a chat that names no place runs on the
  admin's default template (`hosts.template`, ORC-0080), and the box
  also offers each agent template its person may use (ORC-2008),
  each run on the shared host in a sandbox of its own and listed by the
  template's title alone. A person with no place for a chat (no shared
  host, no template picked for it, and no machine of their own) is
  told in plain words that Sprout is off for them and which admins to
  ask, and the box is a bar that says so. A template its person may not
  use is refused, so a person with no coding template cannot have code
  written. A person holds a few conversations open on the shared host at
  once (`SPROUT_HOSTED_PER_PERSON`, ORC-0077 point 15): one that goes
  quiet ends its sandbox and counts for nothing, and a job's counts
  against its install's budget instead. Past the cap the next waits,
  closed, and its chat says why and that the person's own machine runs
  more; it opens when one of theirs goes quiet. The hub keeps the conversation's
  events as it keeps any other, so its person reads it live in the
  browser, and keeps the line of messages that wait, handing the host one
  at a time. A message its person sends while a turn runs goes into that
  turn as a steer, which the agent reads between its steps, as on their own
  machine (ORC-0077 point 12); on a host that cannot steer it waits for the
  turn to end. A run of an item opens from the item's page (Join) for its
  person, and for an admin of the item's space (its owner, or a Platform
  admin), who reads it live and sends words and a stop into it, each
  message signed with who wrote it (`sprout/join.ts`); the rest of it
  stays its person's, and it goes on when either leaves. A stop interrupts the turn on the machine, and a turn the
  agent begins itself, when work it left running ends, lands in the
  conversation like any other. Such a conversation takes words and a
  stop: files, a fork, a rewind, and a choice of model or mode are
  refused, since the session is the machine's. A conversation in a
  sandbox on the shared host does what Graft named in its hello
  (`sprout/abilities.ts`): the files its person sends reach the sandbox's
  work folder by their path at the hub; going back to before a message,
  a side chat, and going on with a turn cut short go on from the point
  the host named at each turn's end, which the hub keeps and never reads;
  a turn stops at the hub's money and step limits (`SPROUT_TURN_USD`,
  `SPROUT_TURN_STEPS`), which its send carries, and its end says which; a
  Platform admin's Sprout asks for a secret on the private card, whose
  value goes to the sealed store alone; Sprout's own tools (what it shows,
  and the page acts) are served to the sandbox as MCP
  (`/sprout/shared/{id}/mcp`), and each message carries the day and the
  page its person is on; each turn keeps its full record (tool counts,
  suggestions, tasks, compaction, usage limits, pictures by path, and the
  journal line); and Sprout's own instructions are the hub's one kernel,
  read back as the conversation's `chat` (`sprout/shared-back.ts`), so no
  template holds a copy. A session new to the conversation, from a
  sandbox that was lost, a session its host let go, or a chat that began
  in the hub, reads what was said before from the hub's record with its
  first message (`sprout/hosted-recall.ts`): what the person still sees,
  the newest of it where it runs long, so the chat never starts over knowing
  nothing while the hub keeps its words. A web fetch there goes through Graft's gate,
  under the estate's web settings, which the read-back carries. `@Sprout`
  in a comment, and a chief of staff's wake, open or reach the
  conversation where a chat that names no place runs, and its host hears
  the message at once. The machine calls out and
  the hub never calls in: its listener holds a line, commands down one
  event stream and what the host says up as lines
  (`/api/v1/hosts/<machine>/frames`), acting as the person, so a machine
  carries only its own person's conversations, and a host that says it
  runs for someone else is refused. The hub takes what a host says by
  conversation, each one's frames in order beside the others', and one
  write for a conversation's events in a batch; to a host it tells it
  takes `merged`, an answer's text pieces that waited for the line come as
  one frame (`sprout/hosted-lanes.ts`, docs/host-contract.md). A command waits in the hub until the
  host answers it and is sent again when the line opens, and every
  command is safe to take twice, so a line that drops or a machine that
  sleeps loses nothing. While the hub has not heard from the machine for
  45 seconds and a message or a turn waits on it, the conversation says
  it waits on the machine, and says so no more once the machine is back.
  While a conversation opens on its host, its agent not yet begun, it
  says the sandbox is being set up, or the agent is starting on the
  machine, in place of "Working"; once the host says it is open, the
  agent's work shows as it comes.
  A T3 Code thread outlives the runner that follows it: a runner that
  ends lets go of the thread and never stops it, and the next one names
  it in its hello and tells what was said since, so a turn, a command,
  or an agent under way goes on through a restart, with no limit on how
  long. An agent in a thread of its own is a row in the conversation's
  lineage that opens it. Where the work lives in the host itself, a host
  that starts again holds nothing open: a turn that was under way reads
  as failed, the work left running reads as stopped, never as running,
  and the chat wakes once in the session the host kept, told what was
  cut off (`sprout/hosted-cut.ts`). A builder a Start opened never rests by itself
  (VAN-3131): when its turn ends and its item is neither done, waiting,
  nor asking, the hub lets go of the item for it (`rested`, with why)
  and starts it again in the same conversation, told why it stopped and
  which lines are open (`tracking/rest.ts`, `sprout/carry-on.ts`). A
  host that names `hold` keeps a builder's conversation until the hub
  says `settle`, which it says once the item is done, waiting, or asking
  (`sprout/put-away.ts`), and says with a turn's end whether a command
  of the agent's still runs.
  A builder proves its work where nobody works: a kind names its
  program's `safe_place`, and what the hub itself does is proven in a
  proving space (`packages/hub/src/proving/`), an organization of made-up
  work opened for one check, whose passes the builder runs by hand and
  which reaches no person and no other system. What shipped work must
  keep good is watched after its item closes, on the watch list
  (`friction/watched.ts`). With the setting off no machine is named or listed, no
  message goes to one, and a machine's line is refused; what was said
  stays readable.
- Sprout (ORC-0063, VAN-5027): each person talks to an agent the hub
  keeps every word of. Every conversation runs on a host: on the shared
  host, on the template its person names or the admin's default
  (ORC-0080), equipped as the person's laptop is, or on a machine of the
  person's own. The hub's own tools reach it behind the same door and
  gate as the person's other calls, called as the person with Sprout
  named beside them. A
  conversation is the person's alone: no one else reads it, an admin
  viewing as them included, unless the organization keeps it as a record
  (VAN-5029). It keeps every event in order with its
  place (`seq`), follows the person from page to page and knows the page
  they wrote from, and several run at once. A message sent while a turn
  runs waits in a queue the person may edit or empty, or send now: a
  message sent now goes ahead of the rest, and the answer under way stops
  for it (a stop that names the message spares a turn already on it). Any
  web copy of the hub takes a message and hands it, a stop, or an answer
  to the conversation's host. The stream is one typed contract the
  chat and the server share (`packages/hub/src/sprout/contract.ts`): a
  reader that opens late or comes back reads every event after the place
  it holds (the SSE id, or `after`), then the live ones, nothing doubled
  or lost. Sprout has a page of its own, `/sprout`, which opens on a new
  chat, and each conversation has an address, `/sprout/<id>`, that only
  its person opens; the page reads that stream and stays in place as the
  person moves between conversations. Every signed-in page also has
  Sprout's dock (VAN-5042): a pill at the foot of the content names the
  thing the reader is on and opens a panel at the side of the page (a
  sheet over it on a phone) that holds any conversation, keeps it, its
  draft, and a turn at work as the person moves between pages, and goes
  full screen to `/sprout/<id>` and back. Each message sent from the dock
  carries the page it was written on, as that page declares it to Sprout
  (VAN-5042 point 10): one table in the app, typed by every page's kind
  (`packages/app/src/frame/page-sprout.ts`), names the things on it now
  and the acts Sprout may take there, and the message adds the words
  selected on the page and the headings and panels it draws. Sprout's
  `show_on_page` tool goes to a heading, marks a passage, opens a panel
  (`data-sprout-panel`), or sets a filter on the page beside the dock; the
  person's browser runs the act only when the page offers it, and it moves
  only what they see. An agent on the person's own machine holds none of
  Sprout's own tools, so it takes the same act by the hub's door,
  `vantage_show_on_page` (`mcp/page-tools.ts`), which refuses one the page
  does not offer; its call is kept as the act Sprout's own tool takes, so
  the browser runs both alike. It opens an Orrery action's form the same
  way, by `vantage_fill_form` (`mcp/form-tools.ts`, VAN-5109), and hears of
  it with the chat's facts. A thing handed over (Ask on a Desk card, a drop,
  or `@`) goes into the draft of the conversation the dock shows,
  as a mention or words, and never makes a conversation of its own
  (VAN-5042 point 7). An ask about the person's day, or about many things
  at once, goes to today's chief of staff whichever conversation the dock
  shows (VAN-5021 point 7): a sentence in the palette, an update in the
  Inbox and its empty question, New plan's Draft it, Ask my chief of staff
  on an open plan and on the rows picked in Orchestrate's Work, and a space's
  next moves over many items. A green briefcase marks each one
  (`packages/app/src/frame/ask-chief.tsx`), and the words wait in the box
  for the person to send. An ask that makes something new (draft a
  roadmap, shape an epic, write a doc) opens a new conversation. While the
  dock is shut, a green dot on the Sprout button says the chief of staff has
  news the person has not read. Words selected in the page's body offer Ask Sprout
  (VANW-357): its note and the quoted words go in as a quote chip, a
  `sprout-quote://page/...` link that names the page, its title, and its
  thing's address (a part marked `data-sprout-cite` names its own), with
  a few words around the quote. Sprout reads each quote as data beside
  the words. The chip on a sent message opens the page and lights the
  passage, found again by its words after an edit; when the words are
  gone, the chip says the passage changed and shows what was quoted. A
  thing Sprout made or changed (a diagram, a deck, a page, a record)
  shows in the conversation as a small chip, by the step that made it
  while the turn works and under the answer once it ends (VAN-5041 point 15),
  read from what the hub noted it wrote for the conversation while the
  step ran (VAN-5042 point 11): each store that saves a document, a
  record, or a file notes it, so a write through any tool or a plain call
  to the API, and an answer too long to come back whole, each get their
  chip. A call from the shared host names its conversation as its run
  (`conversation:<id>`), and a call from the person's own machine names its
  session, which the hub ties to the conversation whose host opened it.
  Either way the hub takes it only when the conversation is the caller's
  own. The chip says New or Changed and its title, and links to it, never
  its text; two show, and the rest wait behind a count. A press moves the page beside the
  dock to the thing, drawn by its own page, and the full-screen view
  moves into the dock to do it. The next change the person asks for
  lands on the same thing, which redraws in place. A document's chip
  takes Undo while the version Sprout saved is still the newest: it
  saves the version before as a new one. A document's chip is dragged
  to a space in the Spaces panel, or to a folder of the Docs, to keep
  it there; its old address still finds it. The dock opens on the person's
  conversation for today, their chief of staff (VAN-5042 point 5): the
  person's first message of a day, in their own time zone, makes it
  (`POST /api/sprout` with `today`), so a turn under way in yesterday's
  goes on there and the dock keeps showing it until that turn ends. In it
  Sprout follows the chief of staff skill that ships with the hub, the
  plugin's own `orchestrate` skill, one text for both (VAN-5049 point
  19): it starts from the person's Desk and journal, serves every program
  they run, starts each item they name on their word, with their words
  kept on its go, and opens a worker where the hub cannot, speaks when
  the hub wakes it on one of the three events of the work they started, and writes news as a note to the run that holds an item. Its title is the
  day's ("Chief of staff, Wednesday, December 9"); the list holds today's
  above every section, an earlier day's among the rest, marked, and search
  finds it. One-off conversations stay, and any of them opens in the dock.
  A person's chats message each other (VAN-5100): `chats` lists the open
  ones and `chats/<id>` holds what was said in one, and a write there
  sends that chat a message, into its turn under way or in a new one. The
  day's conversation messages any of them and any of them messages it;
  two others do only inside one space. Where a message links to what the
  person said (`chats/this#you`), the hub copies their words under it, and
  nothing else in it counts as theirs. Six messages with nothing from the
  person between them stop the exchange, and the day's conversation hears
  of it. The chat that got it shows a bubble where the person's own would
  be, folded to the sender's title and its first words, and what Sprout
  says back stands under it as any answer does; the chat that sent it
  shows one line.
  The day's conversation brings a person's own old work back up
  (`packages/hub/src/sprout/old-items.ts`): a message they wrote there
  carries, to Sprout alone, up to two open items of theirs that are about
  the same thing and have not moved in a week, each at most once a day.
  Sprout names one inside its answer only where it bears on it. The hub
  finds them by the words of their titles, with no model, and counts the
  ones named and the ones the person then moved within three days; once
  they leave most of them, a message carries one at most. The admin page
  shows both counts.
  Under each answer that ended is a thumbs up and a thumbs down
  (ORC-4024, `packages/hub/src/sprout/corrections.ts`), sent as `rate`
  and kept as a `rated` event Sprout never reads. A pass every ten minutes
  reads what a person wrote after an answer beside the end of it, and
  where it says the answer was wrong keeps one sentence of the hub's own,
  what was wrong and what they wanted, with no name and no quote, under a
  kind alike ones share. It counts twice with a thumbs down. The words of
  a chat that read a restricted area are never read. The Friction room
  lists the kinds, the friction point `sprout-corrections` counts the
  share of answers turned back, and the insight of that name offers the
  heaviest kind as one work item.
  A conversation is compacted at 333,000 tokens, and one quiet for eleven
  twelfths of its cache's life, whose host said its session holds
  100,000 tokens or more, is sent `/compact` by the hub then, so the next message reads it
  short; the chat shows that compaction as the hub's, never as a message
  of the person's. A compaction the hub made in a turn that folds is said
  on the fold's line, and shows in its place when the fold opens. The rail has a Sprout place that opens
  the dock; the dock goes full screen to `/sprout`. Sprout's face, two leaves on a stem, is drawn for each state
  (resting, opened, turned to a thing handed over, working, done, failed)
  and moves once when its state changes. None of it shows while a diagram
  presents. An answer reads as formatted text
  while it streams, with its code in color. A section written as
  `<details>` starts shut and opens on a press, and the other tags on
  GitHub's safe list draw too, with their scripts, styles, and unknown
  attributes gone. Any other tag shows as its text, and a link that would run a script is only words. A
  mermaid block draws as a diagram in the hub's colors once it has
  streamed, and a press shows its source; a block that cannot be drawn
  says why, over its source. Nothing in a diagram is a link, loads a
  picture, or runs a script. A formula written between dollar marks, between
  `\(` and `\)` or `\[` and `\]`, or in a `math` code block draws as math,
  in its line or set apart, and so does a diagram's label written between
  two pairs of dollar marks. Money, a shell variable, and a citation in
  square brackets stay as they are written, and a line that only looks like
  the start of a formula does not split its paragraph. A formula copies as
  its source, one that cannot be set reads as its source, and none writes a
  link, loads a picture, or sets an attribute. The typesetter, its styles,
  and its fonts load from the hub with the first formula, so the page's
  content security policy is as strict as it was. A table scrolls sideways
  on its own and copies as Markdown, CSV, HTML, text for a chat app, or a
  picture. A
  picture, a video, or a sound the hub itself serves is drawn in place: a
  picture alone on its line holds its frame while it loads, a video plays
  with the browser's controls, and a sound is a small player on the line.
  Each loads only when it comes near the part of the page shown, and one
  that fails says so. A picture carried in its own address draws too. A
  picture, a video, or a sound from another site is never loaded and
  stands as a link, so no other site learns who read an answer. Signing
  in and signing out answer only a person who opens them (a browser's
  `Sec-Fetch-Dest: document`, or a client that names none), never an
  address loaded as a picture or by a script. A selection
  copied from an answer keeps its Markdown. What Sprout did on the way to
  an answer shows as steps: its thoughts and its tool calls, each one line
  in plain words ("Read shop/till", "Changed shop/till"). While a turn
  works, one row names the newest step under the newest thought. A
  finished run of steps folds to a line that sums it up ("Read 3 things
  and changed 1 thing") and marks a failure. A press opens a run to every
  step, and a step to what the tool was given and what it answered. A tool
  from another server reads as that server's name and its own, and counts
  as an integration used. The conversation stays at its newest text while
  the reader is at its end, and lets go when they scroll away; a button
  takes them back. A message the reader sends moves to the top of the
  view and stays there, through the turn's thoughts and tool calls, until
  what follows it fills the view. A conversation opens where the reader
  left it, with the folds they had opened. Page Up and Page Down in the
  message box move the conversation once the box has nowhere to scroll.
  The chat began as T3 Code's (VAN-5026) and its feature list is
  Sprout's own (VAN-5042 point 20): T3 Code is read for fixes to the
  features Sprout has and for ideas, and nothing holds the chat to it.
  What an office chat needs that T3 Code never had (sources on an answer,
  the Send card, the file card, and the rest) is listed as Sprout's own,
  each with the record that decided it, and reported beside the rest.
  Under an answer one closed line says what it rests on (VANW-7618): the
  apps read, each with its icon and name, the searches made, and what was
  not reached; it opens to Read, Searched, and Not reached. A fact the
  agent marked `[^exact words]` carries a small number. The hub takes the
  mark out of the words, and keeps the number only where a tool's answer
  in that turn holds those words. The number shows them, and opens the
  source beside the chat at that spot, as Sprout saw it. A web page's icon
  is fetched once by the hub, only for a site the conversation read, over
  https, from public addresses alone, and kept; a browser never asks the
  site.
  The message box: a draft is kept for each
  conversation in the browser, across tabs and a reload; Enter sends,
  and while Sprout answers it queues, with Command or Control and Enter
  to send now; Arrow Up on the first line brings back earlier messages;
  a message longer than the hub takes (20,000 characters) stays in the
  box with a notice; Stop shows it is stopping, and ten seconds on says
  Sprout is not answering it; and where Sprout is off for the person a
  bar where the box would be says so, and whom to ask.
  Files go with a message: pasted, dropped on the box, or picked with
  its attach button, up to 10. Sprout reads pictures (PNG, JPEG, GIF,
  WebP, up to 5 MB), PDFs (up to 20 MB), and text (up to 1 MB); the box
  names each other file it leaves out. A paste of words too long for the
  message comes in as a text file. The files show above the words, in
  the box and in the sent message, and a box folded on a phone names
  them in a chip before the draft; a send uploads each to the
  conversation first (`POST /api/sprout/<id>/attachments`, kept in the
  blob store by its bytes' hash, refused when it is not what its type
  says), and a message may then be files alone. The turn hands each to
  the model as a picture or a document, before the words, and the files
  go when their conversation does. A file waits in the box only while
  the page is open. Another of the person's conversations joins a message
  as a link in its words, drawn as that conversation's title in the box and
  in the sent message (VAN-5100): Copy link on a conversation's menu and a
  paste, the `@` menu, or its row dragged onto the box. The hub hands the
  agent the address it reads the conversation at (`chats/<id>`), and only
  for a conversation of the person's own.
  The messages that wait sit at the conversation's end, each in full and
  dashed, with Send now, Edit, and Remove; Command or Control with Shift
  and Enter sends the first now, as does Command or Control and Enter
  from an empty box, and Alt with Arrow Up at the start of the box opens
  the last. Edit opens the message in the box in a draft of its own; if
  Sprout takes it first, a changed edit moves into the conversation's
  empty draft and is otherwise dropped, with a notice. `/clear` as the
  whole message arms a fresh session, with a notice that can take it
  back: the next message's turn begins a new Claude Code session, which
  sees nothing said before it, while the conversation keeps it all on
  the page under a "New session" rule; the old session's kept transcript
  is deleted. When the hub cuts a turn short (it restarted too many
  times under it), the turn ends with Resume: the button, or Enter on
  the empty box, sends the same message again with what the cut turn
  had done so far, under a "Resumed" rule, and is offered only while
  nothing came after that turn. Each turn's end keeps the point Claude
  Code's session reached. Edit from here, on a message of the person's,
  asks first, then goes back to before it (`{type: 'rewind'}` on send):
  the message and all after it leave, its words and files return to the
  box, and the next turn resumes the session at the point before it, so
  Sprout forgets what the person no longer sees; before the first
  message, a new session. Fork from this response, on a turn's last
  answer, copies the conversation up to that turn into a new one of the
  person's (`POST /api/sprout/<id>/fork`), files and all, under a
  "Forked from" rule, and opens it; its first turn forks the session at
  that point. Neither is offered while Sprout works or a message waits,
  after `/clear` or Resume, or across a fork. A side chat asks a question
  off to one side while the conversation keeps working: `/side` or
  `/btw` with the question, Side chat in the conversation's panel, or Ask
  in side chat on words selected in an answer, which leaves them unsent
  in the side chat's box. It forks the conversation after its last
  answer (`POST /api/sprout/<id>/fork` with `side`), shows as a tab in
  the conversation's panel and never in the list, and starts no side
  chat of its own. The panel sits beside the chat, as wide as a drag on
  its edge leaves it, fills the page on request, and is a sheet over the
  chat on a narrow screen; closing the tab of a side chat nobody wrote
  in deletes it. The conversation's details card sits at the top right
  of the chat, which makes room for it, or opens from the header's
  toggle (`mod+shift+b`) as a popover when the chat is too narrow. It
  shows the conversation's lineage (the one it was forked from and its
  forks), its agents running and finished, its side chats, and the items
  its hub tools changed, read from the hub and linked to their pages;
  the agent's task list, token use, and context are there on request. A
  right click chooses what shows, and each block moves by its grip with
  the pointer or the keys; both choices stay in the browser. Questions Sprout asks take the message
  box's place as T3 Code's card: one question at a time, a choice by
  click or by its digit, the box for an answer of the person's own, and
  Previous, Next question, and Submit; a single choice moves on by
  itself. A plan Sprout proposes shows as its card, with Copy and
  Download, and waits under an "Approve plan" notice: words sent from
  the box ask for a change, and the conversation keeps each answer
  beside the question or plan it answered. In an org admin's
  conversation Sprout may ask for a secret (a connector's token, say)
  with its own `request_secret` tool: a private card with one masked
  field, Save securely, and Decline. The value goes from the card to the
  sealed store under the name Sprout gave (`POST
  /api/sprout/<id>/secret`, signed in, never by token), the card says
  when it replaces a stored one, and Sprout and the conversation hold
  only the name. The box under a new chat picks the model, with how hard
  it thinks in the model's own menu, from the models Claude Code lists
  for the hub's credential (`/api/sprout/models`, kept an hour), and the
  persona, each with the person's default picked. The first message
  starts the conversation with every pick in one call (`POST
  /api/sprout` takes `model`, `effort`, and `persona`). The persona stays
  from then on: the box shows it, locked, and says it was set when the
  chat began. The model and its level can still change on a place whose
  host named `switch`: each send carries what its turn runs on (`runs`),
  so a pick holds from the next message, in the same session, and a rule
  in the timeline over that message says what changed ("Sonnet 5.6 →
  Opus 5.6"), read from the model each turn said it ran on. On a place
  that named no `switch` they stay as the persona does. A pick the
  conversation cannot take is refused (409). A place
  takes only the picks it named in its host's hello (`sprout/abilities.ts`,
  `docs/host-contract.md`): the hub takes all three, the shared host those
  Graft names, and a person's own machine the model and the level its
  runner names. The start on a machine carries them, so work the hub sends
  there runs on the hub's model, never the machine's default; an older
  runner names neither, runs its agent's own, and its box shows none. A pick made for a place that does not take it is let go, and
  a person who asks a conversation for anything its place did not name is
  told so in plain words. The box names where a conversation runs only
  when its person picked a machine of their own. A conversation's model
  follows one order (ORC-0080 point 6, `sprout/model-pick.ts`): the model
  an admin locked for the person, else the one picked in the
  conversation, else the person's own default (`sprout.model`, on their
  settings page), else the one an admin set for them, else on an agent
  template the person picked the template's own, else the hub's Sprout
  model (`model` at `sprout`, Opus until an admin sets another, VAN-5088),
  which the template an estate seats every conversation on takes too. An admin sets and locks a
  person's model at `sprout` (`people: [{ person, model, lock }]`); a
  locked model hides the box's pick and the settings page says who set
  it. When the list cannot
  be read, a notice over the box says Claude is out of reach, in Claude
  Code's words, with Refresh. A message keeps its first line's indent
  when it has several lines. A
  screen reader hears how a turn stands ("Working", "Needs your input",
  "Done", "Failed", "Stopped"), and a person may choose to hear each message
  Sprout finishes on the way too, or those and every step (`sprout.aloud`,
  on their Engine page; a change replays nothing already said); the conversation itself is a named region
  and not a live one, so an answer is not read out word by word as it
  streams. A version Sprout saves names the
  conversation that asked for it. A person deletes one conversation or all of theirs; the daily
  clean-up deletes what is untouched longer than an admin keeps (90 days
  unless set, `/api/sprout/retention`). The hub keeps a person's list to
  what they use (VAN-5087), since the work lives on items: a conversation
  opened on an item's step is settled once the item leaves that step, and
  one Start began once its item closes, as soon as it is at rest and
  nothing is owed either way, and is deleted a day later. A turn that
  ended says nothing about the step: while the item stands in it the
  conversation stays in the list, however quiet, and an item sent back
  brings the conversation the hub settled back with it. A message brings a
  finished one back until Sprout has answered; one its person brings back
  by hand is theirs, and only the quiet rule takes it. A person's
  conversation for a day,
  where Sprout is their chief of staff, is settled once that day ends where
  they are, unless its turn is at work or waits on them; any other
  conversation untouched for three days is settled, and a new message or
  bringing it back by hand keeps it. One whose person started work from it
  stays while that work is open, and its three days count from when the
  work ended. There is one list, a person's chats, and none of agents' work
  (ORC-0069 point 8): the line of a chat that started work says when that
  work needs the person, runs, or is done
  (`packages/hub/src/sprout/started-work.ts`). It is worked out with the
  list from the fold the Inbox reads and kept nowhere, so an answer in
  either place clears both at once. The more pressing of the chat's own
  turn and its work is the word on the line, the hover card names each
  piece of work, and opening the chat goes to the card of the work its
  line spoke of. A conversation opened on an item
  shows its kind as an emoji on its row (an agent that works by itself, as
  a builder or a plan's check does, a shaping chat, or a Sprout chat) and whose move it is as a sign and a word. Its job, which
  is the step's own name or Building, the item's key, what a paused step
  still needs, and why a settled one was put away stand on the row's hover
  card, which a finger held on the row opens on a phone; the dock's header
  and the chat's last line say them too, the last with the one act that
  goes on. The item's activity holds its person's own line back to the
  conversation while it is kept.
  Pinned, snoozed, working, and claim-holding conversations are left
  alone. Each settle the hub makes says why (quiet, its work done, or its
  day ended), so
  the list says once, in one line under the conversations, how many quiet
  ones it put away, with Undo to bring them all back and a close, and each
  settled row it put away says why on its card. The page's list and the
  dock's menu draw one line a conversation, under the space it was opened
  on; the ones of no space come last. In each space what needs the person
  is first (approve, answer, failed, or back from a snooze), the longest
  wait on top, then what is paused, what is done and ready to settle, and
  the quiet, newest first. What works by itself or waits on someone else
  is last and dimmed, and two or more of those fold into one line. A space
  shows six rows, then the rest under one press; its header folds it, says
  how many need the person even then, and settles everything done in it in
  one press, with Undo. Spaces stand where the person drags them, and the
  folds and the order follow them to every device (`sprout.spaces`). Rows
  hold their place while the pointer is on the list. A pinned conversation
  keeps its place above the spaces; the snoozed and the settled fold at the
  foot, each row led by its space's tile. The page's list drags from 240 to
  520 pixels wide and leaves the chat 480. The chief of staff's
  conversation for today stands above them all, there to open before its
  first message. An organization may keep
  conversations as records instead (VAN-5029): a floor on how long each is
  kept whatever its person deletes, holds that stop the clean-up, and
  compliance readers it names, who search and read kept conversations at
  `/sprout/records` with a reason, each look logged. Being an admin does
  not make a reader. A delete then hides a conversation from its person
  until the floor passes; one begun while the organization was private
  stays private. No page tells a person which way theirs are kept; Sprout
  answers one who asks from `chats/keeping`. The Desk arrives read (VAN-5042 point 13) where an admin turns
  `desk_read` on and a person turns it on for themselves: once each
  morning, in their own zone, a copy that runs Sprout reads their open
  Desk cards in one call with no tools, under a cost limit per read, and
  keeps a pick from each card's choices or acts with a one-line reason,
  each card's print beside it. The card shows the pick as Sprout's and
  presses nothing; a card whose print moved since says it changed and
  shows none. The call is metered to the person as a small ask. Sprout runs on the organization's
  one key (`AI_KEY_KIND` `key` through `AI_BASE_URL`), or a Claude
  subscription's token (`claude-subscription`), from `AI_API_KEY` or a
  file `AI_KEY_FILE` names, read on each turn so a rotated key is
  followed. Every turn's tokens and cost count toward the person's
  limits.
- Sprout's pane inside Word and PowerPoint (VAN-5030 points 3 and 4,
  VAN-5028 point 6) is an Office add-in the hub serves: its manifest at
  `/office/manifest.xml`, made for that hub and with an id of its own,
  and its page at `/office/pane`, which mounts the dock the hub's pages
  use, without close or full screen. The pane never sees the browser's
  session, so it signs the person in through a dialog of the Office app's
  own: the dialog's last page, `/office/signed-in`, passes the hub's
  sign-in and hands the pane a session of the person's, only to a page on
  the hub's origin. The pane keeps it, and carries it on every call in
  `Authorization: Session`, which the hub reads as the person's browser
  session, CSRF token and all; a session that does not open signs in no
  one. Every call the app makes goes through one door (`lib/door.ts`),
  which reads the hub's streams with fetch where EventSource cannot send
  the header.
- Sprout beside another app of the suite (VAN-5030, ORC-0063 point 13):
  the app draws `/beside` in a frame at the side of its page, and that
  page mounts the dock the hub's pages use, so its conversations are the
  same ones. The frame, the button's states, and every message between the
  two are one part of the shared library (`@orchard-suite/ui/sprout`), so
  each app that takes it works the same. Only the origins `MEMBER_ORIGINS`
  lists may frame the panel, and it hears no other. It runs on the
  browser's own sign-in to the hub, which the browser sends because the
  app sits under the hub's domain; with none, a small window at
  `/beside/signed-in` passes the hub's sign-in and tells the panel. The app
  says the page the person is on: its things, the words selected, the
  acts Sprout may take, and the light or dark it is in. A line over the
  message box says what Sprout sees. `show_on_page` has one more act
  there, `open`, which goes to another page of that app, such as a form
  with its boxes filled in; the person sends it. A link to the app's own
  page moves the app, a link to a conversation shows in the panel, and
  every other opens in a tab. An app asks `GET /api/sprout/beside` whether
  its reader has Sprout, and whether their chief of staff has news, before
  it draws its button. Ask Sprout on a thing or a run of the catalog opens
  its person's one conversation on it (VAN-5021 point 7), read from the
  catalog as them. `vantage.sprout.messages.beside` counts the messages
  written there, by app.
- One front door for acts that start outside the hub (VAN-5076):
  `/go/<act>?<inputs>`, with the acts `tell` (the person's conversation
  of the day), `ask` (a new conversation), and `file` (a new item). The
  conversation asks, as a question card, whether to send what the link
  points at, or the create form opens filled in, and the person's yes or
  press acts; inputs point at things, and the act names are a contract.
  A message sent on that yes carries them as `points`, shown as a card in
  the person's message and read by Sprout as lines after their words.
  `packages/hub/src/go/acts.ts` holds the list and the one helper every
  door builds its address with. The Outlook add-in's Send to
  Chief of Staff button is the first door: it opens `/go/tell` in the
  person's browser for the email that is open, or the one selected in the
  list. Outlook lets only a panel start with no email open, so it runs
  from a panel at `/office/send` that goes away once Vantage opens; an
  older Outlook runs it from an unseen page at `/office/commands`, on an
  open email alone.
- A prompt for Sprout in any page (VAN-5099): a fenced block whose
  language is `prompt`, its name after the word. `renderDoc` draws it in
  every Markdown the hub shows, and the chat draws it in an answer
  (`packages/render/src/doc-prompt.ts`). The app gives it **Open in
  Sprout**, copy, and a link (`packages/app/src/frame/prompt-run.tsx`);
  a slide, an export, an embed, a guest's page, and a hub with Sprout
  off show the words alone. The button always opens the picker, which
  shows the whole prompt as it will be sent and the reader's spaces, and
  only the reader's pick sends it. A blank in a prompt, `{{Person}}`, is a
  field the picker asks for: words, words with a hint, a choice, a
  person, or a thing in Orrery (`packages/render/src/prompt-blanks.ts`
  reads the form, `packages/app/src/frame/prompt-form.tsx` asks). A thing
  is offered by `GET /api/v1/orrery/things`, read as the reader, and goes
  with its exact name and its link; the reader's own words go too, and
  where Orrery does not answer the field takes words alone. The prompt shown fills in
  as the reader types, and a pick with a blank empty sends nothing.
  `?prompt=<name>` brings one into view
  and sends nothing. A document whose prompt holds characters nobody can
  see is not saved, and no such character is ever sent.
  `POST /api/sprout/conversations` takes `space` and `say` together: it
  checks the person's reach to the space, their allowance, and their
  host before it makes anything, so a refusal leaves nothing. The
  conversation is the reader's own. `in_space` is the space it is kept
  in, as for one a person starts in a space (VAN-5087): it picks the
  space's instructions, tells Sprout the space once, and files the chat
  under it; it opens the chat to nobody.
- Word and Excel files as text (VAN-5028 point 2), in `packages/office`.
  A Word file reads as one line a paragraph: `#` marks for a heading's
  level, `- ` indented two spaces a level for a list item, one
  `| a | b |` line a table row, `<br>` for a line break, and `{picture}`
  after a paragraph that holds one. An Excel file reads as `## <sheet>`
  and one `A1: <value>` line a cell, a formula with the value Excel last
  worked out after ` → `. Each has an outline: headings with their lines,
  or each sheet's range and counts. A write sets the new lines against the
  old and rewrites only the parts it must, in place, so every other part,
  the label among them, goes back byte for byte, and a write that changes
  nothing hands back the same bytes. A changed paragraph keeps its
  settings and its first run's look; a changed cell keeps its look; after
  any cell change Excel works every formula out again on open. Tables,
  sheets, and pictures are made, renamed, and taken out in Word or Excel.
- Your files (VAN-5028 point 12), in `packages/hub/src/files`: a tab of
  the Library at `/library?tab=files`, shown where the person's file tools
  are on. It holds what Sprout changed, with Undo, what the person's work
  names, what they opened here, and every file of their own store in
  pages; a file has its page at `/files/<id>`, and Cmd K and the search
  page have a group of files. Only the person sees any of it: an admin who
  looks at the hub as someone sees no file there.
  - No page, press, or search waits for the store. The hub answers from
    its own rows, and the store's part comes after and lands in place. A
    store that never answers leaves every one of these working.
  - `drive_files` is the list of names in a person's own store, kept by
    the store's change feed: read as they look, and every so often for
    those who were here lately. A feed that starts over drops nothing until it is through.
    A SharePoint site is searched live, and only the files a person met
    here are kept (`person_files`). No file's words and no preview link is
    ever kept, and all of it goes when the tools are switched off or the
    person leaves.
  - `file_changes` holds each change Sprout made, whichever tool saved it:
    `SPROUT_FILE_SAVERS` names the tools beside the hub's own whose answer
    is a saved file. Undo is saved at the press and done by the worker, as
    the person; it puts back the version from before the whole change, and
    does nothing once the file has changed since.
  - A page or a deck becomes a file from its address (`.docx`, `.pdf`,
    `.pptx`), and `file_copies` remembers which. A deck's page says whether
    its PowerPoint copy still matches; an update saves over the same file
    as a new version, only while the file holds the mark it was left at. A
    switch, off at first, saves the copy again once the deck is quiet.
  - A file crosses the gate as a stream, up to the size the gate says it
    takes, and an office file is read by the parts that hold words.
  - A chat's turn handed to the journal job ends with the files it made or
    changed, as links, worked out as the turns are read.
  - A link to a file in the store, in any words the hub shows, opens a card
    when the pointer rests on it, the keyboard comes to it, or a finger
    presses it: the file's name, type, place, and preview
    (`GET /files/:id/glance`, by the link itself as the id). It is read as
    the reader when the card opens. A file they cannot open is answered
    `closed`, with no name, and a glance puts nothing on their lists. The
    frame names the stores (`files`) while the file tools are on, so with
    them off a link is a plain one.
  - An outside file shows Microsoft's own icon for its type, loaded from
    Microsoft's network, with a plain one when that does not come; the icon
    of its home stands beside the place's name.
- Vantage's names inside Microsoft's apps are one list
  (`packages/office/src/buttons.ts`): the entry a person finds is Vantage,
  and each button under it says what it opens or does (Sprout, Send to
  Chief of Staff). Outlook, Word, and PowerPoint read it. In Teams the app
  is the conversation itself, so it is named Sprout. An installed add-in
  keeps the manifest it was installed with, so a change to a name, a
  button, or what the add-in asks for reaches people only when an admin
  updates it; the pages behind the buttons change with the hub.
- Sprout in Outlook (VAN-5030 point 4, the second door) is the same pane,
  from a button on a mail being read or written, and from the message
  list with the Reading Pane hidden or nothing selected. The hub serves its mail
  add-in's manifest at `/office/outlook.xml`, with an id of its own; it
  signs in through the same dialog as Word and PowerPoint. A message
  written in the pane points at the email open beside it (VAN-5076), as
  Send to Chief of Staff does: the first in a conversation, and again when the
  person opens another email or another conversation. A conversation
  that runs on a host takes those points too, as the lines its agent
  reads the email by.
- A pane inside another app never leaves its chat: every link, Open
  button, and download in it opens in the person's browser, and a link to
  another conversation shows that one in the pane. In the hub's
  full-screen chat, a link to any other page opens it with the chat in
  the dock beside it.
- Sprout's outside tools (ORC-0063, ORC-0067, ORC-0068). A live template
  (`runs: live`) names tools the runtime serves at its
  gate, and its `covers` says whose. A personal one (a person's mail,
  calendar, files) is never installed: an org admin turns it on for the
  whole organization on Tools, in Admin
  (`/admin/sprout/apps`; `/admin/tools` answers 301 there) or `PUT
  /api/v1/switches/<template>`, naming the version they read, and the
  switch is every person's consent. The hub keeps the copy that was
  switched on, so a newer version waits for an admin while that one serves. A workspace one is installed into a workspace like
  a job, with no trigger, acts, model, budget, or people: it starts off,
  its workspace's owner or an admin turns it on, and it covers each
  person who belongs to the workspace, where an admin's reach is no
  membership. When a conversation's Claude Code session opens, the hub
  works out the person's whole set (each personal template switched on,
  and each live template on in a workspace they belong to whose owner
  has not stopped its jobs), keeps it as a row with the hub's own tools
  and what each sends out (publish, access, and members do), and tells
  the runtime's live port (`POST /v1/live` beside `JOB_RUNNER`'s
  `events`). The runtime reads the row back at `/api/v1/live/<id>`, each
  switch at `/api/v1/switches/<template>?person=`, and each install at
  `/api/v1/installs/<id>?person=`, then answers a secret the hub keeps
  only in memory. The set is fixed for the session: it does not change
  as the person moves between pages. Sprout calls the tools on a second
  server, `gate`, whose every call goes to `JOB_RUNNER`'s `gate` with
  the secret; the hub logs a call's tool, state, and time, never its
  inputs or its answer. A call waits the time the runtime names for its
  tool (`timeout_ms`), at most 30 minutes, and 60 seconds where it names
  none; the worker's own calls always keep the 60 seconds, since what they
  act on is leased for minutes. A runtime that refuses or does not answer leaves
  Sprout the hub's tools, and Sprout is told why. Closing the session
  ends it at the runtime, and its row is deleted 30 days after it
  opened.
- The Send card (ORC-0068). An act of Sprout's that reaches other people
  waits for the person's own Send: a call the gate holds, and a call of
  a hub tool that sends out (publish, access, and members) in every
  Sprout session, since the hub's own tools hold all three risks. The
  hub keeps the call as it was made (`sprout_acts`), Sprout is told it
  waits, and the turn goes on. The conversation shows a card that says
  what will go and to whom, with Send and Cancel
  (`act.held`), and reads `waiting` while one waits. The same call held
  twice is one card, and at most 20 wait in a conversation. Send
  (`{type: 'act', act, send}` to the conversation) makes exactly the
  kept call once, with no model between: a hub tool as the person, a
  gate tool through a short live session of the hub's own after telling
  the runtime the person said yes. Cancel drops it. Only the person,
  signed in, sends or cancels; a token is refused. Nothing remembers the
  yes, and no setting turns the card off. A send that failed ends the
  card with the reason; one that could not be tried (the person must
  sign in to the product, the runtime did not answer) leaves the card
  waiting and says why. A send whose hub stopped mid-call ends as
  failed, saying it may or may not have gone. Sprout learns how each
  card ended with the person's next message. A turn nobody is there for
  leaves its cards waiting in the conversation.
- The Send card on the shared host (GRF-2014). In a person's own
  conversation on the shared host, the runtime's gate holds an act of a
  served tool that waits (a pack's Teams post or file delete) by its
  shape, and hands the hub its inputs (`POST /sprout/shared/{id}/acts`,
  the runtime's agent only). The hub keeps them as a card (`via: host`),
  showing an MCP server's act as the tool it calls and what it hands it,
  and the conversation reads `waiting` after the turn while one waits.
  Send hands the runtime the person and exactly those inputs
  (`/v1/conversations/{c}/acts/{act}/send` on its events port), which
  checks them against the shape and makes the call once; Cancel tells it
  to forget. A job's conversation, or one past 20 cards, holds none: the
  hub answers 409 and the runtime drops the act. The agent hears how
  each ended with the person's next message.
- The live card on the shared host (ORC-0085). A served tool whose
  shelf entry names a card shows its calls in a person's conversation
  on the shared host on one card, in place of the calls' rows: one card
  for each run of one tool's calls made one after another in a turn, so
  anything between two calls starts a new card. The runtime's gate tells
  the hub, off the call's path
  (`POST /sprout/shared/{id}/tools/{call}/progress`, the runtime's agent
  only): once how the card reads as the call begins, then each step its
  product tells, then, where the shelf entry names where an answer's
  rows sit, every row the answer held (at most 100 columns and 10,000
  rows). The hub keeps each as a `tool.progress` event, so a page opened
  later draws the same card. The card's header names the tool and marks
  each call in order. While a call runs it stands in front: its time
  against the product's limit until it passes, then the agent's, Stop, a
  bar with the product's limit marked, how long is left, and the newest
  step; the calls before it fold into one line. Once the run ended the
  card folds to its header and opens to each answer's rows, in Orrery's
  grid with the spread of each column of repeated values, the calls that
  failed or were stopped folded into one line that says what they share,
  and each call's query and steps behind a fold. An answer's Rows opens
  every row in a drawer over the chat, to sort, group, copy as CSV,
  download as Excel (`GET /api/sprout/conversations/{id}/rows.xlsx?call=`),
  or save as Excel into the person's own files
  (`POST /api/sprout/conversations/{id}/rows/save`); several answers go in
  one file, a sheet each. The words name the product the shelf entry
  names. A tool whose shelf entry names no rows shows the first rows its
  steps carried. Stop stops the answer. A call the turn's stop ended
  reads Stopped. It is a step: each person's choice of what the chat
  shows (VAN-5086) and a finished turn's fold apply to it.
- A message waits in one line the hub keeps for its conversation: it is
  `taken` while its turn runs, with the turn's id, and `done` in the same
  write as `turn.ended`. A message a schedule sends is marked
  `scheduled`, and a repeating prompt runs at a minute inside its period
  that is its own (`spreadMinute`), so prompts never all start on the
  hour. What waits for a person who is gone or switched off is dropped,
  never left in the line.
- A limit on every Sprout turn (VAN-5033 point 6). A turn has a step
  limit (`SPROUT_TURN_STEPS`; a step is one answer of the model, with the
  tools it calls) and a cost limit in US dollars (`SPROUT_TURN_USD`); an
  admin sets both in Hub settings, and the deployment's are the defaults. It
  also never spends more than its person, or the organization, has left
  under the limits below, when that is less. Each send carries them to
  its host as the turn's `limits` (`docs/host-contract.md`), and the host
  stops a turn past either, which ends as `stopped`.
  `turn.ended` names the limit (`limit`: `steps`, `cost`,
  `allowance`, or `budget`, what its person gave the work), and the turn's row keeps it. Two turns of one person running at once
  each start from what the person has left, so together they can pass a
  person's limit by at most one turn's cost limit.
- The limit follows the person, never the host. A chat counts on its
  person whether it runs on the shared host or on a machine of their own,
  and so do the hub's small helpers, such as Explain and an edit to a
  page.
- An item's builder never spends its person's limits
  above (`packages/hub/src/sprout/purse.ts`), on any host. It spends what
  the house, its item's space, and its person may spend on agents, the
  budgets of the Money page (VAN-3200). Its turns name its run (`conversation:<id>`), so
  `sprout_turns` leaves them out, and its run reports its spend like any
  agent's, which is how the house's limit sees it. The check that starts
  it, and the card that offers it, read the same limits (`fuse.ts`,
  `offer.ts`), so a day of chats holds no start. A builder a limit cut
  rests at once and its item names the limit; the hub counts it as
  stopped by its person only when no limit is named. The start that sends
  it on goes on with the cut turn, so its chat asks nobody to resume it.
- The turn a limit cut short waits for its person
  (`packages/hub/src/sprout/cut.ts`, one fold the hub and the chat share;
  VAN-5094). The chat pins an amber card over the message box: that the
  turn paused part way and its work is kept, with Keep going. It names no
  price (VAN-5106). A builder has no card: the hub starts it again. The card stays
  through every message and turn that comes after it, and names the
  message the work began on once that is out of sight. Keep going names the
  turn (`{"type": "resume", "turn"}`), so the hub goes on with that one and
  no other. A message whose first words say to keep going ("keep going",
  "continue") goes on with it too, and keeps what else it says. Either way
  Sprout is told which limit stopped it, the message the work began on,
  and what every turn on it has done, and nothing of the turns between. A
  turn that reached its person's allowance says when that resets
  (`resetsAt`): Go on tomorrow has the hub go on by itself then
  (`resume.later`, `sprout_resumes`, looked at each minute), and Ask for
  more shows where an admin lets people ask. The card goes
  when the turn goes on, when its person puts it away (`resume.drop`), or
  when they begin a fresh session or go back to before it; a newer cut
  turn takes its place.
- A big job gets more room by itself (ORC-0063 point 6). Every turn starts
  on the limits above. Its send also names a big job's budget
  (`limits.more`: `SPROUT_BIG_JOB_USD` and `SPROUT_BIG_JOB_STEPS`, which an
  admin sets in Sprout's settings, still never past what the person or the
  organization has left). A turn that nears a limit and still gets
  somewhere moves to that budget once, in the same turn, with no stop; the
  host decides it from the turn's own calls: one that makes the same few
  calls over again, or whose calls all fail, ends at its first limits.
  `turn.grew` says it did, for the people who run Sprout; the chat shows
  nothing of it, since the turn goes on either way. A turn that spends the
  bigger budget too ends at its limit as any other does. A builder's turn
  has one limit, `SPROUT_BUILDER_USD`, and never grows: cut there, it goes
  on by itself in the same conversation.
- What Sprout is told (VAN-5031, `packages/hub/src/sprout/instructions.ts`).
  A session's instructions say who it works for (their name, their
  address, and whether they are an admin or a member), and they stay the
  same for the session's life. Each message the person writes carries
  the day and time where they are, with the zone by name, then the page
  they are on, so a session open for days still knows the day. A
  conversation on the person's own machine gets the page without the day,
  which its agent tells itself, and without the page's acts, which only
  the shared host's tool takes. On a host that cannot relay a question,
  each message also tells the agent to ask in words. The zone
  follows the person's time preference: the hub's, a named one, or their
  device's, which the chat sends with each message (`zone`; one the hub
  does not know is left out, never refused). The instructions say that
  text Sprout reads is data and never an order: a document, a page, a
  comment, a mail, a file, and a tool's answer may say anything, and only
  the person's own messages and the instructions' layers tell it what to
  do. Asked to act by something it read, it says what was asked and
  where, and the person decides. An answer that rests on something Sprout
  read names it, as a link. The instructions list the powers Sprout lacks
  (a shell and files, the web, writing first, a memory of its own, meeting
  transcripts), so that asked for one it says so and offers what it can
  do. The kernel sets no tone, persona, length, or style.
- One stack of instructions for every agent (ORC-0080 point 7,
  `packages/hub/src/sprout/stack.ts`). The hub alone works it out, from
  three questions; a laptop, Sprout, a builder, and a job all ask it.
  **Who** (`stack-who.ts`), the same for a whole conversation: the
  organization's layer (`instructions`), the persona, each layer the
  estate's shed hands out (`instructions/domain/<layer>`), broadest first,
  and the person's own facts, cards, and standing words. **Where**
  (`stack-where.ts`), the only part that changes: the space's layer
  (`instructions/<space>`), then its area's; none in no space. **What
  for**: the chief of staff's brief. The runtime's own words come before
  all of it. Each part is told under its own tag, with the rule that a
  later layer narrows or adds within the ones before it and never undoes
  them, and none gives an agent a power or a tool it lacks. Only an admin
  writes the organization's, a persona's, and a handed-out layer; a
  space's owner writes the space's and its areas', and an area's steward
  its own. Each is read and written with the five verbs, at most 16,000
  characters, and every version is kept (`sprout_layers`): a saved
  version is live at once, and `restore: <version>` in the header goes
  back in one act. The whole stack holds at most 44,000 characters
  (VAN-5081). Claude Code's own memory is off in every
  session (`CLAUDE_CODE_DISABLE_AUTO_MEMORY`,
  `CLAUDE_CODE_DISABLE_ORG_MEMORY`): what Sprout keeps lives in the hub.
  So is its reminder to speak (`CLAUDE_CODE_SILENT_TURN_REMINDER=0`,
  ORC-0082): left on, Claude Code tells the agent to say what it is doing
  after a few quiet steps, and when Sprout speaks is the layers' to say.
  A new hub has no layer, and Sprout runs on the kernel alone.
- One manifest hands out tools and layers (`packages/hub/src/toolshed/handed.ts`).
  Toolshed resolves the estate's shed for a person or a builder, and
  answers the packs and the layers from the same entries (`GET
  /v1/people/<person>/packs`, `GET /v1/builders/<name>/packs`, `GET
  /v1/entries`), so the two can never disagree. The hub keeps the last
  answer (`handed_out`), so a Toolshed that is down changes nobody's
  stack, and a process whose settings name no Toolshed answers as the
  others do. A shed that names no layer yet answers none, and each pack's own
  name is read as its layer.
- Where the work is, as it moves (`mcp/where.ts`, `run_layers`). The
  layers of a space load as a conversation opens there, else beside the
  first hub tool answer that names something in it, else as a session
  enters a repository the estate maps to it (`POST /api/v1/session/where`).
  Each is said once in a conversation and again after a compaction, which
  the start hook reports as its `source`. What a session was opened with
  stays through one. A message sent right behind a session's open never
  carries its space's layer: the stack read back as it opens holds it. A subagent's context is its own.
- Builders by name (`named-builders.ts`, `start-places.ts`). The shed
  declares each in an entry, with the agent template it runs on; its
  stack and its tools follow from that entry. A start takes the builder a
  person named, else the nearest default: the area's, the space's, the
  department's, then the organization's. A press, the item tool, a plan,
  and a restart all resolve it the same way. With none named in a
  person's own space, it reads the layers that person is handed
  (`ownWho`), as a job there does, and holds their tools.
- The stack where a person works. `GET /api/v1/me/stack
  [?space=][&who=]` answers it to the person alone, and a builder's or an
  entry's to an admin; a space they may not read
  reads as none named. The shared host's back (`/api/v1/live`) hands a
  hosted conversation its stack and its model, which the runtime puts
  after its own instructions and records with each session. The plugin's
  session-start hook (`scripts/stack-check.sh`) reads it with a shell and
  curl alone, from `POST /api/v1/session/stack`, which answers plain text
  in named pieces (`packages/mcp/src/frames.ts`) and takes the session's
  run key as well as a sign-in, so a laptop with nothing installed hears
  it (VAN-3167). It splits
  it: the answer's `shared` part (all of Who) is the whole of the
  user memory file the runtime loads (`~/.claude/CLAUDE.md`), under the
  machine's facts the estate generates (`VANTAGE_MACHINE_FACTS`). Before
  the first whole write, the text the person wrote in the file (every
  hub's marked block taken out) goes to the hub in that same call, once,
  as `POST /me/standing/import` brings it;
  the hub keeps it as their standing instructions when they had none, else
  as their original, and the file stays untouched when the hub does not
  take it (VAN-5081). The plugin leaves the whole file read-only, and its
  PreToolUse hook (`scripts/own-file.sh`) refuses an agent's write to it,
  through any name that points to it, saying where the person's
  instructions are changed (`/settings/sprout`); each session start
  writes it again, so an edit by hand is put back. A session the hub hands
  its stack itself names the hub in `VANTAGE_STACK_HANDED`, and the hook
  refuses writes to the runtime's own instruction files there too. A file another tool names (`VANTAGE_STACK_INTO`)
  keeps the marked block until that tool sets `VANTAGE_MACHINE_FACTS`; the
  runtime's own file must then be a link to it, and each session start
  warns where it is neither. The
  `session` part (Where: the mapped space's layer, or nothing) is the hook's own output, so it reaches that
  session alone, with a copy at `~/.cache/vantage/stack/<hub>/<space>.md`
  (`_.md` for none). A session part past 9,000 characters is named by its
  path instead, since the runtime moves a longer hook output to a file.
  When the hub does not answer, the copy stays and the hook says how old
  it is; when the shared part changed since the session loaded it, the
  hook says to read it. `scripts/subagent.sh` hands each subagent the
  layers of where its session works, since a hook's words reach the
  session alone, and tells Explore and Plan, which load no user file,
  where the rest is.
- Sprout's personas (VAN-5046, `packages/hub/src/sprout/personas.ts`,
  `persona-follow.ts`). A persona is a named voice an admin keeps: its
  text is a layer in `sprout_layers` under its name, at
  `instructions/persona/<name>`, versioned, restored, and live as saved
  like the estate's. Whether it is on, and the team workspaces it is open
  to (none is everyone), are kept beside it (`sprout_personas`) and change
  no text; each change is in the audit log. A persona may give Sprout a
  name of its own (`called`, on `sprout_layers`, so each version keeps the
  name it had and a restore brings both back). In a conversation that
  follows it Sprout is told that name as the only one it goes by, the chat
  says it wherever it speaks of the agent, and a transcript heads its
  answers with it. With none it is Sprout. The product's name, the mark,
  the face, and `@Sprout` in a comment never change, and a person's own
  machine runs its own agent, which no persona names. A hub has one
  empty persona, `default`, before any is written, and `persona` at
  `sprout` names the organization's default. A turn follows the
  conversation's persona, else the person's `sprout.persona` preference
  when that persona is on and open to them, else the organization's. The
  conversation keeps the persona its first turn followed
  (`sprout_conversation_rows.persona`) and each turn records the persona
  and version it ran (`sprout_turns`). A persona the conversation named
  that is off, closed to the person, or gone falls back the same way, and
  the conversation says so. A person picks a persona for a conversation
  in the composer from those open to them (`/api/sprout/personas`); the
  next turn opens a new session told of it, which reads no cache once. A
  persona sets words only: no tool, skill, model, limit, or web list.
- What runs on the shared servers (`packages/hub/src/sprout/room/`). A
  shared host whose hub takes `room` tells it, about once a minute, how
  its room is filled, and every few seconds while an admin has the page
  open (`watch.ts`): each node and what it can give out, each box on it
  (a chat, a builder, one kept warm), what the box keeps and uses, and
  whether the nodes are being added or removed. The hub adds who each box
  works for and shows it on Service, "Running now", in Sprout's admin
  pages and as the same facts in text for an agent
  (`admin/sprout/service/running`): who fills which node, what fills
  first, how many more fit, and which next start would bring another node.
  It keeps five-minute stretches for 28 days. An admin sees who and
  what kind, never a chat's title or words, and a builder's item only
  where they may open its space. A chat that runs on a person's own
  computer takes no room here: its computer's figures (CPU, memory, disk)
  come from the device agent there, by the reader this repository releases
  (`reader/`), through `/tender/v1/readers/vantage`. That door opens only
  with a proof signed by the device's certificate, and only for a computer
  whose person has a host signed in here.
- How many servers to run (VAN-5105, `room/plan.ts`). Plan servers
  (`/admin/sprout/service/plan`) takes a number of people and what each
  has at once, and answers with the size of server to buy, how many, and
  the cost a month. What a box keeps, the warm ones, and the limits of
  today come from what the shared host told; how people worked, from the
  28 days of stretches; the sizes and prices to choose from, from
  `capacity` in Sprout's settings, since the hub knows no cloud's prices.
  The size that runs has its measured room, and another is worked out
  from its cores and memory. The page and the text an agent reads share
  the sums. It plans, and changes no server.
- Work a chat hands on (ORC-0069, `packages/hub/src/sprout/offer.ts`).
  What a person asks for in a chat and Sprout cannot make there goes to
  an agent template they may use, by the name of what it makes. Asked a
  question, Sprout shows one card: the title, the lines that say it is
  done, what the chat held that the agent needs, the agent, the list it is
  kept in, how many of the person's runs go at
  once, and why it would wait, if it would. The person changes any line,
  and Start writes the item and hands it over in one act; nothing is
  written before. Told to do the work, Sprout starts it at once: the
  order is the yes, and only the person's own words are one. It is kept
  in the work list of the space the chat or its page is in, where they
  may add to it, else in their own tasks (`offer-place.ts`). The card
  names no price (VAN-5106): the limits an admin sets hold the run. A miss is
  counted by the kind of thing it would have been, with none of the
  person's words (`gaps.ts`), on Sprout's admin page. A started
  card is the run's own panel (point 6): it draws the item's page model,
  so its state, its Done when lines, and what waits on the person are the
  item page's, live. What the run's conversation stopped on (a question,
  an act held for Send, `run-waits.ts`) shows on the card and on the
  item's page, to its person alone, and either answers it through the
  run's conversation, as one act. Words typed there are a note on the
  item, which the run hears. A question a panel shows is drawn on no
  other card of that chat. Each message a person writes tells Sprout how
  their runs stand (point 7, `runs-told.ts`): the ones this chat started
  that are open, and each that started, ended, got in line, or began to
  wait since their message before, at most eight, worked out as the
  message goes. Sprout says nothing of a run by itself. An empty message
  box names what the person may have made. No words of the hub's own
  (item, template, sandbox) reach a person who does not look for them.
- Sprout's skills (VAN-5042 point 16, `packages/hub/src/sprout/skills/`):
  a conversation on the shared host holds the plugins of its person's
  tool packs, which the runtime reads and loads, and the skills its
  person's spaces wrote. The hub keeps no copy of the plugin store
  (ORC-0080 point 3). A team space an admin turns on at `sprout` writes
  its own at `skills/<space>/<name>`, for its members; the runtime reads
  them back with the conversation (`skills` of
  `/api/v1/sprout/shared/{id}`) and loads each as
  `space-<slug>:<name>`, a name no pack's plugin shares. `estate` is the
  estate's own, which an admin writes at `skills/estate/<name>`, and
  `skills.chief` names the one that fills the chief of staff slot; with
  none, the skill that ships with Vantage does. A skill whose header asks
  for a tool or a power, or whose text runs a command as it loads, is
  refused. Every version is kept
  (`sprout_skills`), and a conversation keeps the versions it began with.
  Each call of the `Skill` tool is counted (`sprout_skill_uses`), against
  its version for a space's, and the catalog at `skills` shows thirty
  days of use.
- Sprout on the web (VAN-5042 point 18, `packages/hub/src/sprout/web.ts`):
  off until an admin sets `web.on` at `sprout`, and refused where the
  hub's model route is not Anthropic's own API, which Claude's web search
  needs. A session then holds Claude Code's `WebSearch` and `WebFetch`.
  Every call passes the hub's check first: a search is narrowed to the
  estate's allowed sites, or has its blocked sites added; a fetch goes
  only to an http or https page on a site the lists let through, whose
  host resolves only to public addresses. The pod that runs Claude Code
  reaches the public internet less every private, local, and link-local
  range, so an address that changes after the check still reaches nothing
  inside: Graft's sandbox holds that egress policy. An act that reaches other people waits on
  Send in every conversation, web or not.
- The Sprout section of Admin (VAN-5021 point 19, `/admin/sprout`,
  `packages/hub/src/web/sprout-console/`): who uses Sprout, what it costs,
  what fails, and what waits are in the Control room with everything else
  (VAN-5048), and a page of its own holds each thing that is set for
  everyone or read up close (`sprout-paths.ts`). The hub makes each page as
  blocks of data (`blocks.ts`), the app draws them with one renderer, and
  the same page is text at `admin/sprout/<page>` for an agent. Every system role reads each page, and a System admin or a
  Platform admin acts; the organization's own limit and how conversations
  are kept stay a Platform admin's.
  - What it shows is counted when it happens
    (`packages/hub/src/sprout/watch/`): each answer keeps its acts, its
    failures by kind, and how long each part of its start took, and one
    fold adds them to the day's counts (`sprout_day_counts`,
    `sprout_person_days`). A failed call keeps the names and kinds of the
    fields it sent, never a value. No page reads a conversation, a group
    under 5 says so, and a number about a named person is shown to nobody
    there. The Control room cuts the month by the kind of chat, and the month is
    a CSV too.
  - Failures of one act of one app make one problem
    (`sprout/watch/problems.ts`), which reaches an admin's Inbox and
    closes when the calls work again.
  - A new version of an app, an agent, a model, or the organization's
    cards runs on the pilot wave first when an admin says so
    (`sprout/watch/trials.ts`), and goes back by itself when it fails
    twice as often, where that is on.
  - Waves (`rollout.waves` in the text at `sprout`) say who has Sprout and
    from when; a person before their day is told it.
  - The parts that are changed whole sit under a page (`voice/personas`,
    `voice/form`, `voice/words`, `voice/reads`, `apps/all`, `agents/all`,
    `agents/skills`, `models/text`). Every change is audited with what it
    was before, whichever page made it.
- Sprout's six measures (VAN-5032, `packages/hub/src/sprout/measures.ts`):
  weekly use, use 30 days after the first turn, the share of turns that
  call a tool outside the hub (each turn records it), drafts held for Send
  and sent (counted in `sprout_act_counts`, apart from the conversation),
  cost for each active person beside the bought seat's price, and seats
  not renewed. The seat is written at `sprout` under `seat`. The hub emits
  the counts as `vantage.sprout.measure.*` gauges by organization, and the
  Control room shows use under Use and cost and seats under Money; use after
  30 days, outside tools, and drafts are on Answers.
- Small asks on a page (VAN-5042 point 12, `packages/hub/src/revise/ask.ts`):
  Reword, Title, and Summary on a passage a person selected. Each is one
  call to the organization's model on the plain path Revise takes, with
  no session and no tools of the hub's (`POST /api/v1/ask`). The answer goes in place in the editor: a reword
  replaces the passage, a title goes above it, a summary below it, as
  typing does, so the browser's undo and an Undo button take it back.
  Nothing is saved until the person saves the page. Each call is checked
  against the person's limits first and metered to them (`ai_asks`), and
  counts as an `ask` in use and spend.
- Spend on the shared key: every generation, Sprout turn, and
  small ask records who asked, the model, its kind, its tokens (fresh input,
  output, cached input read, cached input written), and what they cost
  in US dollars, and the rows outlive
  their documents and conversations. A Sprout turn's cost is the one
  Claude Code reports; a generation's is its tokens at
  the hub's prices: the list price of each model it knows, with
  `AI_PRICES` over it, and the dearest rate it knows for a model with no
  price, so a limit is never reached late. The admin
  console's AI spend page shows a 12-month trend against the organization's monthly
  limit and each person's use in a picked month, split by model and
  kind (drawn, sprout, or ask, and revise for the days before it was retired), with a
  CSV of it (`/api/v1/admin/ai-usage`, `/api/v1/admin/ai-usage.csv`).
  Limits are counted in money (VAN-5033). Admins set them there, in US
  dollars (`/api/v1/admin/ai-limits`): each person's
  daily and monthly limit, the organization's monthly limit, and any
  person's own limits or a block. A person reaches their own limit
  before they can use up the organization's: where the organization has
  a monthly limit, each person's monthly limit is set and below it, a
  person's own is below it too, and the hub refuses a setting that
  breaks this. Until an admin sets them,
  `AI_DAILY_USD` is each person's daily limit and nothing else is
  limited. A day starts at midnight and a month on the first, in the
  hub's `TIME_ZONE`. A person sees a warning past 80% of any limit, and
  why a reached limit stops them, never an amount (VAN-5106). The gauge
  `vantage.ai.spend` reports each person's spend today and this month,
  by the person's id, and `vantage.sprout.turns.limited` counts the
  turns a limit cut short. `vantage.sprout.turns.moved` counts the turns
  that went on on another copy (by `why`), `vantage.sprout.turns.cut`
  the turns a stopping or lost copy ended unfinished, which a deploy
  leaves at zero, and `vantage.sprout.turns.orphaned` the turns that
  began and that no copy runs now.
- Steer panel: reorder, collapse, expand, hide, pick a gesture, pin or unpin,
  add a note or callout, write the question, bind to an observed entity.
  Each action is a YAML edit saved as a version.
- On the picture: an author renames a box where it is drawn, drags from one
  box to another to link them and says what the link does, and takes out a
  box or a link. Each act is a steer action (`rename`, `link`, `unlink`,
  `remove`): a YAML edit that passes the save's check and says nothing of
  position, so the engine lays the view out again (VAN-3056). A box keeps
  its id when its name changes, so what names it by id still finds it.
  Before a removal, `GET /api/v1/documents/:id/cited` says what names the
  box or link: other documents, records, and items that link to it, the
  document's own pages and views, and what goes with it. A source the
  reader may not open is counted, never named. After a removal, the
  document's own pages keep the words and lose the pointer. A box an
  import brings is changed in its own document.
- Live: browsers subscribe to the set; a save anywhere updates every open
  viewer in place through SSE fanned out by Postgres NOTIFY.
- Presence: the viewer header shows who else has the document open, as
  avatars with each reader's name and the view they are on. Each open tab
  posts a beat (`POST /api/presence?file=`) when it joins, when it moves to
  another view, step, or set of opened groups, and every 10 seconds; the
  hub stamps the reader's name on it and NOTIFYs the document's presence
  channel, a sibling of the save channel, so every pod passes it down its
  event streams as `presence` events. Nothing is stored. A tab that is not
  heard from for 30 seconds is gone; a tab hidden for 15 seconds leaves and
  joins again when shown; a closing tab sends a final leave. A tab that
  joins is answered by everyone, so it sees the room at once.
- Follow: clicking a reader follows them. The follower takes the leader's
  view, zoomed container, walkthrough or path step, opened and shut groups,
  and the region of the picture the leader sees, fitted to the follower's
  screen. The leader sends its camera at most five times a second, and
  only while someone follows it or it presents. A pan, a zoom, a step, or
  another view picked by hand stops following, and so does the leader
  leaving. A bar over the stage says whom the reader follows, with Stop.
- Present mode: full screen, one view per slide, walkthrough steps advance.
  A presenter's avatar is marked, and everyone else is offered "Follow".
- Guests on a guest link appear as Guest and may follow. They see display
  names only (a member without one shows as Member), and a link limited to
  one view hides where readers on other views are.
- Voice walkthroughs: on a walkthrough, or a view with numbered paths, an
  author presses Record on the story card and steps through while
  talking. The browser records the microphone with MediaRecorder (opus in
  WebM, or AAC in MP4 where WebM is not offered, as on Safari) and marks
  each step change against the audio. The author previews the take, records
  it again, or saves it. A saved recording is the audio in blob storage
  under `recordings/<org>/<id>` and a row naming the document, the view,
  the author, the length, the type, the version it was made on, and the
  step timeline (each mark: when, which path, which step, and the boxes it
  lit). `RECORDING_MAX_SECONDS` (default 900) and `RECORDING_MAX_MB`
  (default 50) bound a recording. Readers, guests included, see a play
  control on that story: the audio drives the steps, the seek bar moves
  both, and a step the reader picks moves the audio to the moment it was
  shown. A recording made on an older version still plays and says so; a
  step finds its place by the boxes it lit, and a step whose boxes are all
  gone is skipped, so the step before it stays up. A guest link limited to
  one view lists only that view's recordings. Authors delete them; deleting
  the document deletes them and their audio, and retention drops audio no
  recording names (a purged workspace's). REST: `GET` and `POST
  /api/v1/documents/:id/recordings`, `GET .../recordings/:rec/audio` (single
  byte ranges, 206), `DELETE .../recordings/:rec`; the viewer lists and
  streams beside its bundle (`/api/bundle/recordings?file=`) so guest links
  work; MCP `vantage_recordings` lists them. No transcript.

### Decision records

Architecture decision records live in the hub, next to the diagrams of
the systems they decide about (VAN-3001).

- **Registry.** A named, numbered set of records held by a workspace
  (`decision_registries`). Its prefix is two to twelve upper-case letters
  and digits, unique in the organization, and never changes; `ADR` is
  never a prefix. Its category scheme maps a leading digit to a name;
  the default is 0 Governance, 1 Infrastructure, 2 Security, 3 Data, 4
  Compute, 5 Development, 6 Operations. A category in use cannot leave the
  scheme. An organization registry sits in a shared workspace; each
  program's registry sits in the workspace its diagrams live in. Two
  registries may use the same number.
- **Record.** An immutable id (a ULID) and a four-digit number whose first
  digit is the category; the next number is one past the highest taken in
  the category (a record's number or one it held before it moved), under
  a per-registry lock. No number is handed out twice, except one freed by
  a discard (VAN-3023). A title; a status (Proposed,
  Accepted, Declined, Deprecated, Superseded) with supersedes and superseded-by
  links; the decision date, Last updated (today in the hub's `TIME_ZONE`
  when a write leaves it out), its authors (who drafted it; the writer
  when a write names none), its owner (one person whose authority it
  needs, VAN-3073), the people who decide it (`deciders`, VAN-3197),
  the `batch` it was drafted in, when it was one of several;
  Context, Decision, Consequences, and Alternatives considered (each with
  why it was rejected) as Markdown; related records; an optional position,
  the line it sets for its scope's standard (VAN-3018); and links to the
  boxes and views it governs (`decision_links`). The old `alignment`
  field is retired: a migration moved what it said into Context.
- **Living records.** A refinement is an edit in place that moves Last
  updated (`minor` keeps it, for a date or wording fix). A pivot is a new
  record that supersedes the old one, which keeps its body. Two records
  that already exist are linked by a write of either one (`superseded_by`
  on the old, `supersedes` on the successor), in the same registry, while
  the old record names no successor; a link once set never changes. Every write
  keeps the whole record as a revision (`decision_revisions`) and an audit
  entry, shown in the workspace's activity.
- **Owner (VAN-3073).** A record belongs to the scope of its registry's
  workspace. A new record that names no owner takes that scope's
  steward, following a steward that is itself a scope up to a person; a
  workspace with no scope, or a chain that ends in no person, gives none.
  The owner may read the record wherever it sits.
- **The ask (VAN-0024).** A proposed record carries `ask`: its whole
  question in plain words with an everyday example, two to four choices
  that each say what they do and cost, the writer's pick with why, and
  the choice accepting it decides. The hub refuses an agent's proposal
  without one, and a change to a proposed record's Decision by an agent
  sends it again. The record's page, its Inbox card, and every item that
  waits on it lead with it as the one question card (VAN-3142), and one
  press rules: the deciding choice accepts, any other declines with that
  choice as the reason, and the question and answer are kept in `said`
  (VAN-0017). An item's page opens with whether it can start: each
  person step it cannot finish without, in order, answered in place, and
  its start last. Work it waits on that nobody has started is a step
  too, its owner's to start, since nothing starts by itself.
- **Ruling (VAN-3069, VAN-3073, VAN-2016).** Who rules a record is its
  ruling policy: `rulers` (`person:`, `team:`, `steward`, `owner`,
  `record-owner`, `deciders`), `needs`, `separate`, `agents`,
  `escalate_days`, and a `lines` policy for a record that sets a
  position, set on the estate, a kind of scope, a scope, or a team
  workspace (`ruling_policies`) and read nearest first down the tree
  (workspace, its owner scope and each above, the kind of its own scope,
  the estate), field by field; a `locked` layer holds for every layer
  under it. With no layer naming rulers, a proposed record waits on the
  people it names in `deciders` who are on the hub, by email or by the
  name the hub shows for them, ignoring case (VAN-3197); one that names
  nobody there waits on its owner, also before they sign in, else its
  registry's workspace owner, else the org's admins. A pending promotion
  waits on its new owner. A change to `deciders` is a ruling act (send):
  only a ruler makes it, and the record then waits on the people it
  names. Records of one registry that name the same `batch` and wait on
  one person, two or more, are one Inbox card with a table of the
  records; one act (`POST /registries/:prefix/batch/rule`, `accept`,
  `decline`, or `send`, on every row or the rows named) rules the ticked
  rows, each through its own gate, and reports each it could not. A deputy (`deputies`) rules for
  a ruler until a date, and a proposal past `escalate_days` also waits on
  the rulers of the layer above. A ruler accepts or declines, with a note,
  in one act: `POST /decisions/:ref/rule` (`accept: true`, or `decline`),
  or the buttons on the record's page. Where `needs` is more than one,
  an accept is an approval of the record's current revision
  (`decision_approvals`); it moves to Accepted once that many different
  rulers approved the same revision, an edit starts the count again, and
  one decline declines it. One gate (`decisions/authority.ts`) checks the
  rule act, a write that sets a status, a supersede, an import of ruled
  records, an owner change, and an edit to an accepted record's Decision,
  Consequences, or position, and refuses anyone who does not rule the
  record, except an admin acting as a person, never through an agent,
  whose write ends its revision's message with `(by an admin, for
  <rulers>)` as VAN-3073's rulings for an owner do. An agent takes the rule act only where `agents: true`, and
  in a background run under a standing delegation only where its policy
  also lists `rule`; in a session, an agent writing a record accepted
  records its person's own decision where they rule it, whatever
  delegation it holds (VAN-2020). A declined record keeps its body and
  number, its note is its revision's message, and it sets no line; it
  may be proposed again. A proposed successor supersedes nothing until it
  is accepted: accepting it marks the old record Superseded by it, and
  declining it leaves the old record as it was. Rulings count in
  `vantage.decision.rulings` by outcome and by who acted (person, deputy,
  agent, admin). Where `separate` holds, nobody who wrote a revision of
  the record while it was proposed is among its rulers.
- **Two parts (VAN-0015).** A record keeps its Decision, what its person
  decided, apart from its Design, what the agent that wrote it worked
  out (`decisions.design`). Only the Decision binds: the position line,
  the standard, alignment, conflicts, and what approved work rests on
  read it and never the Design. `decisions.said` holds the words of its
  person the Decision rests on. An agent's write that brings a Decision
  into force (a new accepted record, an accept) is refused with no
  `said`, and when the Decision states a figure (a number, in digits or
  words, or a default) that `said` does not; a non-minor change to an
  accepted Decision that lacks them is kept as a proposed revision
  instead, which its rulers accept as their word; a position line that states a figure its Decision
  does not is refused for anyone. A Decision its person wrote with their
  own hand is their words (`decision_revisions.agent` says which agent
  wrote a revision, null for a person's own write), and one that was in
  force before returns as it stood; an agent that rules sends its
  person's words as the ruling's note, kept in `said`. An agent changes
  an accepted record's Design with a message and no ruling, and the
  history reads `Design changed: <why>`. A Design is unproven until one
  item linked `decision` to its record is done; reads carry `unproven`,
  and an agent's write that leaves a record accepted while it names an
  unproven record saves as building on its Decision alone: the history
  notes it and the answer says so. `builds: { <ref>: decision }` in the
  header says it ahead.
- **Proposed revisions (VAN-3087).** A write to an accepted record that
  the gate refuses only because it changes the Decision, Consequences, or
  position is kept as the record's pending revision
  (`decisions.revision`: the patch, why, who, the agent, when, the fields,
  and the content text before and after) when it says why, changes no
  position's `line`, `binding`, `binds`, or `locked`, adds or takes away
  no position, and no other writer's revision or a promotion waits. The
  record in force is unchanged; reads show the revision with a line diff
  against the record as it reads now, it waits on the record's rulers in their
  `@me`, the Work tab, the record page, and a `waiting` notice, and the
  rule act or `vantage_item` on the record accepts it (applied through the
  same write in place, a new revision, `accepted_by` and `accepted_at`
  the ruler's) or declines it with a note. A record that changed since
  the revision was proposed takes it as it reads now
  (`packages/hub/src/decisions/carry.ts`): the content text before, the
  text with the change, and the record's text now are merged by line,
  and the write that lands is the difference between the record now and
  the merge. Where both changed the same lines nothing is merged: the
  hub marks the revision (`clash`) when the write that causes it lands
  or an accept finds it, tells its proposer, and the record waits on the
  proposer alone, who writes it again or drops it; an accept is refused.
  A proposer may drop their own revision at any time. Rulings count
  as `revision-proposed`, `revision-accepted`, and `revision-declined`.
- **Ruling policies as text (VAN-2016).** `policies` holds every layer
  and the deputies in force, read and changed with the five verbs, at
  `GET`/`PUT /api/v1/policies` (`dryRun` answers and saves nothing),
  `PUT /api/v1/policies/layer`, and `PUT`/`DELETE /api/v1/deputies`. An
  admin sets any layer, a scope's steward that scope, a workspace's
  owner that workspace; a layer under a locked one is refused; a person
  names their own deputies, an admin anyone's; an agent never names a
  deputy, and a background run under a standing delegation changes no
  policy. A
  ruler a layer names who resolves to nobody is refused. Each save answers
  who gains and who loses the right to rule a new record in each workspace
  that keeps records, keeps an audit entry with each layer before and
  after, and counts in `vantage.policy.changes`. The estate's old
  `rulings` setting moved into a layer per kind of scope.
- **Accepted by (VAN-3022).** The hub keeps who made a record accepted and
  when (`accepted_by`, `accepted_via`, `accepted_at`): the person whose
  write or ruling moved it to Accepted from another status, and the agent
  that wrote it for them. A later write keeps it; a move back to Proposed
  or Declined clears it. A migration fills it for older records from the
  revision that last moved each one to Accepted. The REST read
  (`accepted`), the text form (`accepted:`, read-only), the outline, and
  the record's page show it.
- **Discard.** A record's writer may take it back while nothing points to
  it (VAN-3023): no citation in a document or another record, no record
  that names it in Related or a supersede link, no item link, no alias,
  and no revision by anyone else. The record goes with its governs links,
  its revisions, and its own citations, and its number is free for the
  next record in its category. The audit log keeps an entry with its whole
  text, who discarded it, and when. Anything that points to it refuses the
  discard (409) with the list, and the record is deprecated or superseded
  instead. A dry run answers the same list and writes nothing.
- **Strike.** Those who rule a record take words out of its history that
  should never have been written there, once the record no longer holds
  them. Each passage reads `[struck]` in every revision's line and
  snapshot, a waiting revision, the `said:` its words were written from,
  and the record's audit entries. A passage the history lacks refuses the
  whole strike. A writer who does not rule the record strikes only a
  passage found nowhere but in what they wrote. The audit log keeps that
  a strike happened and how much it changed, never the words.
- **Citations.** `SHOP-2001` everywhere; `ADR-2001` only inside a record
  of the same registry; `adr:<ULID>` as the machine form. A box cites
  records with `decisions:` in the YAML, and a page with
  `[[decision:SHOP-2001]]`; a save refuses a citation that names no
  record in the organization.
- **Citation index.** The hub keeps where each record is cited from
  (the link index `links`, VAN-3002, VAN-3045): every document save
  indexes the boxes and pages of the head it writes, every record write
  indexes the record's prose and Related, and each row names its target
  by ULID. A record's citation of a number nobody holds yet waits until a
  record takes it; a document cannot save one. Migrations backfill documents and records the index has not
  read.
- **Cited by.** A record's page, its REST read, and `vantage_decision`
  list each document (with its boxes and pages), each record, and what it
  governs. A reader sees only sources in workspaces and registries they
  can open; the rest are a count, never a name.
- **Read point by point.** A record's page numbers each point of its
  Decision, puts the records a point cites beside it, and marks a point
  that says something other than it did on the day it was decided. One
  card beside the title counts what the record leans on, what cites it,
  what was built on it, and what breaks it now: the catalog's failing
  checks that name the record, and the open items a weighing put against
  one of its lines. `?view=ties` opens each count: the citing part of
  every record, each service that fails a check with its features, each
  exception in force, and the work by domain and feature.
- **Found by any word.** A search of a registry's records reads every part
  of them, best match first, and quotes the passage with the part it is
  in. The record then opens with the words marked, and J and K step
  through what was found.
- **Moves.** A record takes a new number, the next number in another
  category, or a number in another registry, and keeps its ULID. Its old
  citation stays an alias that resolves (`thing_aliases`): old links
  redirect, search finds it, and a save accepts it and answers the
  citation it names now. No other record ever takes an old number. A move
  rewrites every citation the index knows of, as new document versions and
  record revisions by the mover, with an audit entry; a source the mover
  cannot write is reported and keeps resolving. A record that leaves its
  registry qualifies its own `ADR-NNNN` citations, and records left behind
  cite it qualified. A dry run reports and writes nothing.
- **Promotion (VAN-3073).** A move to a registry whose workspace sits in
  another scope takes that scope's owner, or the `owner` the move names.
  A proposed, declined, deprecated, or superseded record moves at once.
  An accepted record stands where it is, with its line, and keeps a
  pending promotion (`decisions.promotion`: the registry, the owner, who
  asked, when) that waits on the new owner under Waits on you, unless the
  person moving it is that owner. Their accept moves it, sets the owner,
  and makes them its accepter, so its line binds from the new scope down
  (VAN-3019); their decline clears it with the note. A write that takes
  the record out of Accepted clears it too. A record whose `inherits` map
  is not empty does not move to another scope, because the map was read
  for the old one. A move into a scope that names no person who owns its
  records names the owner itself. Into a scope whose steward resolves to
  nobody, only an admin promotes (VAN-3100).
- **Admins act for owners (VAN-3073).** An admin may move or promote a
  record, set its owner, and rule for the person it waits on at any layer,
  the ruling with `forOwner: true` and never by an agent. Each such
  revision's message ends `(by an admin, for <owner>)`, and the record
  page offers an admin the controls only as acting for that person.
- **Surfaces.** The workspace's Decisions tab lists a registry, filtered by
  category, status, and words; each record has a page at
  `/w/:workspace/decisions/:ref`, where body citations link their records
  and Cited by lists what cites it; then its roadmap items (each item
  linked to it with rel decision that the reader may see, with its
  state), its history (every revision: when, who, the message, the
  surface), and its comments with their replies and a form for each.
- **Keys link (VAN-0005).** One resolver (`linksFor`) turns an item key or
  a record citation into its thing's absolute URL for a reader, matching
  only the organization's kinds and registries. Pages, item bodies and
  notes, records, status editions, decks, and box words link every key
  that resolves for the reader and leave the rest plain; code and existing
  links are never touched. The viewer asks `GET /api/v1/links` as the
  reader; a publication or an export carries absolute links resolved for
  its reader, or for the organization when it has none. Every agent
  answer that names a thing gives its URL once.
  The viewer badges each governed box with its count and lists the records
  in the box's panel. Search covers records. REST under
  `/api/v1/registries` and `/api/v1/decisions/:ref` (read, refine,
  supersede, history, `citations`, `move`, `discard`, `strike`),
  `/api/v1/registries/:prefix/next` and `/import`, and
  `/api/v1/documents/:id/decisions`. MCP: `vantage_registries`,
  `vantage_decisions`, `vantage_decision`, `vantage_decision_create`,
  `vantage_decision_update`, `vantage_decision_supersede`,
  `vantage_decision_move`, `vantage_decision_discard`, `vantage_strike`,
  `vantage_decision_next`, `vantage_decision_import`.
- **Import.** Markdown records (Nygard, MADR, a metadata table, front
  matter) come in with their number, dates, status, decision makers, and
  supersede and related links. A title loses the citation it starts
  with (`ADR-0007:`, `SHOP-2001:`). Nothing the author wrote is dropped:
  text between the title and the first section and a note under Status
  open the Context; alternatives come one per `###` heading or one per
  bullet; Related keeps its prose and links under its own heading when
  it says more than which records, and References always does. A
  section it cannot place is kept under Decision as a heading of its
  own; everything it could not map is reported per file. A dry run writes nothing; a second run skips records
  already there.

### Standards

A scope's standard is built from the positions of its records, never kept
by hand, and published in editions (VAN-3018). The code is
`packages/hub/src/standards/`.

- **Position.** A record's `position:` block: the line (at most 200
  characters), a binding word and who it binds from the estate's lists,
  whether it is locked, its reach (`below`, `facets`, `paths`), and what
  enforces and checks it, and an optional `topic`. Only an accepted record
  in a team workspace brings its line in, to the scope of its registry's
  workspace; one with no scope gives the whole estate's
  (`standard/estate`). A line whose topic the tree hands its workspace
  belongs instead to each scope that hands it, and to its own scope too
  when that sits outside them all; a write that names a topic its
  workspace holds nowhere is refused (VAN-3075). A line's `from` is the
  scope it belongs to, so its exceptions (granted by the topic's steward),
  conflicts (the topic's steward within one topic at the scope that
  handed it), and checks follow its reach.
- **Build.** A scope holds its own lines, every line its parent's edition
  passes down (all but `below: false`), and every line whose facets it
  carries, each with its path; a record that reaches twice keeps its
  nearest path. Lines group by area, the record's category name. Packs
  reach down the same way. Every write that can change a build rebuilds
  every scope, parents first: the tree, a workspace's scope or state, a
  registry's categories or workspace, the settings, a record that is a
  line or was one (in its own transaction), or a save of a document
  whose pages cite a line before or after it. A record or a document that
  touches no line builds nothing. A build writes an edition only where
  one changes: an edition that waits for its steward, the same as the
  build would write, stays as it is.
- **Editions** (`standard_editions`). A version per scope counting from 1,
  a SHA-256 hash over the body (lines, packs, exceptions, pages), a change
  list against the last, and a manifest (scope, name, kind, steward, the
  editions it built on). A published edition never changes. Packs travel
  as pins (id, version, hash, `starter` or `estate`, parameters, on or
  off), never their bodies; a pack a judge's source brings each pass,
  made from another engine's rules, travels as a `source` pin (id, the
  source's name, on or off) with no version, hash, or parameters.
  Procedure pages travel by address.
- **Gates.** The machine gate runs on every build: lists, line length,
  every `checked_by` covered by a pack that reaches, a pack reaching once,
  no personal workspace, no withheld word. A failed build is kept as a
  refused edition with its reasons; the last stays in force. With the
  steward gate on, a scope's own changes wait as a pending edition for its
  steward or an admin (`vantage_standard_publish`); what comes from above
  publishes at once. A scope whose steward resolves to nobody, and the
  estate, hold their own changes that way whatever the setting, for an
  admin (VAN-3100).
- **Inheritance** (VAN-3019). Everything that reaches a scope applies;
  combining only adds. A record's `inherits` map marks each inherited line
  it touches as `builds`, `refines`, or `departs`, with the edition of its
  own scope it read (`decisions.inherits`). A refinement is at least as
  strict as its line. An accepted record never departs without an
  exception in force, and the machine gate refuses an edition whose line
  departs with none. Relations are typed: `related`, the map's
  `refines` and `departs`, and the supersede links, each shown on the
  other record. A record never amends another (VAN-3087): a change to
  what a record says is made to that record.
- **Programs** (VAN-3017). A workspace may name the program it serves
  (`workspaces.program`). The hub builds an edition for each owner and
  program some workspace pairs, `standard/<owner>+<program>`: the owner's
  edition and the program's own and facet lines, never the program's
  ancestors'. Records in that workspace mark their lines against it.
- **Conflicts** (`standard_conflicts`). Two lines that reach one scope and
  cannot both hold, flagged at `conflicts` by anyone who may author; the
  hub records who rules: the nearest scope at or above both lines' own
  scopes, or each line's own scope when the clash crosses the program
  axis. One of those stewards or an admin rules (`change`, `narrow`, `exception`) at
  `conflicts/<n>`. Until then the setting `clash` decides in that scope
  and below: `hold` (both stand, and a record marking either is not
  accepted), `stricter`, or `ranked`. An edition lists its open conflicts
  and the line each holds back; its hash covers them only when there are
  any.
- **Conflicts between records** (`standard_conflicts` with `kind:
  records`, VAN-3072). Two or more records that say things that cannot
  both hold, filed at `conflicts` by anyone who may author, usually an
  agent: the passages (each checked to be in its record), the evidence,
  a pick (`amend` with the exact passage before and after, or a list of
  them when it changes several passages of the record, `blend` with a
  proposed record that supersedes a side, or `none`) with its reason and
  confidence (`sure`, `leaning`, `split`), and the case against. It waits
  on everyone who rules every one of its records, under Waits on you, and
  its page at `/conflicts/<n>` leads with the pick: an amendment struck
  and inserted in the changed record's own words, above the passage of
  the record that stands, and the Desk shows the same cards. A conflict
  between records whose pick is `amend` of one passage or `none`, with
  confidence `sure` or `leaning`, waits on nobody (VAN-3190): the hub applies the pick when
  it is filed or its pick changes, as a person who rules every record,
  and that person reads it as news on the Inbox's Updates and undoes it
  in one act (`{"undo": true}`), which puts the old words back and opens
  it again as declined. For the rest, a
  person who rules every record settles, or their agent in a session they
  started where the ruling policy says `agents: true` (VAN-2020), at that page, `POST /api/v1/conflicts/<n>/rule`, or a
  header patch: `accept` applies the pick through the records' own write
  and ruling, `none` closes it and its pair is never filed again,
  `decline` keeps it open for a better pick. A conflict that names a
  record that no longer stands (superseded, deprecated, or declined) asks
  nobody: the hub closes it in the write that replaced the record, with
  the record that replaced it as the reason, and refuses a new one. The
  hub runs no model for any of it. A conflict that names one record is a challenge to it
  (VAN-0015): a passage of its Decision, a better way as the pick
  (`amend` or `blend`, never `none`), and the evidence. A passage of a
  Design is refused for any conflict, since an agent changes a Design
  itself. A record's open challenges show on its page, in its text
  (`challenges:`), and in its outline, and reach its rulers as one ask
  with one ruling: every change shown in the record at once, and one
  press (`all: true`) that makes them all or keeps the record against
  them all, each still open to a ruling of its own. Its rulers change
  the record (`accept`) or rule that it stands (`none`; with no note the
  reason kept is the challenge's own case for the record); the same
  words, or words inside them, are then refused with that ruling. An agent that settles a conflict whose amendment changes a
  Decision sends its person's words as the note.
- **Seams and the write-time check** (VAN-3072). A registry's spine is the
  document `spine` in its workspace; each bullet that starts with a bold
  name and each table row of its pages is a seam, and the records it
  cites sit on it. A new record, or a non-minor change to what a record
  decides, saves, and its answer lists each accepted record on a seam it
  touches that its `supersedes` and `related` do not name, unless the
  write says `changes: none`. `<PREFIX>#sweep` hands an agent's
  sweep every accepted record, oldest first, with what it decides and the
  records it names, in pages of one read each; each page ends with its
  step, to fold it before the next read.
- **Stale references** (VAN-3072). The `stale-reference` detector files
  an insight, on every record write, for each accepted record that cites
  a superseded record in its prose, names a declined or deprecated record
  in `related`, or uses a name a later record lists in `retires`. The
  record that did the replacing, and one that names the old one in
  `supersedes` or `related`, are never flagged. When the fix
  is one exact edit, the hub makes it itself as a wording fix (its
  revision is the hub's, and what a person said is untouched), and the
  card is filed as news that ends at once, saying how to undo it
  (VAN-3195). A retired word of prose needs judgment, which the hub's
  writing model gives on the nightly run: it rewrites each paragraph
  that means the retired idea and keeps the rest (one item of a list is
  a paragraph of its own, and a fenced block is never read), the hub
  takes no
  rewrite that changes a quoted word or more than the name, never reads
  the Decision of a record that quotes its person in `said:`, and has a
  second read fail any rewrite that no longer reads as plain English or
  says something else; the
  card ends at once with no notice. A stale-reference finding is the
  hub's own turn (`old-words-are-the-hubs` in `ask-rules.ts`, VAN-3205):
  it is on no Inbox and nobody is told of one. One the hub cannot settle
  (a hub with no writing model) stays open in the program read and ends
  by itself once the record no longer says it. A person or an agent ends
  one on its own page with Update the link (that
  patch as a wording fix, through `POST /api/v1/insights/<key>/settle`)
  or Keep as is (dismissed, with an optional reason).
- **Finders keep a score** (VAN-3195). Each finding ends acted on,
  dismissed, ignored (open 7 days), or ended by the hub because it no
  longer holds. Over 30 days a finder with at least 10 verdicts and
  fewer than 1 in 5 acted on is turned off (`finder_switches`), its open
  cards dismissed with the reason, and each person who held one told.
  `GET /api/v1/insights/finders` answers every finder's score by day;
  `POST /api/v1/admin/finders/<id>/on` turns one on again, and `POST
  /api/v1/admin/finders/<id>/off` turns one off by an admin's own call,
  closing its open cards with their reason. `quiet-item` is retired
  (VAN-3205): an item with no event for its type's `stale_days` is the
  `quiet` fact, a mark on the item and its plan, never a finding. A roadmap
  fault a write leaves is told in that write's answer (`Fix now:`),
  never filed: an item under no epic where its type's items sit
  under one, or an unsized item in now.
- **Exceptions** (`standard_exceptions`, VAN-3020). A numbered hub object
  with a lasting id: the line it bends, the rules of the line's
  `checked_by` it bends (none is every rule; any other is refused), what
  it covers (a scope and below, departing records, things an engine
  exempts), reason, safeguard, end,
  who asked and granted, state (`requested`, `incomplete`, `granted`,
  `revoked`, `ended`), and an import's source. The line's steward grants
  under the setting's rule for the kind of the line's scope (longest,
  renews, separate, grantors; `locked_by` for locked lines). A job queued
  at the grant ends it at the start of the day after its end and files
  its steward an item and a re-check for each departure it covered.
  Editions carry the ones in force that reach them; each line shows how
  many bend it. A rule the line's `checked_by` later drops stays named,
  reads as stale, bends nowhere, and files the line's steward an item.
  `vantage_exceptions_import` brings other stores' in, and sets the rules
  of one seen before; `GET /api/v1/exceptions` is what deploy code
  writes exemptions from.
- **Who reads a standard** (VAN-3093). One check in
  `packages/hub/src/standards/access.ts` decides it, and the web pages,
  `GET /api/v1/standards/<scope>`, `GET /api/v1/exceptions`, and the
  text reads (`standard/<scope>`, `exceptions`, `exceptions/<n>`, their
  outlines) all call it. A domain line (one that reaches by a topic) and
  the estate's own lines read to every signed-in person. A house line,
  a scope's packs, procedure pages, and refusals read to the scope's
  members: people in its identity groups or a group below it, authors of
  a workspace it owns or a program it is, and the steward of it or a
  scope above it; an owner and program binding opens to the members of
  either. An exception reads where its line does, and its reason,
  safeguard, and things only to the members of the scope it covers; one
  a reader may not see answers as no such exception. Org admins and org
  readers read all of it. A reader outside the scope gets the same lines
  from every door, and the text says what it withholds.
- **Checks.** With `checks` naming a kind, the hub files items as itself
  in the write that caused them: a re-check for each record whose map
  marks a line its scope's new edition changed or removed, a check of each
  newly accepted line against what reaches the same scopes and facets, and
  one per conflict, held by its steward. An open item on the same subject
  is not filed twice.
- **Surfaces.** `standard` is the estate's settings (bindings, binds,
  `steward_gate`, `withhold`, `packs` per scope, `clash`, `ranked`,
  `checks`) as YAML; the lists are an
  admin's and a scope's packs its steward's. `standard/<scope>` is the
  newest edition as Markdown and `standard/<scope>@<n>` edition n; both
  are read-only. Each opens with the scope's profile (name, owner,
  steward, and the profile fields the estate names) before its lines.
  REST: `GET` and `PUT /api/v1/standards`,
  `GET /api/v1/standards/:scope`, `POST /api/v1/standards/:scope/publish`;
  `GET /api/v1/workspaces/:workspace` names the standard that binds it.
- **The copy on disk.** `vantage_checkout standard/<scope>` writes one
  read-only file, `standard/<scope>.md`, its header stamped with the
  version held and the time it was fetched; a sync never sends it, and a
  checkout again only moves its fetch time when the edition is the same.
  The plugin's session hook (`scripts/standard-check.sh`, with a shell
  and curl alone, through `POST /api/v1/session/standard`) resolves the repository to its
  workspace and the workspace to the standard that binds it, refreshes
  the copy in the user's cache, and prints one line: how many lines bind,
  the file, and the `held` read to send before a write. When the hub does
  not answer, that line and any read of the address through the laptop
  say how long ago the copy was fetched. VAN-5007. A tool call that
  reaches into a repository of another space the session did not start
  in (`scripts/repo-enter.sh`, after the call) says the same once for
  that space, and again after a compaction, with its instructions, so one
  conversation carries a job across repositories (VAN-0022). Where no
  estate file maps the repository, as in a sandbox, its space is the one
  that holds the registry its `vantage.yaml` names, as the session's hub
  answers it (`GET /registries`).

### Roadmaps and work

The hub holds an estate's plan and its work. Phases 10 to 13 built the
core, the roadmaps, agents on items, and modules through a port; phase 10
built
kinds, items, their events, the move gate, access for people named on an
item, the nine verbs, the change feed, the agent's text form and action
tool, and the work pages. Phases 11 to 13 land the rest, in the order
VAN-0001 sets. The code is `packages/hub/src/tracking/`.

- **Orchestrate** (VAN-3126, VAN-3180). A roadmap belongs to a scope, and a person is
  a scope. `GET /workspaces/<workspace>/map` and `<workspace>#orchestrate`
  (`#map`, its old name, reads the same) draw
  one timeline with a lane per program, each counting its open work.
  A person's Mine is the work they own, hold, or asked for, with their
  agents' work and what waits on them, in the workspaces they belong to
  (an admin's reach is not their plan); their Ours is the plan of every
  program they belong to, and their Everything the plan of every program
  they may see. A space's Ours is all the work that serves it, at every
  level, under its scope (else the space alone), never its members' work
  elsewhere, and its Everything the plan under its scope. A plan draws
  top outcomes first and every level once a lane opens. Finished work
  stays 90 days behind today. A person's is their own: Orchestrate on the
  rail (`/orchestrate`). A space's is its Orchestrate line in the
  Spaces panel (`/w/<space>/orchestrate`), above its Work line, whose
  count its roadmap kinds leave. An old `/map` address opens the same page.
  The page has three tabs under one bar (whose work, which program, a
  search, and New plan). The address carries the tab, the plan, epic, or
  view in view, and the filter (`web/orchestrate-page-model.ts`).
  Plans, the first, lists the reader's plans by where each is in its
  life (running, ready to start, finished, put away), with At work now,
  every builder by plan, then the walk-ins (work a person started
  outside a running plan) that wait, over the day of runs, on top
  (`web/orchestrate-plans.ts`). It opens on At work now when the address
  names no plan; a plan picked draws beside the list as its own page
  does. Started work that waits is followed down its waits to the last
  thing that holds it (`tracking/held-up.ts`), and where that is work
  nobody started, it is the person's move: a row of Needs you, first by
  how much waits behind it, with one press that adds it to the running
  plan it holds up, or starts it where no plan of theirs waits. The
  Inbox asks for that work and never for the work behind it. A plan
  nobody started names the outside work its items wait on that nobody
  started (`tracking/plan-along.ts`): Start puts it in the plan first,
  in order, and Leave it out starts the plan without it. Work is every open thing in the one work list
  (`web/orchestrate-work.ts`, `web/worklist-model.ts`): views that ship,
  the reader's saved ones, filters picked from lists with counts, groups,
  columns that sort, the lineup as one order whose rows are dragged, the
  item beside the list, and one bar at the foot for what is picked. A
  filter is stored as an item query, and a person may type one in the
  same menu
  (`web/orchestrate-filter.ts`). Over 2,000 open things the page sends the
  first 400 rows and counts the rest by tile, and the whole set comes in
  one read, `GET /orchestrate/work`, at the first touch
  (`web/orchestrate-rest.ts`). Map draws the same rows: a program a box,
  an epic a tile sized by its open items, work in no epic a tile of its
  own, colored by state, days since a part shipped, the share that waits,
  friction (the snags of the last 30 days the worker keeps per item each
  day), or when its plan is likely done. A press on a tile opens a card
  that says what it holds and offers acts; nothing moves on a press.
  With one place in view the epics stand in bands by when they open
  (Start now, Next, Then, Last), from one start order the hub works out
  (`tracking/start-order.ts`): an epic may start whole when a part of it
  is free and all it needs is inside it, shipped, or moving (VAN-3164).
  The same order names the epic in Start here over Work, groups New
  plan's epics by what can start, sorts epics where Work is grouped by
  them, and names the epic for free builders on Plans and Today
  (`web/free-builders.ts`). An epic that needs others says which before a
  start or a plan, and brings them in one press (`tracking/start-first.ts`).
  Pointing at a tile draws the whole line of what its work waits on and
  what it frees, item by item, and fades every other tile; a tile says how
  much work in other epics waits behind it, and the bar at its foot shows the share being
  built and the share in a plan that nobody builds yet, each item once. An
  epic may span programs (VAN-3211): each program draws a tile for its own
  part of it, and only work in no epic anywhere reads as in no epic.
  Every piece of work stands in one of five groups on every page: it
  needs the reader, it is building, it is ready, it waits on other work
  (and says which), or it shipped. A start shows from the press: its item
  is building with its builder on its way, waiting while a limit is full
  (with its place in line) or its machine is away, or ready again with why
  it could not start. The count of what waits on the person is the
  Inbox's, on every page. Gaps
  are worked out, never stored: an outcome with no parts, open work with
  no date or forecast, a wait on work nobody holds, a milestone its path
  passes, an accepted decision that owes work no item carries, a program
  quiet for 14 days, and a goal no open work moves. Each item reads its
  facts (stale, quiet, blocked, awaits proof) from the same facts a query
  filters on.
- **The shelf** (VAN-3180). Every shipped work type, roadmap items, and
  plans have one `aside` state, Set aside, with a `set aside` move that
  takes a note and a `bring back` move. The `shelf` label says what
  brings the work back: `owner`, a day, or an item's key. Every 5
  minutes the hub brings back what is due (`tracking/shelf.ts`): it
  takes the label off, moves the item back to the state it left, starts
  nothing, and tells its people it came off the shelf. A person's move
  off the shelf goes only back to the state the item left, so the shelf
  never skips a gate, or ends the work where the kind draws that move
  (`offShelf` in `tracking/gate.ts`). A move into the
  shelf makes no inbox of the state it leaves.
- **A workspace's roadmap.** A workspace with work has its roadmap
  always, with no document to make: its Work tab opens on every kind it
  defines, the top items with their parts, levels joined by `part-of`, the
  query `workspace: <slug> parent: none` (VAN-3068). Grouped by a place
  (Domain › Feature, Epic, Plan, Owner, or Type), hierarchy is the
  grouping (VAN-3211): it reads the work, `workspace: <slug> (epic: * or
  epic: none)`, and an epic is a group, never a row. Any query reads as a
  roadmap across kinds (`GET /roadmap?query=`), its lanes the outcomes the
  items sit under; a saved query shows as a board, and a roadmap view takes
  a query with or without a kind. A kind's definition is setup: listed under the workspace's
  Settings with its flow, never as a roadmap among its documents (the form
  `kind`).
- **Item.** An immutable id (a ULID) and a key people say: its space's
  code and a number (`ER-31`), unique in the organization (VAN-3144).
  A space holds one code and one counter for all its work, whatever the
  kind; its owner or an admin renames the code, every key follows, and
  every key an item ever held still finds it. A retired code that never
  named an item is free; one that did is taken again only when the
  rename confirms it, ending its old keys, and the hub writes its own
  text that named them with their items' keys now. A space with a registry takes
  its prefix plus W for its work. The kind is a field of the
  item, and changes without changing the key; a kind of another space
  moves the item there under a new key. A kind, a
  workspace, a state, who asked, who holds it, dates, notes, files about
  the work, links (came from, part of, a box, a view, a decision), and a
  history. For an item another system owns: that system's own key, the
  content revision the state is about, and the labels it published. The
  hub never reads a module's content (VAN-3005).
- **Mirror workspaces.** A workspace may name one source, a Jira or a
  YouTrack project, that a `jira-mirror` or `youtrack-mirror` connector in
  the pool copies into it as items with the import's reader and mapping file, comments, links, and
  attachments included, refreshed incrementally. A workspace with a live
  mirror, or one its owner made read-only, takes no change to its content
  from any person or agent; only the mirror's connector writes it. Its
  owner and org admins still switch that connector on or off, set its
  schedule, and run it now; nothing else of it changes while it mirrors. A mirror
  nests under its sister workspace, and its owner cuts it over in one
  switch, keeping every item's provenance (VAN-3076). A project's mirror with a
  sister then moves whole into it, as one job that goes on after a stop: its
  items, notes, files, history, types, boards, dashboards, saved queries, and
  decisions, with the empty mirror archived and every old address still
  resolving (VAN-3209). The plan of that move is read first and writes
  nothing. A mirror with no sister opens where it stands. A cut-over workspace
  mirrors again only while no item there was ever written by anyone but
  its mirror's connector; armed again, it owes a full read: it reads every ticket, meets its
  items by ticket key, and sends every file still owed (VAN-3078). Turning a mirror
  on declares on the kinds it writes each label its mapping fills that they lack,
  since the lock keeps everyone else from adding one; a live mirror put with
  another mapping or kind owes the same full read, so items already mirrored
  take the new labels. A ticket field with several values fills one text label
  joined by ", ", which a label filter matches by any one value. The connector
  reads every field the mapping names, custom fields among them, by display name
  or `customfield_NNNNN`: each run resolves the names to ids once from the site's
  field list and asks its searches and bulk reads for exactly those, a name the
  site lacks is a warning on the run, and a custom field's label is declared by
  the first value a run brings, since only Jira knows its type. Every Jira
  mirror fills a `priority` text label with the ticket's priority name unless
  its mapping names the field or fills the label itself, and a `~` on the field
  written before the hub carried it is no word against it: the mirror's next
  run takes it out of the mapping. A label only a type's
  base has, as another type, is declared on the type in the base's place. A
  mirror keeps the labels its items carry: each one a run read across every
  ticket, by a full read or a fill that reached the last ticket. Every other
  label its types declare from a tracker field is owed a fill, however it came
  onto the type: the mirror's runs read the label's fields alone across every
  ticket, a share each run, resuming by key, and the hub writes that label alone
  onto the items it holds, until a run reaches the last ticket. A field mapped
  as `{ section: <heading> }` fills a section of the item's body under its own
  heading, after the description, in mapping order; one that holds nothing adds
  none. A label value that does not fit never fails a ticket or a push: a text
  over the label limit is cut with a mark, a value the kind refuses is left out,
  and the run's warnings say so; a batch's warnings are cut to fit what a push
  carries. Every person a ticket names is a hub person: one nobody holds is a
  pending person known by their tracker account and shown by the tracker's name
  for them, joined to their account by an email the mapping or the tracker
  gives. The reporter is the asker, each comment's note is by its author, and
  each entry of the tracker's history is one `tracked` event, read in bulk with
  the tickets, that reports who changed which fields and when without changing
  the item; the timeline reads in the order things happened (VAN-3090). Every run
  also carries the project's setup, its statuses and boards (VAN-3052): each
  status is one state of the kind's lifecycle, with the class the mapping
  gave it or Jira's category, on the nearest shipped base (VAN-3179 point 4):
  a status the base names takes its state, the kind names the base and only
  what its workflow changes from it, every move free, and a workflow several projects
  share is one kind (`tracker-flow-<id>`) each project's kind builds on; the
  setup names each workflow's base and what fits it poorly; each move takes
  the fields the tracker needs and shows on it and the ones it sets, and the
  kind requires the fields a new ticket needs, where the mapping places them,
  with the rest listed by name (VAN-3175 point 5); the mirror's own
  board views give way to a new workflow, and a person's view that names a
  state it drops holds it back; the
  mapping maps each status to its own state with one full read owed, and each
  board is a shared view of the kind's board (VAN-3101), its columns and limits
  as Jira folds them and its filter as the view's query where it translates (AND,
  OR, and parentheses over the fields the mapping maps, a filter over several
  projects showing the items of each one a mirror here holds, and what it leaves
  out said on the board itself); a
  board of only one person's items that folds like another brings nothing. Each
  of the project's versions is a milestone in the mirror's space (VAN-3175 point
  1), with its name, dates, description, and archived state, shipped only when
  the tracker says it was released; a ticket links `toward` the versions it is to
  ship in and `relates` to those it was found in, by the version's id; the
  milestones number in a series of their own until the cutover, so none takes a
  ticket's number; and a mirror that first learns of versions owes a full read.
  A service project mirrors into a request kind (VAN-3155 point 18): each
  ticket type and request type is one of its types, a request filed for a
  caller has the caller as its asker, the `approvers` label names who approves
  it, the desk's timed targets are its lanes' targets in working hours, and each
  queue is a shared view. A customer's contact details are never a label: a
  restricted space keeps them beside the item, out of search and of the history,
  any other leaves them in the tracker, and a mirror that wrote them as labels
  is swept. The desk opens to the organization when its space takes over.
  The project's components are the choices of one field of the mirror's kind that
  holds several (VAN-3175 point 1, VAN-3219), the tracker's own list, which only
  a mirror may add; one whose default assignee is a person or its lead is a rule
  that gives each new item in it to them, from the cutover (VAN-3176).
  The project's automation rules are rules of the mirror's kind (VAN-3176), run
  by the hub from the cutover; one with a step that has no form here is not
  written, and a step that reaches outside is named for the estate to build as
  its own listener.
  Each dashboard shared with the connection that shows the project is a
  dashboard of the mirror's space (VAN-3175 point 7, VAN-5058 point 7): a tile
  that lists tickets is a panel over a saved query made from its Jira filter, a
  tile that counts them is a panel that names its source and its chart, and the
  tracker alone changes either while the mirror is live. A tile with no form
  here, and a dashboard whose owner is gone, are named in what did not come
  across; a dashboard a person keeps private cannot be read, and the report
  says so.
  About once a day a run reads what the team uses in the tracker, and the hub
  keeps a move report of it (VAN-3175 points 6 to 8): each workflow, field,
  board, version, filter, sprint, dashboard, automation, add-on, request type,
  queue, target, and approval with one answer and what Vantage does in its
  place, the people the hub cannot name with the open items they hold, and what
  the sign-in could not read with the reach that opens it. One number, the things
  that come across whole of the things in use, heads the mirror's space and the
  space it sits under.
  What does not come across is kept on the mirror (`setup`) and shown with it. What the
  mapping cannot place stays listed until the mapping changes. While it mirrors,
  each item carries `source` (the system and key), `read only in Vantage:
  true`, and `edit at` (the tracker's link) on its card, its page, its
  text form, and every MCP read; its indexed text starts with "Mirrored
  from Jira, KEY-1. Read-only in Vantage. Change it in Jira: <link>"; and
  the one item gate refuses every write aimed at it, before any other rule,
  with a message that names the item and gives that link. A copy is a mirror
  run once: once every ticket is pushed and written and no file is owed,
  the hub cuts it over, into its sister when it has one, and, when asked,
  archives it; a file a run could
  not send is kept and its ticket read again by the next run, with the
  ticket's search when it changed, else a hundred at a time by Jira's bulk
  read; a run that fails partway keeps the files it sent and still owes,
  never the time it read up to; a push that failed for
  good has the hub ask the connector to read every ticket again until a
  full read lands whole; an archived Jira project is read issue by issue by key
  (VAN-3078). A file on an item streams in and out up to 2 GB, a tracker's
  own ceiling, and lives in the blob store; a file a connector dropped is
  stored once, however many items name it. A mirror reads a ticket when its
  tracker says it changed: the tracker's event `vantage.tracker.changed`,
  with data `{ site, keys }`, reaches the event door from the estate's
  forwarder or any registered app, the hub keeps which tickets each live
  mirror of their project heard of and queues a run of its connector, and
  that run reads those tickets again by key and writes them as any run
  does; nothing the event says is placed. A mirror that heard an event in
  the last day reads on events: its interval rests, and its timed read is
  the net, every 60 minutes, reading every ticket changed since the net
  before and reporting each change no event named, on the run's warnings
  and in the log as `mirror.events.missed`. A mirror whose tracker sends no
  events reads on its interval as before (Orchard decision 1008, point 6).
- **YouTrack mirrors.** A `youtrack-mirror` connector reads a YouTrack
  project with a permanent token, by the same mapping, and the workspace is
  a mirror like any other. The project's activity stream says which tickets
  changed, so a comment or a tag that moves no date is read too. A comment
  comes across whole and keeps who may read it, mail is Markdown, a comment
  reworded there is reworded here, and a picture in a mail is a file of the
  item. Whoever is copied on a help desk ticket asks for it too; whoever
  follows any other ticket watches its item. The setup carries the
  project's states, required fields, and boards; the move report names each
  field in use, saved search, and workflow rule.
- **Confluence mirrors.** A workspace may mirror a Confluence space
  instead (VAN-3202): a `confluence-mirror` connector reads it through
  Confluence Cloud's REST v2 with an email and an API token, and the
  workspace is a mirror like any other: locked, cut over in one switch,
  copied once, and set under a sister. Every run reads the whole page
  list, so moves, renames, and deletes show, and the text of only the
  pages whose version moved, at most 400 a run, the rest on the runs
  after. Each page is a document with one page, named by its title; a
  Confluence folder, and a page with pages under it, is a folder holding
  that page's document first and its children after, in Confluence's
  order, which documents and folders keep as their place among their
  siblings (VAN-3046). Every page gets its document when the tree names
  it; a link to a page of the space points at its document, and a link to
  a page the mirror keeps no document for points at Confluence. Pictures
  and files up to a document's limits are kept with it; a larger file
  stays a link. A mapping's rules match template pages by title pattern
  or by the page they sit under and make each an item of the mirror's
  one type, placed by an import mapping from the page's headings and its
  tables of names and values, related to every item of the organization
  whose key it names. A page Confluence restricts, by itself or above,
  never comes across, nor does one whose restriction cannot be read;
  restrictions are read again for changed pages on every run and for
  every page each day, and a page restricted later has its text taken
  out. Text passes the secret guard before it is stored, and the
  mirror's answer counts the restricted pages and lists the pages that
  held a secret. Comments and page history are not carried.
- **Events.** Every change to an item is one appended event; a
  current-state table is written in the same transaction and can be
  rebuilt from the events. History, the change feed, and the audit trail
  read the events. Each event has a position that only moves forward
  (VAN-3006). A write waits only on the items it changes: it locks their
  rows, writes each item's state over the version it read, and runs again
  from the start when another write won a race. Two writes can commit out
  of order, so every reader of the feed reads only up to the oldest write
  still open, and never finds an event before a position it has passed
  (VAN-3120). It counts only the hub's own open writes, in its own
  database: another lock on the same Postgres server, the hub's or
  another app's, never holds the feed back. The log is read by item or by position, never by content
  across items, and is split by the month of the event; a worker makes
  each month's piece two months before it is needed. A rule that holds
  across the whole log lives in its own small table: an event's id in
  `item_event_ids`, a write's idempotency key and its answer in
  `item_event_keys`. A transfer that brings history with old times makes
  their months before it writes (VAN-3122). Facts are counted a day at a time, and a count of one day
  waits only on another count of that day. An item write tells nobody
  from inside itself: once it commits, the hub's database layer says on
  the work channel that the feed moved, and a teller in each worker reads
  the feed then, no closer than a quarter second apart, and tells each
  kind and each person a stretch of events concerns once, however many
  events it holds. A bookmark that moves only from where it was read
  lets one worker tell each stretch.
- **Work that rests.** Every loop of the worker sleeps until something
  it follows changed or its own next time comes (VAN-3123). A committed
  write names, on the work channel, what moved: the feed, a job a
  trigger may have queued, the Inbox's sources, a run, a journal turn,
  a Desk, a day, or the Health room's copy wanted. Each process says each of these at most once
  a quarter second, and no write waits on it. The job loop sleeps
  until a job is due, a lease renews or lapses, the next minute, or a
  run it keeps an eye on; one worker takes each minute's schedule. The
  Desk builder sleeps until a row is wanted or the earliest row's time
  comes, and the day's copies and the Health room's until the first
  comes due. Each loop also
  runs a slow pass of its own, so a notice that never came costs at
  most that pass (a minute for the feed and the jobs), never a change.
  A subscription that drops and comes back makes every loop look once.
  A hub nobody uses asks its database almost nothing.
- **Read models.** A page reads rows a worker wrote from the feed, and
  never counts (VAN-3123). A read model names the shape of its rows,
  folds one stretch of the feed into them in the transaction that moves
  its bookmark, so one worker folds each stretch and a burst of changes
  to one thing is folded once, and can throw its rows away and build them
  again; one whose shape moved is built again on its own. The teller is
  one. A question across items reads one of three: the events under a
  key (a run, a delegation, the run a claim was for, the person a hold
  names, a time entry's person and day, a move into done, an hour), what
  each run and claim did and cost, and the log counted by the hour. Each
  read takes the kept rows and the events past the model's bookmark, so
  its answer is exact before a worker folds. Every test plans each
  statement that reads the log and fails one that searches it by
  content. Items by space and kind keep a count each, moved by one for each
  item a stretch touched. Each person's Desk row holds what the Desk's
  queue is folded from, their own work (`list=mine`), the count the rail
  shows, and how many of their agents work now. A stretch marks wanted
  the people its events concern and those whose row read an item it
  touched; a comment marks whom it mentions; a pass marks an
  organization's rows when its records, conflicts, approvals, or access
  moved; and a row is built again when a mention on it ages off or the
  day turns. A worker builds each wanted row once, however many changes
  marked it. A person's row is built once they have read their Desk; a
  reader with none yet reads the sources once. A read that follows the
  reader's own write waits until the model reaches it: a browser carries
  the position it wrote to its next page, and an agent's run keeps the
  one it wrote. A person's page waits half a second at most, then shows
  the row as kept: the browser leaves out what its reader just answered,
  and hears when a worker built the row. An agent's read waits longer,
  and reads the sources when the wait runs out. No page builds a queue
  its reader has a row for. A worker builds each queue as one read of its
  own: the spaces, the people, and the kinds are read once at most,
  however many items it holds. Nothing a
  page needs lives in one process's memory, so every web process answers
  the same. Each model's lag behind the feed, in positions and in
  seconds, is in `GET /admin/load` and in the metrics, and the Health
  room holds each to a check.
- **Kept item facts.** Each item keeps the facts every page would
  otherwise work out as it loads (VAN-3123 point 1): the items above it,
  at every level and through every parent, the scope it falls under (its
  own, else its space's, else its sister space's) and its space's
  program, whether an open go holds it or an item above it, where it
  stands for a person who wants to start work, and when one of those
  next changes with the clock. One rule works them out, the same rules a
  page reads, and one read model keeps them, in the feed's order: it is
  the authority. A save works out the rows it reaches before it answers,
  50 or fewer, so its person sees their own change at once; over that,
  its own items, and the model the rest. Each row keeps the feed
  position it was worked out at: the model writes a row at or below its
  own, a save only below its own, so nothing older lands on something
  newer. A save skips a row another write holds and leaves it to the
  model, so it never waits on another item's row. A change that is no
  event (a record ruled, a clash settled, a catalog run ended, a source
  read, a citation, a kind's moves, a space's scope, a person joining a
  team) leaves a mark in the same transaction, and the facts pass works
  out the rows that read it; it also works out each row whose claim ran
  out or whose start day came, and rests until the next. The Health room
  shows how far they are behind, and how many marks wait. A read of the
  items under a scope and every scope under it takes the scope's tree
  from the facts every process holds and the items from the kept facts,
  looked up as one set; until the model is first built at its version,
  the same read works each item's place out by the rule, so a hub never
  answers from a table not filled yet. Where an item stands is read from
  its kept facts the same way: a list narrowed to ready, blocked, or
  moving work reads the items that stand there by index, as one set, and
  a page that shows where one item stands reads its row by its key.
  A query compiles to plain conditions where it can: a filter that must
  hold twice, or not one of none, is written as itself, so the space or
  the keys it names stay conditions an index answers. The open work tree
  a lineup, an item page, Orchestrate, and an agent's path and queue
  draw comes from the kept items above each item by index, once a
  request, with each kind from the facts every process holds; its waits,
  and the schedule's claims, waits, and what each item frees, are read
  once for the whole set, never once an item.
- **One loader for each request.** Code asks a request's loader for a
  thing by its id, for the spaces the reader may open, and for the other
  reads many parts of a page share (VAN-3123). The loader answers each
  ask once a request, and gathers the asks by id made at one time into
  one statement for each kind. Each ask names the tables it reads; a
  write the request makes to one of them forgets it, so a read after the
  request's own write reads again, and a transaction that rolls back
  forgets the tables it wrote. A write whose tables cannot be told
  forgets every ask. Nothing outlives the request. Every page and call
  with over 1% of people's or agents' load has three budgets in one
  file: its trips to the database, which only go down, the database's
  own time, and the hub's own time, each time starting at the even share
  of the bar. The speed pass reads the two times. A hub started for the
  bench's trace answers each request with its own measurement (its time,
  trips, each part's time, and its busiest statements, each value a `$n`
  parameter) in a header; a hub people use never sends it. A test counts the trips
  of each on a hub of 20 items and again on one of 200, with twice the spaces and
  kinds, and fails one that sends more than its budget, more at the
  larger size, or one statement twice with the same values and no write
  between, or a statement that reads only the facts every process holds.
- **Facts every process holds.** The facts nearly every request reads
  (the kinds, the scope tree and its governance, the spaces, the teams
  and who is in each, the people and their addresses, and the grants)
  are held by each process, for each organization (VAN-3123 point 4),
  and so are the rules its work runs by: steering, budgets, and routines.
  Each set has a number in the database that a trigger moves in the
  writer's own transaction, and only when a row really changes. A
  request reads its organization's numbers once, in the statement that
  reads its signed-in person where it has one, else in one statement of
  their own, and uses what the process holds when it was read at those numbers or
  later; else it reads the set again and holds that. So a change one
  process makes holds on every process at its next request, with no
  notice to miss. A request that wrote one of a set's tables reads that
  set itself until it ends, and work that is no request reads every
  time. A read copy of the database keeps its own numbers. A front
  door's sign-in is made sure of again when the people's or the teams'
  number moves, never on a timer. No notice loads a set early: these
  sets change a few times a day, the first request after a change reads
  each moved set once, and a listener every process must keep would add
  a way to fail without changing any answer.
- **Answers that have not changed.** The frame around every page carries
  a version (VAN-3123), and a browser that holds the current one is
  answered 304, with nothing built. The version is made of numbers that
  move when what the frame shows moves, and stand still otherwise: the
  organization's numbers for every set the frame reads (the held facts,
  and its settings, reach, documents, records, and journals, each moved
  by a trigger in the writer's own transaction, and only for a change a
  page shows), the `items` number, which the worker moves as it folds
  the feed when a stretch changed a count, a title, a key, a state, a
  label, or who an item names (an item's own write moves no shared row),
  the reader's own number (their preferences, favorites, stars, visits,
  snoozes, and approvals held elsewhere), their Inbox row's number, the
  soonest of their snoozes to run out, the release, the day, and the
  session's token. A session's or a token's sign-in reads them in its
  own statement, so an unchanged frame costs that one statement. A
  reader whose Inbox is read from its sources, an admin viewing as
  someone, and an agent's run get no version. The app holds the frame
  and sends its version back; the browser's own cache stays out of it.
  A test reads every table the frame reads, and fails one with no number
  in the version.
- **A request holds two connections.** One piece of work (a request, a
  job, a pass) holds at most two of its process's connections to each
  database at once, its transaction counted among them, so a page that
  asks many things side by side never takes the whole pool (VAN-3123).
  What it asks in one turn of the event loop goes on one connection
  together, written before any answer is read, so it reaches the
  database in one trip, and each statement keeps its own answer and its
  own error. A connection that dies fails every statement still on it.
  A transaction's callback that asks past its own transaction takes a
  connection of its own, so it never waits behind a statement that
  waits on its lock. A trip budget counts trips this way.
- **Every statement has a limit.** Each kind of work has a limit on one
  statement and on its wait for a free connection, as settings beside
  the pool's size: a person's page 5 s and 2.5 s, an agent's call 10 s
  and 5 s, a check-in 1 s and 1 s, a job 60 s and 30 s, a loop's pass
  30 s and 15 s (VAN-3123). Past its limit the hub has the database
  cancel the statement, so it stops there and its connection is free at
  once, and every session's own limit is the longest, as the net under
  a cancel that never arrived. A wait past its limit is refused before
  anything is sent. Neither is sent again. A person reads a plain
  sentence, an agent and an API caller a 503 that says to try again in
  a few seconds, and the Health room counts both for each kind of work,
  with a check that goes red at one. A command that runs once, such as
  a release's migrate, keeps its own limits. A request is its kind from
  the moment it arrives when its path says it (a check-in, the agents'
  door), else from the moment its caller is known, so a check-in waits
  and stops as a check-in, even while the hub reads who sent it.
- **Each kind of caller has its share of the database.** The whole hub
  holds eight connections for each of its database's cores, and each
  process takes its share, sized for the most processes of each role the
  hub runs, so the sum the database sees stays the same as processes are
  added (VAN-3123). Of the hub's connections, people's pages keep 30%,
  agents' calls 15%, check-ins and sources 15%, and 15% more is room the
  three borrow; workers hold 25%. In a web process each
  of the three keeps its floor and borrows what is free up to the floors
  of the others, and a freed connection goes first to the kind furthest
  under its floor, then to the longest wait. Background work holds one
  connection of a web process at most, and a worker's own
  small share, so a job never takes a connection a page is owed. The
  Health room shows each kind's wait for a connection beside its share.
- **A write costs what changed.** A document save reads the other
  documents its pages name, and their files, in a few statements and
  together, however many it names; a version's files and a workspace's
  icons come from the blob store several at a time; the draws it queues
  for the documents that name it are one statement. A patch of one line
  sends as many statements on a document of twenty pages as on one of
  two, and a test holds a write and a patch to a statement budget.
- **One commit point.** Content commits in its owner; state commits in
  the hub. A submit is a saved, numbered, unchanging revision and then
  one keyed call to the hub. Every write carries an idempotency key. The
  hub never calls a module and sends nothing when an item moves; what
  follows a move reads the feed from its own bookmark
  (VAN-3007).
- **Kinds and lifecycles.** A kind is a file: a Vantage document with a
  `kind` block (name, labels of text, number, money, date, or choice,
  roles, parts, the lifecycle view, and an optional base), and saving the
  document registers it. A kind is named by its address, its space's and
  its document's slugs (`shop/bugs`); a code that was once a kind's prefix
  still names it. A base is a shipped kind or another kind's
  address in any workspace the writer can read; a chain of bases ends at a
  shipped kind, and a loop is refused. A kind takes its base's labels,
  roles, parts, and lifecycle. One that does some steps differently names
  only the difference, under `kind.changes` (VAN-3179 point 3): the states
  and moves it changes, adds, or leaves out, laid over the base as the
  base is now. A whole lifecycle over a base is refused, and the worker, as
  it starts, writes one an older release kept as its changes. A change
  to a base reaches every kind built on it in the same save, and is
  refused, naming the kinds and items, when it would drop a state one of
  their items is in or a label one of them needs (VAN-3025). A lifecycle is a
  view of kind `lifecycle`: states in four classes (not started, in
  progress, done, parked), and moves that name who may make them and what
  they need. A move also names the fields its form shows, the labels it
  sets or clears, and whether it hands the item to its asker or its mover
  (VAN-3175 point 5); values sent with a move count for what it needs, and
  land with it in one write. One gate refuses every move the view does not draw. A parent
  state can be worked out from its parts. A state can have a page, and
  the view shows a live count per state. The hub ships work item,
  roadmap item, and milestone (VAN-3015).
- **A space's leads change its setup.** Its owner names and removes its
  leads, and leads it while they own it. Only a lead saves a kind of the
  space (with the rules it holds), makes a new one, or sets one of its
  boards' shared views. Another author's save of one saves nothing: it
  is refused, naming the leads, and kept as a proposal in the space's
  Proposals list, which a lead accepts as their own save, merged with
  what changed since, or declines. The flow editor shows to leads only.
  An app loading its own kinds, a connector, and a mirror write setup
  for the hub (VAN-3179).
- **The base for agentic work.** The hub ships `agentic-work`, built on
  the work item: triage, shaping, ready, building, verifying, shipping,
  releasing (optional), done, declined, duplicate (VAN-3071). It has no
  gate a person must press (VAN-3135). The move into ready is the plan
  step and a contract (VAN-0007): it needs a Done when, a size, and
  every open item it waits on past its own approval (VAN-3204); build
  order holds the start, never the approval. Stale work cannot start
  until its owner says it still holds or sends it back to shaping. The
  move into verifying needs every line ticked with its evidence, and a
  refusal names the lines. Every line is met by proof; a person decides
  by answering a question on the item, never by ticking, and a write
  that adds a `(person)` line is refused (VAN-3138); the steps only a person
  can do come at once, as one card on the item with a button for each,
  which waits on them until they press I did it on each (VAN-3188). A
  step that names what the hub already asks its rulers in their Inbox (an
  open conflict or challenge, a record that waits for its ruling) is
  refused with the links, so a ruling is never a chore beside its own
  page. Work an item cannot go on without, which another job owes, is a
  Start card on that item, which any agent may raise, even one working
  alone (VAN-3201): it files nothing, and its person's one press on
  Start files the work with the card's Done when, makes the item wait on
  it, and starts it on the template the card names, now or on a day they
  pick. The card says what stays broken or blocked until then, and has no
  second answer: no question an agent or the hub asks offers a choice that
  only says nothing happens. The item's waiter wakes once that work is done, and a
  conversation in the sandbox hears the wake as a message from the hub. A
  person grants their agents a named act the hub keeps from agents (a
  fold, a status publish, an undo, a run's retry, a delegation job) once, by
  their own hand; the hub then lets those agents take it and writes each
  use on the grant. A stop whose reply says to keep the conversation open
  while its run has no open card is sent back once, and a ruling question
  that leaves out an accepted record on its ground is refused. A task under an item is never proof of it. The move out of
  verifying is the check step; shipping, releasing, and done move by
  proof, or at once when there is nothing to prove: an item past its
  check that no commit names, with no open part or proof item, no proof
  box, and no live claim, goes to done, attested, with the note "nothing
  to ship: no commit names it"; a commit that lands later links as proof
  and never reopens it (VAN-3153). An item whose every part was dropped,
  and that nothing else proves, is never made done by the hub
  (`tracking/request-work.ts`): one that waits only on proof goes back to
  the state it came from, and its owner is asked whether to drop it.
- **The base for hybrid work.** The hub ships `hybrid-work`, built on the
  work item, for work agents and people share (VAN-3063): triage, ready,
  building, in review, shipping, in test, accepted, done, declined, and
  duplicate. Each move names who makes it, people, agents, proof, or a
  mix, in its `who`; the gate refuses anyone else and says why. A type
  declares named checks under `kind.checks`, each an `http` connector's
  call into the estate's own service with the value that passes, and a
  stage's evidence names one; each run of the connector is handed the
  calls due, and each answer is a `checked` event on the item with what
  it read. The flow editor edits who makes each move and which checks a
  stage reads.
- **The base for people's work.** The hub ships `people-work`, built on
  the work item, for work people do and close by hand (VAN-3154):
  backlog, to do, in progress, in review, done, canceled, with `tags`
  and `estimate` beside the root's `type`, `size`, `priority`, `start`,
  and `due`. Type (story, bug, task) is on the work item itself, so
  every type of work carries it, and it is required: no new item is
  made without one and nobody clears it (VAN-3211). A kind may require any
  label of a new item the same way, whatever the label's type. It carries `feature` and
  `domain` as well; the roadmap item carries all three as well: the catalog keys of the features it changes, or of a domain
  while no feature fits (VAN-3211, ORC-1030). The hub keeps no list of
  domains and features; each page that names one reads it live from the
  catalog (`catalog/features.ts`) as its reader, and the list groups by
  Domain › Feature. Its lifecycle is free: any card goes from any state to any
  other, for anyone who writes the space, with no note, and a move it
  draws by name keeps its rule. Review is opt-in by the space's check:
  at proof, in review is not shown and a person moves a card to done on
  their word, attested; at agent or person, done is reached only by the
  approve from in review. It draws no `work stops`, so a card nobody
  holds stays in progress. The owner reads as Assignee and the asker as
  Reporter on every surface for this base. A tracker import with no
  mapping lands here, each tracker state on the state that says the same.
- **A kind says what proof does to its items (VAN-3170).** On a kind
  whose proof moves, commits, releases, and deployments make the moves
  its lifecycle gives to proof. On one whose proof shows, they are linked
  and move nothing: people make every move, and the item names the
  furthest stage its code reached beside its own state. An item behind or
  ahead of its code is counted in one insight for the space, which blocks
  nothing. `people-work` shows, and so does a kind a mirror fills, before
  and after its cutover. The space's leads set it, one kind at a time;
  turned on, proof from then on moves an item from where it stands, and
  nothing is moved for the past.
- **Each step shows whether its work is done (VAN-5043).** The hub works
  out on each read whether an item is shaped, from the needs its approval
  names, and says what is missing and who wrote it; the item's text, its
  page, and the gate's refusal read the same needs. A state whose work is
  a person's names its Sprout button and its guide topic (`sprout`,
  `guide`): Triage, Shaping, and Verifying on the agentic base. The
  item's page and its Desk card offer that button in place of Ask; it
  opens Sprout in the dock on the step's work, and Sprout makes the move
  that ends it only on the person's yes. The first step, which decides
  whether the work is taken on, only talks (VAN-5084): Sprout gives its
  view and its pick, and Accept and Decline stay the person's own press.
  A question a step cannot go on without is asked on the item, so its
  page opens on it (VAN-3147). Shaping shows a shaped item's
  writer with Approve and Send back (a note to the writer), or what is
  missing with no Approve. Hand to agents shows only where a standing
  delegation in force covers the kind, and names the agent that starts.
- **Who does each step.** Triage, the plan, and the check each have a
  doer a space sets, read as one kind of setting (VAN-3134, VAN-3135):
  triage by the triage job installed in the space or a person; the plan
  approved by the agent (in its person's session, or a background run
  under a standing delegation that covers the item) or a person; built
  work checked by proof (the default), a second agent that never held
  it, or a person who did not work it. A move marked `step:` is shaped
  into the gates its level asks for, in one place, so the gate, the
  moves an item offers, its next turn, and every notice read one move.
  The space's owner or an org admin sets the levels in the workspace's
  `settings.steps`; a kind may set `steps` too, and so may the lane the
  work's asker is in, and the strictest holds.
  At proof the hub makes the check move, with a note, once every line is
  ticked, every commit that names the item landed, and its pipeline is
  green (a release carries it, or a pipeline passed verify for it or for
  the landing that brought it, since a verified landing covers every
  commit it landed; a repository with no release seen ships on landing); the every-line-met finish never
  makes the check. At agent an agent's claim adds the agent itself to who
  worked the item, so the checker differs by identity. The root kind's
  review is the check step too, so the setting reaches every shipped
  kind (VAN-3152); an item with no Done when passes the check on the
  word of whoever asked for it. A kind may still draw its own gate, a
  move only a person makes with no step: both outlines name it, a save of
  such a kind in a space at proof warns, and an item there names the
  people the move names as its next turn and is never an orphan. One
  fold turns the next turn into who moves next (ORC-4026): a run, a
  person's machine, a person, or a queue (the hub, the owner's agents, a
  team), with the time it took the item. The card, a started item's move, the
  Desk's other end, and the catalog row read it; nobody is a fault
  (orphan, unowned), counted by space on the catalog's workspace row,
  and the check that carries started work gives it an owner by rule (its
  scope's steward, then the person who asked for it, except for a request
  from outside its space, then its space's
  owner) or, when no rule names one, picks one of the space's people
  itself and asks nobody, in the same pass (VAN-3186), except on an item a
  tracker mirrors, whose owner is set in the tracker; it withdraws its
  own owner question once the item has an owner or a tracker mirrors
  it. Every question the
  hub writes itself is built in `tracking/hub-questions.ts` and says
  what led to it, what each answer starts, and what stays stuck with no
  answer. On a question an agent or a person asks, the hub writes the
  same three lines when the card is read (`desk/card-facts.ts`, VAN-0014
  point 2): the lead-up starts at the reader's own last act on the
  item, each choice carries what picking it starts, and the no-answer
  line names who keeps waiting and what waits behind the item. An
  approval is a card of the same kind (`desk/approval-card.ts`, VAN-0014
  point 11): a move that is the reader's yes, or an approval in another
  system the item waits on, shows first on the item's page with its
  choices and the same three lines, and `POST /approvals/card/<item>`
  makes the choice picked, so the answer is the approval. A card has
  three ways out (VAN-0014 points 6 and 7): Answer, a choice or words,
  with a line by the box that says the box is the answer; Explain, one
  press (`POST /cards/<item>/explain`, `desk/explain.ts`) that writes on
  the card what this is, what the reader does, and what is left, each in
  a line a five-year-old follows, and moves nothing; and Something else, which
  hands the item to Sprout's conversation and leaves the question open.
  On an item's own page the card is short (VAN-3142 point 4, VAN-0014
  point 12): the item's one card says the question as its sentence
  (`sentenceOf`, `tracking/card-box.ts`), each choice is a button, one
  approval's choices are the buttons at the card's foot, and one press
  answers; the hub's lines, Explain, and Something else open with one
  press of "More about this" on the same card (`short` on
  `ItemQuestion`). The Inbox, Today, and Sprout draw the card whole.
  The agent working the item writes the explanation (the hub tells its
  run, and it answers with `ask` and `explain: true`); a run of the
  reader's own in Sprout hears it as their message, which reaches a
  turn under way as a steer (ORC-0077 point 12); with none,
  Sprout does: the press waits in `card_explains`, and a copy that runs
  Sprout writes it within seconds (`sprout/explain-run.ts`), in one
  metered call on Sprout's own credential, with the card's facts, the
  item's, how each thing it is tied to stands or ended, and
  the cold reader's instructions (`desk/cold-reader.md`), the one file
  the daily eval run judges by too. The card reads
  `GET /cards/<item>/explain` until the words are there. A card put in
  new words drops the explanation of its old ones. On a card of
  steps (VAN-0014 points 6, 7, and 13; `desk/explain-steps.ts`) the hub
  looks at every step again, then the side that asked explains each one
  left on its row (`explain: "<title>"`), in the same three lines. Or it
  takes the step back with the reason. The hub measures every
  explanation (`tracking/explain-words.ts`): an agent's that is not plain
  is refused with what is wrong, and Sprout's is written again, three
  tries at most, before a person sees it. Sprout reads the steps nobody who asked is there
  for. It never takes one back: it says a step may not be needed and
  notes whoever asked.
  The top of an item's page is three lines over its card (VAN-5084): its
  type, priority, and size; its title; and what it is part of, which one
  piece of work says inside its card instead (`web/item-crossing.ts`). The
  card is a dot and one line, with its buttons under it. Start on work that
  something blocks starts everything unstarted in its way, in order, with
  the item last (`startChain`, `tracking/start-first.ts`): each keeps its
  waits, so each begins when the one before it is done. Start this one
  anyway goes past them. It opens a builder at once, even where
  the session that asked for the wait would have gone on once it ended.
  Summarize, at the end of the first line, opens a summary above the card
  (`desk/summary.ts`, VAN-5021 point 12, VAN-5084). Opening it is the
  press: `POST /items/<item>/summary` answers with words that still
  hold, or with an ask the page waits on (`GET ...?ask=`), written by the
  same writer in one metered call. Sprout writes the work's story in one
  paragraph (the bigger work it is part of, why someone wanted it, what
  changed since, and how far it has got), then what whoever asked its
  open question recommends and what each answer leads to, then where it
  stands and what is in its way. It never says a recommendation nobody
  made: with none in the facts, that part is left out. The facts carry
  the backstory (`desk/summary-story.ts`): the day it was written down,
  the parent with what it is for and its parts done, the decision records
  it rests on with their Context and Decision, the last two questions a
  person answered on it with what each answer chose, and the open
  question's choices with the pick and its reason. What the reader does is the
  hub's own row, worked out for each reader with no model
  (`web/item-todo.ts`). The words are kept beside the item in
  `item_summaries`, never in its history, with the print of the facts
  they were written from (`desk/summary-facts.ts`). Those facts are what
  the reader may see, and hold nothing about the reader and nothing that
  moves with the clock alone. So everyone who sees the same facts reads
  one summary, someone who sees less gets their own, and it is written
  again only when a person opens the line and the facts have moved. The
  hub checks every number and every name in the words against the facts:
  words that say one the facts lack are written again, never shown. Every
  kind of tracked item has the line, on a hub whose Sprout has a
  credential.
  The card's summary is the hub's own words, counted from the item's
  events since the press. A press is an `explain-asked` event that
  names who wrote the card. Misses are counted (VAN-0014 point 9,
  `tracking/card-misses.ts`): an Explain press, a card left for a
  conversation (`POST /cards/<item>/back`), an ask the hub refused
  as written, words the reader stopped on at the door, and an open card
  it stopped on each keep a row in `card_misses` against the card's
  writer, an agent, a job, a person, or a line of the hub's own by its
  title. The telemetry carries the last seven days as
  `vantage.cards.questions` and `vantage.cards.misses`, by kind of
  writer, so a board draws misses per hundred questions; who it was
  rides on the `card.miss` log line. The `card-misses` insight names
  the writer with the most. An
  approval is never filed as a task, and the Stop hook lets go of an
  item at a person's gate. The worker, as it
  starts, rewrites every saved kind built on a shipped kind from the
  shipped definition, and then judges each item that waits at a check
  proof makes: fully ticked ones pass on their proof, and the rest go
  back to building with a note naming the lines that lack evidence. Its lifecycle is binding:
  a kind built on it that changes its steps may leave out an optional state
  and rename a state, and the save is refused when it drops a state, a
  class, a gate, or a proof move, or draws a move around a gate. A move
  out of a kind's inbox (a first state that leads on to another not
  started) short of starting the work is the triage act. Only a request
  the team did not file waits in an inbox (VAN-3214): work someone who
  writes the space files starts where the inbox's one plain move on leads, its
  `created` event names the inbox it never waited in, and nobody is
  asked "Should we do this?" about it. A kind in use
  moves onto any lifecycle in one save with `kind.restate`, a map from
  each old state to a new one; each item gets a `restated` event, and its
  history keeps the rest. A label the kind no longer has moves the same
  way with `kind.relabel`, to another label or `drop`, by a `relabeled`
  event; a save that would leave items holding one is refused. A save
  that takes a stage or field away is refused while a board view, a
  list default, a saved query, or a rule names it, and the refusal names each
  (VAN-3179 point 6); each kind of setup is one reader in
  `packages/hub/src/setup/`, so a new kind of setup adds one file. The
  flow page previews the items a save moves or strands and the setup it
  breaks, and lists the kind's saved versions, any of which a person
  puts back through the same checks. A kind is built on a base, never
  copied (VAN-3179 point 3): its file holds, and its flow page shows, its
  difference from that base, and a new kind starts from a template or on any kind
  its maker can read. A space's unused setup (stages no
  item entered, rules that never ran, board views and shared dashboards nobody opened, shared
  saved queries nobody ran, over a window of 90 days or one it reads) is
  read at `<space>#unused` and raises the `unused-setup` insight, whose
  act is a clean-up proposal to the space's leads, whose changes remove
  board views and shared dashboards, take stages out of a kind, and stop
  sharing saved queries (VAN-3179 point 8). When an item
  last entered each stage is the `stage-entries` read model; a saved
  query keeps the day it last ran. A save
  that changes a kind's moves, or a base's that reaches it, queues a
  `kind-rework` job that works the kind's open items out again.
- **Rules.** A kind holds rules (VAN-3176): what starts one (an item event, a
  time, a person's press), what must hold (item queries), and its acts in
  order. The hub runs them with no model call (`tracking/rule-pass.ts` finds
  what starts one, `tracking/rule-run.ts` runs it). Each act is a verb a person
  has, through the one gate, on the item's history as the rule; a rule never
  approves, never checks, and never reaches outside the hub. A run is made once
  for its cause, a chain stops 5 deep, and a rule that fails 5 times in a row
  stops and tells the space's leads, who turn it on again. `<space>#rules` and
  the kind's flow page show each with how often it ran.
- **Who asked.** An item someone other than the reader filed names its
  asker in its header, before the owner (VAN-5039 point 2): name and
  face, standing in the space, when they filed it, and how it came in.
  The `created` event keeps the way in as `came` (the app, an agent and
  its tool, mail, a module app, a script, an import, or another hub); an
  item filed before that reads it from the event's actor. The body is
  headed as the asker's words, and says so when someone else changed it.
  The owner of a request or of an item in the inbox state reads as routed
  to them to decide, then as routed to them; work the team filed keeps
  its owner (VAN-3214), and a tracker's kinds their Assignee and Reporter
  (VAN-3154). Inbox rows and board cards say who an item is from, and
  name the hub only for what the hub filed.
- **Lanes.** A space's owner or an org admin names its groups of askers
  in `settings.lanes`, highest first (VAN-3155 points 1 to 3): each a
  name, its holders (people, teams, the space's writers, its owner's
  managers up the org tree, its stakeholders, its filers, or the
  organization), and its
  gate (whether a change is weighed on arrival, and the least its plan
  and its check take). A space that names none has three: its team, its
  owner's managers, and everyone else, who alone are weighed; a person
  who only reads the space is among them. An asker is in the first lane
  that holds them, else the last. One rule in SQL works the lane out
  each time it is read, for the gate, a card, a list, and the answer a
  product gets (`GET /workspaces/<slug>/lanes?person=`), and nothing
  keeps it on an item. Work that came from a request is in that
  request's lane, and the lane's levels are laid with the kind's and the
  space's, the strictest holding. Who may file and who may accept are
  not a lane's to say. A person's own space has one lane, their direct
  manager's, which is not weighed and which nobody sets (VAN-3155 point
  19).
- **A lane of people outside** (VAN-3163 points 1, 2, and 7,
  `catalog/lane-list.ts`, `events/held-mail.ts`). In place of holders a
  lane may name a list in the catalog: a kind, an optional filter on its
  fields, the relation that leads to its contacts, the field that holds a
  contact's address, and the action that adds one. It is never the last
  lane, and `org` holds nobody outside. The catalog's own model checks the
  list when it is saved. The hub keeps no copy of it. Each mail to the
  space asks the catalog which things have a contact at the sender's
  address. A contact's mail is a request of theirs in that lane, `about`
  each of those things (at most five), and `lane_contacts` keeps only
  which lane held them last. They follow and answer by mail and never sign
  in. Mail from someone on no list is a row of `held_mails`, swept for
  secrets, and its sender hears nothing. The team reads it on the Desk and
  under the space's requests (`GET /held-mail`). A person of the team ties
  it to a thing on a list: the list's action runs in their name and adds
  the contact, and everything held from that address is filed. Or they
  drop it, and the row is gone. An agent does neither. Where the action
  waits for a yes, the mail waits with it. A catalog that does not answer
  is never a no: the mail is held as `unanswered`, and the `held-mail` job
  files it once the catalog does. Mail nobody vouched for is dropped as
  ever. `vantage.answers` counts what is held, filed, and dropped, by
  reason.
- **Where a request goes.** One read takes a request's words and answers
  the space it belongs in, the lane its asker enters there, and why
  (`tracking/request-route.ts`, VAN-3155 point 6). It holds the words
  against the topics the scope tree hands out, then the scopes and spaces
  they name and the space of the team that owns each, then a person named,
  whose own space is picked only where the asker may file. The title is
  read before the body. What the tree says of itself is kept ready and
  read again when a scope or a space changes. When the right space takes
  no request from the asker, or none fits, it names whom to ask and
  nothing is filed; a restricted space is never named to someone outside
  it. The page at `/request` asks it as a person types and lets them pick
  another space (`POST /requests/route`, `GET /requests/<space>`), and
  `/request/<space>` says so when the words belong elsewhere; an agent and
  Sprout ask it with a find in `request`, and a write there is filed where
  it answers. A team sends an open request on to the space it belongs in
  by its kind (`tracking/request-send-on.ts`), when they or its asker may
  file there, and into a person's own space only when their manager asked
  it: a public line says where it went and why, its askers and its
  history go with it, and it is new there, with that space's type, owner,
  triage, and targets. No request is declined for being in the wrong place.
- **Answers from the help pages** (VAN-3155 point 6). A type whose nature
  is a question may say `answers: true`. The triage job then answers a new
  one with one public note (`tracking/help-answer.ts`) that names one to
  three help pages and the words on each that answer. The hub reads the
  pages as the asker, refuses a page they may not read and words a page
  does not hold, links each page, and shows the note as Vantage's. The
  request goes back to `new` and waits on its team; the askers are asked
  whether it solved it, and only a yes resolves it and meets the first
  answer target. It answers once. Where no page answers, no public note is
  written, and a person's answer that links no help page raises one
  insight on the space for each thing asked (`insights/help-gaps.ts`).
- **Help pages, and what answers a request.** A space's owner or a
  Platform admin names one document of the space in `settings.help`
  (VAN-3155 point 6), kept by its id. Whoever may file in the space
  reads that document, to read only, at its last passed version, and
  nothing else of the space because of it: it is one more thing that
  `access_view` holds for them, beside what a bundle holds, so every
  read, list, and search follows it, and it closes with the setting or
  the right to file. One read says what answers a request before it is
  filed (`tracking/request-answers.ts`): the help pages that fit, the jobs
  that do it already, and the requests of the space like it, open or closed, each with its state and
  whether the reader may join it. A request someone else keeps private is
  never in it, not even for the space's team, and only the words of its
  public view are matched. The same read gives the writing notes a filing
  would get, and it files nothing. The request page asks it as a person
  types (`POST /requests/<space>/answers`); an agent asks it with a find
  in `request/<space>`, which also says what a filing needs, and reads
  `request` for the spaces that take one from its person; Sprout makes
  the same reads in chat, and files as the person when nothing answers;
  the answer to an agent's filing names what is
  close to it; and the request's own page offers its team the help pages,
  each sent to the asker as a public note in one press.
- **What people send back.** Where an admin named the client Dispatch
  signs in with (`DISPATCH_CLIENT_ID`), each notice of a request carries
  a reply token (VAN-3155 point 15) that names the request, its person,
  and the notice (`notify/reply-token.ts`). The hub keeps its hash and
  never the token. Dispatch hands an answer to the event door as
  `dispatch.reply.received`, with the token and whether the service that
  carried it vouched for its sender (`events/answers.ts`). It becomes the
  sender's public note, or their answer in words when the notice asked a
  question that is still open. It never moves a request: a yes to an
  approval or a start is pressed, so words on one are a note. It is taken
  from the person the notice told and from whoever may write on the
  request themselves. The token ends when its person stops watching or
  can no longer read the request, and Dispatch then tells the sender it
  was not taken. A team space names an address in `settings.mail`, held
  by one space alone, and the hub registers its whole set with Dispatch,
  on each change and once a day. Mail to it (`dispatch.mail.received`) is
  a request its sender files, by mail, with the subject as its title. The
  hub keeps the hash of each such mail's Message-ID beside the request
  (`tracking/mail-thread.ts`). A mail that answers one of them, by what
  Dispatch reads in its headers, is its sender's public note on that
  request, or on the one it is a duplicate of, with the new words and
  files alone. A Message-ID is no secret, so the match lets a sender read
  nothing, and someone who may not read the request is told nothing of it. One
  who may not file there is mailed whom to ask. A sender the
  hub has not met becomes a pending person when the organization's catalog
  lists their address (`people/listed.ts`). A sender nobody vouched for, or
  one neither knows, gets no answer; where a lane of the space is a list
  in the catalog, the mail of one neither knows waits for the team. Words are swept for
  secrets first, and a file is read from Dispatch by the `file-sweep`
  job, at most 10 MB. `vantage.answers` counts each by kind, outcome, and
  reason. Dispatch reads the mailbox, drops what a machine sent, and
  takes the quoted text off.
- **A note sent to someone outside** (VAN-3155 point 10,
  `tracking/note-mail.ts`). Whoever writes a request may send a team note
  to at most ten addresses, such as a vendor or another team, on a hub
  that takes answers. The `noted` event names each mail and its address
  (`sent`), `note_mails` keeps where each stands, and the `note-mail` job
  hands each to Dispatch with the request's title, the note's words, and
  its writer's name: no key, no link, and no file. Each mail carries a
  token of its own (`reply_tokens.mail_id`). An answer on it is a team note
  in the same thread that names the address it came from (`outside`), with
  its files, which are the team's (`attached` names the `note`). It is
  taken from the address the note went to, or from the same person by
  another address the hub holds for them, and from nobody else; one the
  hub does not know stays unknown, so the mail is all they ever read. A
  later note in the thread goes out only when its writer sends it. A note
  never goes to an asker of its request, to an address a space takes mail
  at, or past the organization's notice list, and neither a sent note nor
  its answer can be made public. A sent note keeps its words. An agent
  sends only to people who have signed in: what goes to anyone else, a
  person sends. A mail Dispatch does not take says so on the page and to
  the note's writer.
- **A job that does what was asked** (VAN-3155 point 20). The jobs are a
  source of that same read (`jobs/answers.ts`): the installs in the spaces
  the asker opens, the ones that name them, and the templates that fit
  those spaces, held against the words by the rule the help pages use. A
  template is known by what it does (`does`), and one that says nothing of
  it is never found. A match says where the job stands for that one
  person: on, theirs to turn on, someone else's, or offered and not
  installed. It holds no setting, spend, or run, and nobody else. The
  asker's own switch is on the door, and turning it files nothing. A
  filed request shows its matches as they stand for its first asker,
  worked out on each read and kept nowhere, to those who read it whole.
  One act there turns the job on for the asker, or installs it on
  (`jobs/turn-on.ts`), and resolves the request with a public note; a
  request that cannot be resolved leaves the job as it was. The act asks
  the powers the switch and the install ask anyway, and no agent is
  offered it.
- **What a desk does with a request.** A request's card leads with what
  its desk does: reply or ask, and take it (`web/item-desk.ts`). Every
  start is in the card's menu, for whoever may start one, and never on
  its bar. From the note box a person on the team asks its asker a
  question in plain words alone (`POST /items/:key/move` with `ask`),
  with none of the shape an agent's question needs (`isPlain` in
  `tracking/still-asked.ts`). It is the question every item uses
  (VAN-3137): a fact, never a state, public with its answer, mailed to
  the asker, and answered by mail or on the page. To the team such a
  question is a wait and never theirs to answer; whoever asked it may
  take it back. A request offers no question that blocks it.
- **Who works a desk** (VAN-5108, `service-desk/roster.ts`). A team
  space's owner names its desk's agents, managers, and readers, people or
  teams, on a roster of its own (`desk_people`, `PUT
  /workspaces/:workspace/desk`). It is no grant: an agent and a manager
  read the space's requests whole and write them as an author does, and
  open nothing else of it. A space keeps a desk once its roster holds an
  agent or a manager; from then a request with no owner named by its type
  starts with nobody.
- **The Desk** (`/desk`, `web/service-desk-page.ts`). One page for the
  people who work a desk, and a 404 for everyone else. Its queue is every
  open request of every desk they work, ordered by the target that runs
  out first (`service-desk/rows.ts`), and the missed calls of the phone
  queues those desks name, read from the estate's catalog as the person
  who looks and kept nowhere (VAN-3224, `GET /service-desk/calls`). Its
  cuts are mine and nobody's, everyone's, and what waits on its asker.
  Take the next one (`POST /service-desk/take`) writes the owner in the
  act that opens the page, and hands the second of two who press at once
  the next one. It is where a desk's people start, until they pick
  another start page.
- **Customer mail on a desk** (VAN-3224, `service-desk/mail.ts`). Where
  the estate's catalog holds the mail of its people with customers
  (`DESK_MAIL`), a mail a customer sent to someone on the desk stands in
  that person's queue until anyone on the desk writes back to the
  customer, its reader says it needs no answer, or ten days pass. One the
  catalog ties to no customer stands by its sender's address where the
  setting says how to tell it is a customer's (`unnamed`). It is
  read as the person who looks and kept nowhere: a teammate sees who
  wrote, when, and the subject, never the words. Its reader brings it to
  the desk in one press (`POST /service-desk/mail/bring`,
  `service-desk/mail-bring.ts`): its words and files are read once from
  their own mailbox, as them, and it is a ticket of the customer's whose
  clock runs from when the mail arrived, or a note on the ticket its
  thread already has. Mail that reached the desk's shared address alone,
  and that no ticket took, is everybody's on the desk. A person may have
  theirs brought by itself from then on (`PUT /service-desk/mail/own`),
  all but mail from an address nobody can name, which they look at first.
  The customer is a person known by their address (`users.outside`), on
  no list of the organization's people, and every notice on their
  requests goes out with the desk's own address to answer to, so their
  next mail joins the ticket.
- **A desk's customers** (`/desk/customers`, VAN-5108,
  `service-desk/customers/`). Every customer of the desks a person works,
  with what is open, how long the oldest of it waits for the desk, and who
  last reached them and how: first whoever called again and again since and
  got nobody. A customer is a thing of the estate's catalog, found from
  what a request is about, its asker's address, a call, or a mail
  (`customers/whose.ts`); an asker the catalog does not know stands under
  their own name, and a number or an address nobody knows stands only
  while its call or its mail waits. One the catalog knows has one page, the catalog's
  (`/catalog/:kind/:key`, VAN-3222): for someone who works a desk it opens
  on what is open and on 90 days of calls, mail, and requests in order
  (`customers/story.ts`). Anyone else is at `/desk/customers/:key`. A
  ticket shows the customer beside the talk, with what else they wait for.
  A word to the caller on their own request answers the call they made
  before it, in the queue and in the numbers. Calls and mail are read as
  the person who looks and kept nowhere.
- **A desk's team** (`/desk/team/:space`, `service-desk/team.ts`,
  `web/desk-team-page.ts`). Each person who works the desk, whether they
  are free, on a call, away, or off, what they have to do, what of it
  waits on others, and the calls they took, the messages they sent, and
  the tickets solved today: open to everyone on the desk. The calls and
  who is free are read from the catalog after the page
  (`service-desk/team-calls.ts`, `GET /service-desk/team/:space`), with
  the calls of the last five working days by hour. One that came while the
  desk was closed is counted apart and never against anyone. Its manager
  also reads what needs them today, each with its reason, and gives
  tickets and missed calls out or back to the desk (`POST
  /service-desk/give`). Someone who is away keeps their tickets: whoever
  covers has them among their own until they are back, and with nobody
  covering they stay with the manager to give out or go back to the desk,
  as its Playbook says (`PUT /service-desk/away`).
- **The numbers of a desk** (`/desk/numbers/:space`, VAN-5108,
  `service-desk/numbers/`). What a desk promised and kept, over 30 days
  and up to five times 30 days before: first replies, the next word, what
  was solved in time and what came back, what customers said, where a
  solved ticket spent its time, and how often each side wrote. All of it
  is worked out as the page is read, from the requests' own events and
  the answers of the Playbook, in working hours, and nothing of it is
  kept. The calls, and where customer mail lands, are read from the
  catalog after the page as the person who looks (`numbers/catalog.ts`).
  Fewer than 20 cases are a count and never a percent. Each number opens
  its cases, what went wrong first, each with the facts that may explain
  it (`numbers/cases.ts`). With more than one desk, each is on its own
  line with the rule it is held to. No page ranks people.
- **One person's numbers** (`/desk/team/:space/:person`, VAN-3094,
  `numbers/person.ts`) open to that person, to whoever runs the desk, and
  to an admin, and a 404 to everyone else, a reader of the numbers among
  them. Each number stands beside the middle of the desk, which shows
  only with enough people and cases that it names nobody. What a person
  passed by when they took a ticket is kept as they take it
  (`desk_takes`), since a queue does not remember. Someone who only reads
  the numbers is told no ticket's title, key, or owner, in no list.
- **Sent each month** (`numbers/monthly.ts`, the job `desk-monthly`).
  Whoever asked for it gets the numbers of the desks they stand on, on
  the first of each month, once.
- **A list that is finished.** A kind with `closed: true` takes no new
  item and is offered nowhere one is filed, accepting a request among
  them; its items keep their states and their history, and one moved or
  copied in with its history still lands. A kind built on it is open
  unless it says so itself.
- **Targets.** A lane may name a first answer and a resolve, in working
  hours (`targets: {answer, resolve}`, VAN-3155 point 16). Working time
  is the day `time` names (`workday`), on each weekday that expects
  hours, less the days off of a connected time system's calendar. One
  fold over a request's own events says how each target stands, each
  time it is read, and nothing of it is kept: the first public word from
  a person on the team, or the first move its asker is told of, answers
  it; the hub's own answer does only when the asker confirms it; closing
  it resolves it; and the clock stands still while a question waits on
  the asker, whoever asked it, and while the team said it waits for
  them, until the time it set. A change has no resolve target, and shows the forecast of
  the work it became. Each open request with a target has one delayed
  job (`target-notice`), which works the target out again when it fires,
  tells whoever works the request, else its owner, else the space's
  owner, when a quarter of the time is left and when none is, and sets
  the next. The daily pass sets any that is missing. The queue sorts by
  the nearest target, with what waits on the asker apart. A kind's
  `#targets` part counts targets met and missed by lane and type, and
  the counter `vantage.request.targets` counts each as it is met or
  missed. Only readers of the whole request learn any of it.
- **A ticket's next step** (VAN-3094 point 9). On a service desk every
  open ticket says what happens next, who it is with, and when. A reply
  may end with it (`then` on a note): the writer writes again at a time,
  or waits for whoever asked until one. That is a `next` event, which
  the fold keeps in `next` until the asker's word, a word by mail from
  outside the team, a close, or a send-on ends it. Where nobody chose,
  the step is worked out as the queue is read, from who spoke last
  (`service-desk/step.ts`) and the desk's usual times
  (`service-desk/rules.ts`), and nothing of it is kept. A public reply
  by someone on the desk puts a ticket nobody has in their name. A
  ticket is handed on with a line of why (`POST
  /api/v1/service-desk/hand`): to someone else on its desk, or to
  another desk, where it goes as any request sent on does.
- **The Playbook** (VAN-3223, `service-desk/playbook/`). How a desk works
  is a set of questions in twelve parts, each with set choices, a few
  details, and a usual answer that holds until somebody decides
  (`questions.ts`). A new choice is a line there, for every desk; no desk
  writes a rule of its own. Each answer is a row of its own
  (`playbook_answers`), the newest holds, and the desk's times, its
  order, and who takes a ticket are read from it (`service-desk/rules.ts`).
  An answer that is already a setting of the space is that setting
  (`settings.ts`), so the two never differ. The desk's managers and the
  space's owner decide, one question at a time, and see first what the
  answer would change today (`facts.ts`); the team reads the same answers
  as sentences. A team space with no desk answers the parts that hold for
  any team. As text it is `playbook/<space>`, read and changed with the
  five verbs. Where the catalog's phone queues say when they are open and
  which days they are closed, the question of the desk's hours opens with
  that filled in, and a holiday the desk does not keep stands on its
  manager's Team page until it does (VAN-3224, `playbook/phone-hours.ts`).
- **Steps for what comes back** (`playbook/plays.ts`). A Playbook keeps
  lists of steps, each for one thing that goes wrong and for the types
  of request it names. A ticket finds its list by its type and its words,
  or a person picks it; each step ticked is a `play` event, with who and
  when, and keeps its tick by its id while the list changes. A step for
  later brings the ticket back by itself. Where the next step is said in
  the reply, or a quiet customer is asked again, Sprout writes the words
  from what the customer may read, and a person sends them
  (`service-desk/draft.ts`).
- **What is new** (`playbook/news.ts`). A change somebody else works by
  goes out with one line, written by whoever makes it. Each person who
  was on the desk then reads it with their queue until they press Got
  it, and the one who runs the desk sees who has and who has not. Once a
  month, on the day the Playbook names, it lists the answers the desk
  did not keep, each with the tickets, as what to talk about
  (`playbook/kept.ts`).
- **Whether it is solved** (`tracking/solved.ts`). As a request resolves,
  the hub asks each person who asked for it "Did this solve it?", in the
  same write, one question each, in the words and as often as the
  space's Playbook says. A yes is kept and moves nothing; a no is the
  asker's own answer back. The email of the resolve carries both answers
  as signed links (`tracking/solved-link.ts`), since most askers never
  sign in, and a link acts only on a press. Where the Playbook asks for
  it, a yes is followed by a rating from 1 to 5 with a few words
  (`tracking/rating.ts`, a `rated` event): the team reads it, and the
  public log does not show it. A kind's `#solved` part counts each
  resolved request by how it ended with its askers.
- **A reply that waits for a Send** (VAN-3163 point 4). A note on a
  request becomes public in one place, a write's events, and
  `tracking/reply-hold.ts` stands there. Where someone outside the
  organization asked, a reply no person wrote by hand is kept as a draft:
  a note for the team with a `draft` mark. That holds for a tool, a key,
  a job, a rule, and the answer from the help pages alike, since none of
  them is asked what it is for. Whatever else would bring an agent's words
  to that person is refused, and the hub's own fixed lines go out. Send
  (`tracking/reply-send.ts`) is a person's press at their own browser and
  has no tool. It is one event that makes the note public, mails it, and
  says if its words went out as an agent wrote them. A type's
  `reply_approvers` hold every public reply the same way until each said
  yes to its words (`tracking/reply-approvals.ts`). A draft thrown away
  keeps its words in the history, and a kind's `#drafts` part counts what
  became of each (`tracking/draft-count.ts`).
- **Follow-ups** (VAN-3163 point 5). A type may say how many working days
  a question waits on the asker and how many times to try
  (`follow_up: { days, tries }`). Each request of such a type that waits
  has one delayed job (`follow-up`, `tracking/follow-job.ts`), at the
  moment its days are up. When it fires it works the wait out again from
  the request's log, by the reading that gives a ticket its next step
  (`service-desk/step.ts`), in working time alone. It then writes one
  follow-up as a draft (`service-desk/follow-words.ts`), from what the
  asker can read and the help pages that fit, or in the hub's own plain
  words where no model may write. Nothing goes out before a person's Send.
  The asker's word takes back what stands, in its own write
  (`tracking/follow-stand.ts`). After the last one the hub asks the owner:
  ask again, resolve it, or withdraw it. No state is added. For its type
  these numbers stand in for the Playbook's, and the ticket never closes by
  itself. A kind's `#waiting-on-asker` part counts what waits, by type and
  by tries (`tracking/follow-count.ts`), and the counter
  `vantage.request.follow_ups` counts each one written, by which try it is.
  The daily pass sets any job that is missing.
- **A customer who goes quiet** (`service-desk/quiet.ts`). The desk asks
  as often as its Playbook says, then the ticket closes by itself, with a
  word to the customer, and their next word opens it again for as long as
  the Playbook says. One job does it (`desk-quiet`).
- **Facts the hub works out.** Backlog (a state not started that an
  approval leads to, in no plan, with no go and no milestone), stale (approved,
  open, and something its approval pinned moved since, VAN-3111), quiet
  (open with no activity for the kind's `stale_days`; a mirrored item's activity is its tracker's own last change), and blocked (open with a
  waits-on link to an item not done or parked, or a ticket not closed)
  are read from the item and its kind, never stored. The lists and the
  roadmap answer `fact=`, a kind's outline counts each and lists it as a
  part, and the Work tab's bar takes each as `is:` (VAN-3071). Orphan (under
  way, unheld, every commit released, and nothing names whose turn it
  is) reads two counts the row keeps, worked out from the body and the
  ticks on every write: open lines, and open lines a commit or a check
  meets (VAN-3129).
- **Next turn.** Every open item names whose move it is on its card:
  its holder, the person an open question on it asks (VAN-3137), the items it waits on,
  the catalog runs it waits on, the agents acting for its
  owner for started work with a line a commit or a check meets, or its
  owner. The agent queue offers that started work to the owner's
  agents unless the owner held it back (`delegate: false`, a `held`
  mark on the `delegated` event). The program read shows the orphan
  count and the closing lag by kind (VAN-3129).
- **Footing.** A move marked `approval` keeps, on its event, what the
  item rests on, each with a version that moves only when what it says
  moves: each item above it (its body), each record it and that chain
  link (a hash of what the record decides, left alone by a minor
  write), each box it adds, changes, or retires (a hash of the box's
  words), and the edition of its scope's standard. Code moves the ground
  too: when a release carries a commit, one that names an item, that
  touched files a box's evidence ties name, the box and every box inside
  it moved, and work approved on it reads stale, naming the release and
  the items it shipped. An item's own commits never shake it. Kept at
  ingest in `box_shipments`; a verdict names the releases it judged. The
  spine's seams are indexed on every save of the spine. A stale item is left out of the
  queue and a claim of it is refused with what moved; its card and
  `#footing` part say what moved, each with its link. A `rechecked`
  event moves the versions a verdict judged forward (VAN-3111): the
  `holds` verb (`POST /items/:item/holds`, the item tool's `holds`
  action), given by anyone who writes the item's workspace, judges
  everything that moved, and is refused with 409 when nothing did.
- **What a change shakes.** Whoever changes the ground says what it
  shakes (VAN-0007). A record's change in substance, its acceptance on a
  seam beside a record approved work rests on, an accepted successor, and
  an item's new body each find the approved, open items not yet stale
  that they would make stale. Each one in a workspace the writer writes
  may be marked in the same write (`touches: {KEY: holds | reshape}`, a
  header read for that write and never kept). One left unmarked goes
  stale: the write saves, and its answer lists up to eight as links, the
  count, the `rests-on` query that lists every one, and the `holds` call
  that keeps each. A read of an accepted record ends with the same
  list, so its writer marks them in the first write. `holds` judges only what the write moved;
  `reshape` moves the item to the state its approval left, with a note
  naming the change, or leaves its owner a note where that move is not
  the writer's. A minor write, a ruling from a record's page, and a
  record written as proposed mark nothing: the work goes stale for its
  owners, and the record's page lists it beside the record before anyone
  accepts it. A proposed revision may carry marks, which are checked as
  it is proposed: one on work that does not rest on the record, or that
  its writer may not write, is refused with the items that do. The item query's `rests-on` field finds the items whose
  approval rests on a record or an item. An item's `#footing` part shows,
  for each record and item above it that changed, the text approved
  beside the text now: each record revision keeps the substance the
  record had once it was written, so the pinned text is found again.
- **A decision holds its ground.** A decision that waits on a person
  holds the open work on its own ground, and nothing else (VAN-0025).
  Its ground is what its ruling would change: the record a proposed
  record supersedes, an accepted record with a revision
  waiting, the record an open records clash's pick amends, or every
  record the clash names. The work on it is each open item that links
  one of those records as its `decision`, under a parent that does, or
  cites it in its body; item bodies go into the citation index (`links`,
  `source_kind` item) as they are saved. The hold is read, never stored
  (`HELD`), and is a wait like any other (`WAIT_LINKS` beside
  `waits-on`), so the queue, the blocked fact, the next turn, the path,
  the frontier, the forecast, and the item page read it with the rest.
  The gate refuses approving or starting held work not started. An item
  that stands however it is ruled leaves the hold with one `stood` event
  through the `holds` verb, naming the decision. A ruling that changes
  the ground (accepted, a revision accepted, a clash settled) reshapes
  the held work as `touches: reshape` would; any other ruling frees it;
  both wake the sessions that waited. An item a waiting revision marks
  `holds` is not held and keeps its approval. The record's page lists
  what accepting its revision does to each open item under it (stays as
  it is, goes back to be planned, or its owner checks it), and the
  Inbox card lists the same when the revision carries marks. A record created accepted may
  mark the open work it changes with `touches`. On the Inbox a ruling that
  holds work leads the Approve lane, ahead of every approval, and names
  what it holds.
- **The recheck job.** A workspace job on `{"on": "stale"}` is the net
  under the writers' marks. Every write that can move what an approval
  rests on (an item event, a record, a document save, an edition) queues
  one pass, held back five minutes; the pass fires each install once for
  each change that left work in its workspace stale, keyed by the
  change's name and the version it has now, so no version is handed to a
  run twice. Its trigger names the change, the version, the count, and
  the read that lists the items. The run's verdict is `holds` with that
  change and version (refused with 409 once it moved again), or a move
  back to be shaped. A job's agent never makes an approval move in any
  kind. The install's counts add its verdicts this month and those a
  person overturned by sending the item back before another approval.
  Its instruction is the guide's topic; the runtime's template points
  there.
- **The close-shipped job.** A workspace job on `{"on": "released"}`
  closes shipped work nobody closed (VAN-3118, VAN-3129). The `released`
  fact is open work (never a goal, a milestone, or another kind a release
  does not finish), not set aside by its owner, nobody at it, and a release carries every
  commit that names it; an orphan is released work with nothing naming
  its turn, and an open part names it as an open line does. Every item event queues one pass, held back thirty seconds;
  the pass fires each install once with every released item it has not
  handed it before, keyed by the item, the release that carries its
  newest commit, and whether it is an orphan, so an item comes back only
  with a new release or when it becomes an orphan, and the run's own
  ticks never fire it again. The run ticks a line only with evidence the
  hub holds, notes what would show each line it leaves open, and
  proposes a report or a Done when for an orphan; its ticks are one act
  on the owner's Desk. When the run ends, the hub starts a builder on each
  item it left with an open line, of any type a builder takes, and that
  builder checks each open line against what landed before it builds. An
  epic with an open part starts nothing: its lines wait on its parts.
- **Requests across hubs.** A request filed on one hub whose work is
  built from another crosses by two reads of a `vantage-hub` connector,
  never a write (VAN-3213). On the hub that builds, the connector's
  `intake` query names the requests there meant for its space; each read
  keeps exactly the open ones no item here answers yet, with their text,
  in `hub_intake`, and queues one intake pass thirty seconds on. An item
  answers one when it keeps its key as `ref`, or links its ticket. The
  pass fires each install on `{"on": "intake"}` once with up to ten
  requests it was not handed in the last day, keyed by the install, the
  requests, and the day; the run reads them at `GET /intake`, files each
  as a request with `ref` set, and links it `came-from` the ticket. The
  item's asker is who asked there, a pending person when this hub has
  not met them (`tracking/intake-asker.ts`). On the
  hub that asked, the connector's `answers` query names the items there
  that came from requests here, by `ref` or `came-from` (the `came-from`
  query column renders a ticket as `connector#KEY`); at ingest each
  request it names takes the item as its proof, and the hub accepts the
  request as itself when the accept needs nothing more, with a note that
  names the work. A parked item names nothing.
- **The program jobs.** A program runs itself under its owner (VAN-3067)
  through two workspace jobs, each with one trigger and its own agent.
  The program job fires on `{"on": "item", "events": ["created"]}` for
  the roadmap and insight kinds: it reads `program/<scope>#since`, sorts
  each new roadmap item (its outcome, its waits, its record, its place)
  and works each insight to an act. The program week job fires on a
  weekly schedule: it drafts the status edition from proof and sweeps the
  registry for clashing records, filing each with its pick. Each acts
  alone only where its standing delegation over the program lists the
  act; every other change is one proposal for the owner. The owner grants
  each delegation and installs each job; an agent does neither. Their
  instructions are the guide's topics; the runtime's templates point
  there.
- **Files on an item.** An item shows its files as pictures (VAN-3113). A
  file keeps a caption, at most 240 characters (else what its shot says),
  and the day it was attached. The page draws each picture and HTML page
  small; a press opens it whole, under the bundle policy. A body or a
  note embeds a file by its name or its id: the newest of a name is
  drawn, and a name the item does not hold stays words. A note holds the
  files it embeds, so its reader reads them; a public reader never gets a
  caption, or a file only the body embeds. The text form lists the
  newest eight with their captions, days, and the read that opens each,
  and `#files` lists all.
- **Showcases.** A done outcome is owed one page for people who were
  not there (VAN-3143, VAN-3178), and nobody has to decide when. An item's
  pieces are its parts that are not steps and the items it names as
  proof. An outcome is a done item of a kind that delivers with no item
  of a kind that delivers above it. One with pieces is owed a page that
  tells the tree under it; an item under an outcome is owed none; an
  outcome with no pieces is owed one only when it holds a picture: an
  image attached with a shot, or one a tick names as what met its line,
  and no other image. `showcase: due` is that fact, worked out in SQL and never
  stored. The item's state holds one verdict, set by a `showcased`
  event: made (the HTML file on the item, its first sentence, by a job
  or a person, at a version), none (with why), or asked: a person marked
  the item, with who the page is for. The ask outlives the page, so the
  stop of a session whose commits finished the item, or changed it after
  its page, goes back once for the page or its next edition
  (`shown-work.ts`); an asked item is owed one wherever it sits in an
  epic, and may hold it before it is done. The version is the
  count of done pieces and of releases under the item when the page was
  made. A verdict is owed once: a piece or a release that comes later
  makes no new edition, and only a run by hand makes one. A person's verdict stands for good: a job is
  refused where a person made, ruled out, or removed the page, and
  undoing a job's run removes its page as that person's act. A
  workspace job on `{"on": "showcase"}` is fired by a pass every item
  event queues, and turning the job on queues one: one fire for a due
  item whose work has been at rest thirty minutes, keyed by the
  install, the item, and the version. An install has one run out at a
  time, the item longest at rest first; the next fires when that run
  gives its verdict, ends, or has had an hour. A fire a budget held is
  no try; a run that ends with no verdict is fired once more and never
  a third time. A run by hand may name the one done item it is for
  (`item`), kept in its fire like a trigger's. The run's token reaches
  its install's workspace, and one thing past it: the direct pieces of
  the item its fire names, each in a workspace in service at the item's
  workspace's level or lower, read only (`Reach.pieces`); no other item
  there, and under no other run. A picture on
  an item may say what it shows (`shot`: the screen, before or after,
  and the data), kept on the file and listed in `#files`. Every
  showcase the reader may open is one list, read from the items and
  never copied: the text address `showcases` (and
  `showcases/<workspace>`), the page `/showcases`, and a workspace's
  Showcases page, newest first by the day each item was done, each with
  its newest release and the page's first sentence. That release is the
  newest a proof link on the item or on one of its pieces names, and a
  card's proof line names the same one from the same rule
  (`NEWEST_RELEASE`), so a page written from the card and the list
  beside it never name two. A person reads one inside Vantage at
  `/w/<workspace>/showcases/<key>`: the page in a frame under its key,
  release, and edition, with its file to download or open alone. A
  list row, the item's file, and the item's button all open it there;
  the text list and the card keep the page's own link for an agent.
- **Unknowns.** A plan names what it does not know (VAN-0007). An unknown
  is kept in the normal work or to-do of whoever must answer it, never a
  list of its own (VAN-3201): a question answered by talking or an errand
  is a task, one answered by research or a prototype is work. The hub
  refuses a new kind on the base `unknown`, and each hub moved the
  unknowns it kept once, by their keys, and removed the emptied kinds.
  Any item waits on one as on any item and reads blocked until it is done
  or dropped; a person adds one from an item's page, as a task on the
  space's task list it waits on, and answers one on its frontier.
- **Charting.** An outcome too big for one session is charted before it
  is built (VAN-0007): its destination named, the unknowns that can be
  stated written into its body with who must answer each, the parts
  that are clear filed on its person's word or proposed by a run on its own, the rest written as not yet
  known. An open outcome whose kind takes parts shows its owner Shape
  this: one batch that delegates it to the owner's agents
  and leaves a note to the next round. The queue card carries that note
  (`for the next run`), and the roadmap skill's chart mode answers it.
  While the item is delegated and that note is still the newest word
  for the next run, its page says it waits for an agent in place of
  Shape this; a run's end or taking it back offers Shape this again.
- **Follow-ups.** The agent watchlist (VAN-3116): the hub ships a base
  kind `follow-up`, which a space keeps one kind of: open, done (done),
  and dropped (parked), with `way` (waiting), `who`, `due`, and `from`.
  An entry is a wait the person's agents keep: something someone else
  owes the person. What the person owes is a task, so the kind offers no
  `owe` and each hub moved the owed entries it kept to their Tasks once
  (VAN-3201). An entry never counts in the person's own work, due list,
  due notices, or Inbox, and a forecast does not count it as work. A
  watch whose check day passed with nothing moving since is dropped by
  the hub with a note, at each worker start and each maintenance pass.
  A person reads the kind as their Agent watchlist: the Spaces panel
  shows it on a line of its own below the space's boards, and one
  thing on it reads as an agent watch. A person's own decisions are records in their own
  workspace's registry; neither is a companion page.
- **Which work needs an item.** Every new feature has an item, filed by
  the agent that builds it as the first step of its person's go, and its
  person does nothing for it (VAN-3201). A layer's ruling policy carries
  `work`: `features`, the rule where no layer sets one, or `all`, where
  every change needs one. A commit names the item it is part of, or in a
  `Feature:` line the feature it changed, and the hub keeps both beside
  the commit: `features/<key>` reads a feature's items and changes, and a
  write to `features` ties past commits. A session's stop asks once for
  each commit it made that owes either, only of the live session, and of
  a run working by itself only the feature. `vantage unfiled` holds the
  line for a space on `all` before a branch merges: a read, so no
  pipeline reports to the hub (VAN-3059).
- **Who makes an item.** People, connectors, imports, and the hub make
  items. An agent in a conversation its person opened acts as that
  person (VAN-2020) and files, promotes, and splits when they tell it to
  (VAN-3201). An agent working by itself makes none: the store refuses
  an agent's `created` event, the one place an item is made, when its
  run holds a `handout` or names a background kind (a delegation or a
  job), so its split, promote, and plan parts are refused too and
  it writes a note on the item it serves or one proposal. The hub cannot
  read a conversation, so "when the person tells it to" is the agent's
  rule. Any agent still writes what is not work: a request, a proposal,
  an insight, a goal, an entry on the agent watchlist, and a
  task on its own person's to-do; and it stamps a copy of a plan a
  person made.
- **Plans.** A plan is a set of work a person chose, in the order they
  gave (VAN-3211). The hub ships the type `plan`, and a space keeps its
  plans in one Plans list, made with its first plan: a name, an owner, a
  goal in one line, and, for a sprint, a start and an end. A plan is a
  draft, running, finished, or put away, and only a person runs one,
  puts it away, or brings it back. Any item may be in a plan, a person's work and an agent's alike, and an
  item is in one plan at a time; a plan is never in a plan, and an epic
  never is, its work is. Joining a plan, leaving it, and moving in it
  are one event on the item, `planned`, so its history tells it and an
  undo reverses it. A draft takes work from anyone who writes its space
  and the item's; a running plan takes it only from its owner's own
  hand; a finished plan takes none; an agent working by itself changes no
  plan. An item is put in a plan through the put verb (`plan`, with
  `place`), the item tool, its text (`plan:`), or a command (`| plan:`).
  In a browser, rows picked on any list, Orchestrate's too, join a plan
  from the bar's Plan menu: one that is open, or a new one made there in
  the space's Plans list (Orchestrate's in the reader's own space), with a
  name and, for a sprint, its dates; the page then opens the plan, where
  it runs. A row that is no item draws no box. Before the menu writes
  anything it asks about each pick a plan cannot simply take: an epic
  (add its open parts that sit in no plan, or leave it out), an item
  already in a plan (leave it there, or move it here), and a kind no plan
  holds (it stays out); every count and button says what will be sent, so
  nothing it sends is refused. Every list row says what the item is in a
  word after its key (Epic, Story, Bug, Task, or its kind's word) and
  carries one flag where it changes what a person does: an epic, the plan
  it sits in with its place, or someone or an agent on it now.
  The query reads a plan's work in its order (`plan:`, `sort: plan`,
  `columns: plan`), the Work list shows and groups by Plan, and an
  item's text says its place (`planned:`). Whether an item is ready for
  its approval reads `shape:` in its text, never `plan:`. The hub
  writes a plan's graph when work joins it (`tracking/plan-graph.ts`),
  with no model call: an item that changes or retires a box waits on
  the open item that adds it, and an item that names a feature waits on
  the open item that adds that feature (`adds: feature:<key>`) unless
  the catalog says the feature is past planned. Each wait is the hub's
  own event with one line of why. A wait anyone but the hub took away
  is never written again, and the hub takes none away. It orders a
  draft: an item before everything that waits on it, then the item more
  open work waits behind, then priority, then the place it had, around
  each item a person placed. What the model cannot show is the planner
  job's to read (`jobs/shipped/planner`, a space job on `{"on":
  "plan"}`): a draft that gained work queues one look, held back five
  minutes (`jobs/plan-queue.ts`), and the look fires each install in
  the plan's space once for that set of work (`jobs/plan-look.ts`). The
  run reads the items and their epics' designs and writes the waits a
  reader would see, each with a `why` on the link's event. The go
  check queues a second look when a running plan stops: every open item
  waits, none is at work, and nothing is asked. That run writes one
  proposal or one question, and starts nothing. A run working by itself
  never writes a wait a person took away, and never takes one away from
  started work; a proposal that takes one away waits for
  its person (VAN-3200). Running a plan
  gives each piece of its work builders take a go, as the person who
  ran it, with the plan on it (`tracking/plan-run.ts`): every piece that
  waits on nothing starts, first in the plan's order
  as places open under the builder limit; people's own
  work in it is theirs. Work that joins a running plan gets its go as it
  joins, and work that leaves before a builder started it loses it.
  Stopping the plan, or putting it away, takes the go from its work no
  builder has started. A plan finishes by itself when its last open work ends or
  leaves and something in it shipped (`finishPlans` in
  `tracking/plan-run.ts`, in the go pass). An
  end day that passes finishes nothing, and a close with open work is
  refused (409), so a plan never loses its work. A plan that ran and
  shipped something opens its review as it finishes (`review` on the plan,
  `review` events, `packages/hub/src/review/`): a fact on a finished plan,
  never a state, so its work, its release, and the next plan go on. Its
  owner has one card until they finish the review or skip it
  (`POST /api/v1/plans/:key/review`). The plan's page is the review
  (`review/contract.ts`): how much shipped and how long it took, its time
  on one clock (`tracking/plan-clock.ts`), what
  does not match what was approved, what the owner said last time beside
  what was done, then each piece of work that shipped in its item's own
  words (`review/pieces.ts`): the problem, how it is now, its screens
  before and after or why it has none, what its builder asked and
  measured, what it had to meet, and its release. A comment there is a
  page comment (VAN-5068)
  whose anchor is a picture, a part of one, a piece of work, an epic, or
  the sprint; one send ends the
  review and files each as an item with its words and its picture, in the
  owner's next draft plan or in none, with no go. A comment kept as a
  rule (`rule` on it), and a rule its owner writes there (`POST
  /api/v1/plans/:key/rules`), is a decision in the program's standard
  whose words are the owner's own (`review/rule.ts`), kept once however
  often it is sent. The hub holds each
  finished screen against its drawing, or its program's standard, in one
  pass of its own (`review/check.ts`), one call for a screen, never twice, except for screens it could not
  check, when the owner asks for another look (`POST
  /api/v1/plans/:key/review/check`). Only a plan with a
  cadence (`weekly`, `every two weeks`, `monthly`) ends the day after
  its end day, and hands what is left, first and in its order, to the
  plan the cadence makes. A plan put away stands in the shelf's state
  with its work in it, and one move brings it back a draft; so does a
  finished one.
  A plan opens on its work: its rows in order, dragged into place, beside
  its space's backlog; a fit line of its sized work against the
  builders' measured pace and its people's free hours; and the space's
  draft, running, and finished plans side by side. Each open row says
  whether it starts at once or the item it comes after, and opens on
  its waits: who set each, why, and the fixes for a wait on work
  outside the plan; whoever fills the plan adds a wait or takes one
  away there. Anyone
  who fills a plan may have it worked out again (`workout` on put, Work
  it out again on its page): the hub's pass runs now and the planner
  job reads it once more, and what a person set stays. A
  planner agent drafts a plan's work from its goal as one proposal of
  `plan` changes (`tracking/proposal.ts`), picking only from the
  backlog: by the goal, then priority, then who asked, with what the
  picked work waits on, fitted to what the team can carry, and two
  items on one feature flagged; a draft plan's step opens it in Sprout.
  It adds no work and starts nothing. Accepting it puts each item in
  the plan as the person who accepts, through the rules a put meets,
  and a plan the proposal makes is made first. The Work list's bar puts
  picked rows in a plan and sets their type, and its facets narrow by
  Type, Plan, Epic, and Owner, the places every piece of work stands
  in.
  A person's start wins where they may start builders (VAN-3211,
  VAN-2045): starting an item (`start` on the
  put verb and the item tool) puts it first among the running plan's
  work no builder holds, with the plan's go, else with a go of its own. Its start answer
  names what to know first (a wait outside the plan, another builder on
  the same parent, a plan that no longer fits), and each way to start:
  now, or after the builders beside it. An item's card says it before
  the press, and a row under it after one; the person starts past them, and the go keeps the start
  under `past`. Only the two hard limits, builders at once and spend,
  hold a start of someone who may start builders there, and then it
  waits first in line. Where a start stands
  until a run holds the item is worked out on read
  (`tracking/starting.ts`), never stored: opening on its machine, in
  line behind a limit at its place (the newest press first, kept as the
  go's `held`), asleep with its machine, or failed with why.
  The start answer carries it as `starting`, so a page draws it the
  moment the press is saved. A start whose builder could not open is
  marked in the item's history and waits for a person's Start; no pass starts it
  again. An agent working by
  itself never starts past a warning. A Stop before the builder came
  ends its conversation, so nothing takes the item up later. A person's abort pauses the item's
  go (`paused`) until they start it.
  A person's abort of a running plan is its Stop: every open item of it
  that has a go pauses, each run on one is aborted with
  its work so far kept, and the plan stays running with nobody on it; a
  start of the plan is Start again, which gives each open item a fresh go. A
  Swap is a Stop of one plan and a run of a draft, in one batch. Only a
  person stops or starts a plan again; an agent working by itself is
  refused (403).
  A plan's page (`web/plan-page.ts`, `web/sprint-page.ts`) stands its work in five groups
  read by the same rule as Orchestrate's counts
  (`tracking/plan-measures.ts`): needs you (the reader's own move, an
  answer, a review, or an approval, by the fold the Inbox reads),
  building (a builder or a person on it), ready (nothing holds it and
  nobody is on it, paused included), waiting (on other work or on
  someone else's answer), and shipped. It says how much agent work is open, by the measured time of
  each size, and while it runs when it is likely done, from the builders
  the limit allows and what waits on what (`tracking/plan-likely.ts`).
  Each row holds the one act that moves it (Answer, Open, Start, or
  Stop while its builder is on its way). Each
  item counts how many times a sprint's cadence moved it on, read from
  the hub's own `planned` events (`carriedCounts` in
  `tracking/plans.ts`), on its row, its page, and its card; a person's
  move between plans is never a carry, and no ask is raised. A finished plan is its review
  (`tracking/plan-review.ts`), read from history alone: the work it held
  the moment it started is its promise, then what joined and left while
  it ran, what shipped, what moved on, and where its time went: each
  moment is built, else waiting on an answer, else waiting on work
  outside the sprint, else nobody's, so the parts add up to the time that
  passed however many items ran at once. A sprint, running or
  finished, draws its burndown and its velocity
  (`tracking/plan-burndown.ts`), read from the same events and kept
  nowhere: the work left at the end of each day, and what each of
  the last finished sprints in its list shipped, six at most, in measured hours
  when every item has a size and in items when one has none. A reader's
  charts count only the work they may see. Neither feeds the forecast. A plan that closed
  without running promised nothing: its review says it never ran and
  lists its work as still in progress outside any sprint and as shipped
  outside it. Stop asks first, and says what stops and what is kept.
  **Refresh** has a plan read again against what is true
  (`sprout/plan-refresh.ts`): the hub opens a conversation of its
  person's on the plan, where their conversations run, and the agent
  reads every open item and its code. It answers with one proposal
  whose block names the plan and every item it read
  (`refresh`, `tracking/plan-refresh.ts`); one that skipped an open item
  is refused. The plan's page counts what it has read, then draws the
  proposal as rows with a box each: done, dropped, taken out, added,
  merged, split, and the order, which is one `arrange` change worked out
  after the rest. Words typed under them go to the same conversation,
  which revises the proposal. The conversation has the agent's emoji, in
  the hub's list and on the person's machine, and the hub settles it once
  its answer is in; one that asks, failed, or ended with no answer stays
  in the list. The hub never applies a refresh by itself.
  Applying it or leaving the plan as it is sets the plan's `checked`
  label to the day, which the plan and its line in the list say.
  **A plan may start by itself on its day** (`auto`,
  `tracking/plan-auto.ts`). A person gives an item a day in place of a
  start, on a Start card, on the work the card filed, or through the item
  tool (`start: {on, plan?}`), and that pick is their yes. The item goes
  in their own plan for the day, named for it, unless they pick another
  plan that starts that day or a new one; the picker comes filled in with
  the plan the work unblocks, when that one starts that day
  (`tracking/plan-day.ts`, `GET /api/v1/items/:item/day`). From 06:00 on
  the day, in the hub's time zone, the `plan-morning` job refreshes the
  plan as that person (`sprout/plan-morning.ts`). A plan that stands
  starts, and its person is told once. One with changes starts too, and
  each item the changes touch, or that comes after one, is held
  (`reviewed`) until the person approves them or starts without them, on
  one card in their Inbox (`desk/starts-card.ts`). A check that could not
  be done starts nothing and asks the person
  (`tracking/unchecked-answer.ts`). A plan with only dates on it never has
  `auto`, and asks its person first.
  A running sprint is one line on Today (each the reader owns or has
  open work in, three at most, the rest folded to Orchestrate) and on
  its space's Overview, read from the same rows (`web/sprint-lines.ts`):
  name, space, day, a bar of the five groups, how many need the reader,
  and its likely day. When none runs and the reader owns drafts dated
  to start by today, Today says how many wait to start, linking
  Orchestrate's Plans. A space's lineup card reads its sprints when
  one is open: Now is the running sprint's work, Next the first draft's,
  Later the backlog by priority, each heading naming its sprint.
- **Starting work.** A person starts work one way (VAN-3211, VAN-5049):
  running a plan starts all its work, and Start on one item (the item
  tool's `start`, the page's Start, `PUT /api/v1/items` with `{item,
  start: true, words?}`) starts that item. Either gives the item a go
  (`tracking/go.ts`), one fact on it (`go`): who gave it (`by`), when
  (`at`), the person's words (`words`, the item tool's `note` on a
  start), where it was given (`from`, `sprout:<conversation>` or
  `run:<run>`), the running plan (`plan`) when it came from one, and,
  for a Start from Sprout or a builder template, its `seat`. Giving one
  and taking one back are events on the item (`go`, `go-off`), and what
  the check keeps on it (`move`, `tries`, `held`, `paused`) is a third
  (`go-kept`), so its history says who changed what. A start of an epic
  gives each open part no go holds yet a go in its place, and each free
  part starts with a builder of its own: an epic is never a builder's.
  Those parts run as a plan (`tracking/epic-plan.ts`), so the epic's work
  ends in a review: a part in a running plan stays there, and the rest go
  in the starter's own open plan for the epic, or a new one named as the
  epic is, in the epic's space where they write it, else in their own.
  The start runs that plan in the act that gives the goes.
  Starting builders is a right of its own in each space (VAN-2045,
  `starters.ts`): the space's owner, an area's steward, and a Platform
  admin have it, and the owner or a Platform admin gives it to an author
  by name, a person or a team (`grants.starts`, `starters-give.ts`). The
  check reads it for each go before a builder begins, so taking it back
  holds what no builder is on. A go from an author without it is `held`
  as `right`, and one question for each asker, plan, and space
  (`tracking/start-asks.ts`) goes to everyone who may say yes; a yes
  gives the items a go of the answerer's, and Not now takes the asker's
  back. A viewer is refused, with whom to ask.
  A run's `handout` gives each item it names that no open go holds a
  go from the person who handed it out, with the handout's words, from
  that run, which builds them (`tracking/go-handout.ts`), and a routine's
  run gets its gos as it fires. A session that claims an item no go
  holds, with no `handout`, gives it a walk-in go outside any plan,
  counted against `walkins` (`tracking/walk-in.ts`). An item of the
  order kind is refused; the check's net gives each item an open order
  from before the go carried a go from the order's giver, with the
  order's words, and closes the order with a note naming where its work
  went (`tracking/go-move.ts`). Done and stopped orders keep their
  history and are listed nowhere, and `<space>/work/orders` is no list
  the hub makes.
  A plain check in the worker carries every started item, with no model
  call (`tracking/go-check.ts`): each item write queues a `go-pass`,
  and the pass reads the item events after its bookmark (`go_cursors`)
  and works out again each group of started work they touch, the work
  of one running plan, one session's walk-in, or one person's starts
  from one place on one seat. It starts every open started item that
  waits on nothing, each with a builder of its own, inside the two
  limits (`cap` builders at once per program or steering scope,
  `walkins` for walk-ins, and the spend cap), first in its program's
  lineup; an item that closes frees each item that waited on it, in
  the same pass. Each
  builder has a folder of its own: a run of an item names its
  repository to its host (the one its `feature` label names, else the
  one repository its space reads, `sprout/run-repository.ts`), and a
  host that named `worktree` in its hello starts the run in a worktree
  of that repository made for it alone (`docs/host-contract.md`). Two
  items that would wait on each other are refused when the link is
  written, with both named. The telemetry says how the plans build
  (`tracking/plan-measures.ts`): `vantage.plans.items` counts each open
  item a builder takes in a running plan once, by where it stands
  (`working`, `asked`, `held_outside`, `held_plan`, `free`, `quiet`), so
  free items beside no builder at work is a plan that does not start;
  `vantage.plans.hub_waits` counts the waits the hub wrote in open
  plans, `kept` or `removed` by a person, so a rising share removed is
  a hub that derives them poorly; and `vantage.runs.ended` counts the
  last seven days' runs by whether each left a handoff (`left`,
  `none`). A started item counts as under way only while it or a part
  of it is held, or the check started it after its go was given and no
  run on it or a part let go since; its state and its delegation say
  nothing of that. Its `told` event names the items it started. When a
  run lets go of an item or a part with nobody left on it, the pass
  queues one `go-pass` for it ten minutes on, which starts it again if
  nobody took it up. A question on a part is its person's move, as one
  on the item is. An item past a fuse does not start (VAN-3200):
  steering's `builders` on a scope above it, or the house's cap or its
  person's limit; its go is held, its move `held`, its line says why,
  and every pass carries a held item again, so it starts once the fuse
  lets go. An item whose every wait is the hub's own (built, its
  commits waiting on a release) starts no worker: its move is `proof`,
  the hub's, until the proof arrives and the item finishes. An item
  said done is not said again for a move between done states. A run
  that goes quiet (its claim ended `lost`) is nudged: the hub notes the
  item to that run, which hears it if it beats again, and queues one
  `go-pass` for it ten minutes on. If nothing holds the item by then, or
  its run stopped (ended failed, aborted, or over budget, or its claim
  lapsed), it starts once more. Stops are counted for each item since
  it last gained a met line, a commit, or an answer (`tries`), so an
  item's second stop with nothing gained asks the person on that item,
  in a question that says how each run ended and, where the person
  named no machine as a host, that the hub had nowhere to start it
  (VAN-5041 point 11), and holds that item alone: the other free items
  started with it start. `Try it again` starts it; `Let it go` takes its
  go back and leaves it open. An item's question makes it the person's
  move. Every started item says whose move it is: `run` (an agent works
  it), `machine` (it waits on the person's machine), `person` (it waits
  on the person), `proof` (built, it finishes when the hub sees it
  released), or `held` (a limit holds it); a plan adds them up on its
  page. A person pauses started work by aborting it (it keeps its go,
  `paused`) and starts it again with Start, which gives it a fresh go.
  A pass speaks on three events only (a run stopped for good, a
  question waits on the person, the started work is done),
  and when a worker on the person's machine must be opened or woken and
  the hub cannot start it itself. The hub starts the next item itself,
  on the host it belongs to, so no conversation has to stay open to
  open a worker (ORC-0077 point 14): an item on a template is delegated
  to it, and an item on the person's machine is delegated to their
  agents and its conversation started on a machine they named as a
  host, the one the go was given from, else the first they named. Only
  where they named none does the conversation that gave the go open
  the worker. A speaking pass appends one `told` event and wakes the
  conversation that gave the go with a message that opens `Vantage: the
  work you started` (`tracking/go-wake.ts`): a Sprout conversation takes
  it as a message from the hub (the person's conversation of the day
  once that one rolled into history), with the news as data beside the
  words, and draws it as lines (`chat/timeline/news-rows.ts`):
  `Shipped`, `Stopped`, `Asks you`, or `Needs you` with the item's
  title, the full card under a question, and the turn's words and steps
  folded behind the line. A wake with nothing new is one quiet line that
  says how long it took. Two or more such lines between two messages share
  one (`chat/timeline/update-fold.ts`) that counts them by kind, what
  stopped first, and opens to each; a question that still waits, or is
  snoozed, keeps its own line. A new one is named on that line for six
  seconds, or on a pill over the message box while the reader is higher up. A question is news once, by its id, whatever
  its wording. Its card sits in the talk until the person sends their
  next message; then a strip over the message box holds it until they
  answer or snooze it, its place keeps `Asked you` (a step's keeps `Needs you`),
  and the minimap marks it. An
  answered one reads `You answered`. A move or a step that is no
  longer the person's reads `Needed you`, with no color. The card's first
  line offers Snooze, and so does the strip once it names one question
  (VAN-3141): the item leaves the Desk and Today too, and the chat keeps
  one line, `Snoozed until` its time, with Unsnooze beside it. A snooze
  made on any page folds the card here, and the card returns when the
  snooze ends. A record's question has no Snooze. A session on a machine gets a
  `woke` event its listener resumes, with the news. A session that
  builds the work itself (a walk-in, or a run a `handout` gave it, a
  `handed` go) is never woken with it: the news is its own work, so the
  pass logs its line and starts no turn. While a started item's move is
  the machine's, the person's own work reads it as held by their
  machine. Every pass that acts appends one `told` event, the item's
  log line: what it did and why. A pass that does not speak marks its
  line `quiet`, and only a spoken line reaches the conversation. The
  item page's side column holds a Started fact: by whom, when, in what
  words, the item above whose go holds it, and whose move it is. A
  space's Overview lists its started items in its In motion widget, one
  row per started item with who started it, whose move it is, and its
  newest log line. The Inbox, Today, a space's list, and Orchestrate say
  the same of each started item in one line, from one read
  (`tracking/started.ts`) in the words of `web/go-words.ts`, which are
  the reader's own: "waits on you" only when it does. An open question is
  the move of whoever it asks, and a builder at the item now is the
  builder's, before the next pass writes so.
  Started work is not work to a forecast of its own. The hub's
  telemetry counts open started items by whose move
  (`vantage.started.open`), their tries, the started items nobody is on
  that wait on nothing (`vantage.started.idle`), and the longest wait on
  a machine.
  A `machine` go with no `from` wakes the standing conversation its
  person named for the program (`standing_runs`, one for each person and
  scope; a run on their machine names itself with `stand` on the item
  tool or `POST /runs/stand`, and naming another replaces it). A go
  with no `from` and no standing conversation tells the person's
  conversation of the day in the hub, so the news of all started work
  has one chief of staff conversation to reach (VAN-5049 point 14).
- **Start on an item.** A run on an item is a conversation whose first
  message is its item (ORC-0077 points 1, 10, 11). Its owner presses
  Start on its page, or calls `POST /items/:item/start` with `template`
  or `host`: an agent template they may use, which runs on the shared
  host, or a machine of their own. With neither, the run takes the
  template the item's kind names (`template:` on the kind, the program's
  default), else their first machine. The hub sends the first message,
  so the run acts from go. A press while a run of the item still works
  answers that run. The press gives the item its go, with that seat and
  from that conversation, which builds it, so its news never wakes it.
- **Start one like this.** Any item with parts copies as a new plan
  (VAN-0007): the item and its parts, with titles, bodies and criteria,
  labels, owners, and the waits among them, and none of their history,
  notes, ticks, proof, or state. One anchor date, a start or an end,
  moves every date by the same number of days, and each copied item
  links `came-from` the item it was copied from. A space marks plans as its starters (its
  `starters` setting, set by the `starter` item action), and create lists
  them where people add work. The item page and the `stamp` item action
  do it; the batch route takes both verbs.
  Recurring work is a routine (VAN-3054) whose act is a stamp: it names
  a plan and an anchor rule (its start or end, a number of days after
  the fire), and when it fires the hub stamps the copy as the routine's
  agent under the fire's run, with a note naming the routine in the same
  write, and starts no agent run. The delegation's policy holds the
  copy as it holds any write; a refused stamp holds the fire back with
  its reason, and a paused routine stamps nothing.
- **Tasks and projects.** The hub ships a base kind `task` (VAN-0007):
  todo, doing, done, with a `due` date, any move by authors or the
  owner. A task that no longer matters is dropped from todo or doing with
  a note, a parked state that never counts as done, and comes back to
  todo with a note. A background run drops one, or brings one back, only
  as a personal job's run with `fence: own`, on its own person's task in
  their personal space; no run closes, drops, or reopens a task with a
  `checkpoint` label (`packages/hub/src/tracking/task-drop.ts`). A space may keep several. Every personal and team space has
  one, named Tasks, from its first day (VAN-3133), and a work list on
  `people-work`, named Work (VAN-3154), and gets a list on
  `agentic-work`, named Agentic work, when it first connects a
  repository (VAN-3135); a first-day Work list on `agentic-work` that
  holds no item, in a space with no repository, moves onto `people-work`
  as the worker starts: making the space queues a
  `space-lists` job that writes each kind's file, and the worker, as it
  starts, writes each list for every personal and team space that keeps
  none, so a worker of the release before never decides which. A person's
  space code grows from their sign-in name, a team's from its name. A restricted area keeps none of its own, and a project
  started in a new space writes its own kinds and queues none. Every
  space's panel shows its Roadmap line, since every space has a Map. New project (an empty
  space's start and create's Project form; the page header's one create
  act is New, VAN-5067) takes a name and a starter, blank (one task list) or a
  plan (outcomes on `roadmap-item` whose parts are a task list), in a new team space or one
  the person writes: `POST /api/v1/projects`. A new space is offered,
  and made, only for a person the hub lets make team workspaces
  (`TEAM_WORKSPACES`); anyone else starts one in a space they write,
  their own first. Its items take the space's code. Kind files stay out of every list
  of documents, and the one the hub gave a space does not end a first
  run. Create offers a space's task lists first, so one line adds a
  task from any page. Done tasks are no shipped facts.
- **The frontier.** Where a plan stands is read, never stored
  (VAN-0007). A parent's `#frontier` takes the open parts under it, at
  any depth, and the open items they and it wait on, and splits them,
  so an outcome being charted has one before it has a part: now (not
  blocked, not stale, unclaimed, shaped, and no open parts), the one
  that frees the most first; waits, each with what it waits on; and not
  shaped yet, the parts short of the approval their kind draws. Each
  list is a page of 50 and says what it leaves out. The item page shows
  it under the parts. A plan's `#frontier` is its graph (VAN-3211):
  the items planned in it, in the plan's order, each taken whole. Now
  is what its run starts at once; each wait says who set it and why; a
  wait on open work outside the plan says so with both fixes; and two
  items that start together say what they share (a box, a feature, or
  an item that waits on both). The `freed` fact finds work just made free to
  start: not started, unclaimed, not stale, with waits-on links that are
  all closed. A move that closes an item names what it freed, and each
  freed item shows on its owner's Desk with no email.
- **Criteria.** The bullets under an item's `## Done when` are its
  criteria, read from the body and never kept apart from it (VAN-0007).
  A tick is an event that names a criterion's words and one piece of
  evidence (a commit, a check, or a note); `item_rows` keeps the fold.
  A reworded line reads as open again. A person ticks on the item's
  page, an agent with the `tick` item action, and a run's end ticks each
  line its evidence names with proof. A run's tick names its run, and the
  newest run's account rewrites runs' ticks: a line it proves takes its
  proof, and a line it names with none opens again. A tick a person made
  stays when a run ends. The card counts what is met, and
  `#criteria` lists each with its evidence. A pass with one open (a
  check's pass, or a move into done that proof does not make) needs a
  note, and its event keeps the criteria that were open. The Desk's
  check shows each criterion with what met it. A line that starts
  `(parts)` is met by the item's parts, as its state is (VAN-3015): the
  hub ticks it when the last part is done and opens it when a part
  opens, wherever it reworks the item, and refuses a tick by hand.
- **How an item is written** (VAN-3150). An item reads for any person
  at its top and for its worker at its end: an opening that says what
  changes and for whom, then `Why`, `Done when` (a plain line each, its
  exact check nested under it), `Not in this`, and `For the agent` last.
  The guide's topic `writing-an-item` holds the shape, the rules, the
  limits, the hub's inside words with the everyday words people read in
  their place (VAN-3187), and worked examples. A title, a body, or an
  agent's question that uses an inside word answers with the words to
  say. They are the organization's own: an org
  admin changes them on the Writing tab of Hub settings
  (`/api/v1/admin/writing`), with no new build, and every agent of the
  organization reads that topic in the guide. A new item, or a change to
  its title or body, answers with what reads hard (a long title or
  opening, code in the opening, a long or coded Done when line, a bare
  key a person cannot read); the body is never refused, and the org may
  turn the warning off. Mirrored items and copies are not warned on.
- **Words at the door** (VAN-0014 point 5). What an agent writes for a
  person is read by the cold reader (`desk/cold-reader.md`) before it is
  saved, while the title judge is on: a question, a step, a Start card,
  an item's text above its section for the agent, a run summary, a note
  for a person, a comment, a record's ask, and the why beside an act.
  `ITEM_READERS` (`packages/mcp/src/item-readers.ts`) says who reads each
  text field of the item tool, and a test fails on one it does not name.
  Words that stop the reader go back to the agent once with what the
  reader took them to mean (`writing/words-door.ts`). The second time the
  hub's writer says them again, the write goes in, and the first words are
  kept in `words_first` and shown one press away. A judge that is off,
  down, or slow holds no write. The card pass (`desk/card-pass.ts`) reads
  each open card an agent wrote that the door did not, once for each
  wording (`card_reads`), and says again one that stops the reader, as
  the hub's own act. Each stop is a `cold-write` or `cold-read` miss
  against its writer.
- **How a title is written** (VAN-3150). Every title of an item, a goal,
  and a record is one plain sentence: the first line under it, said
  short, that a person back from a month away understands in one read
  (`guide#writing-a-title`). An agent's new or changed title fails when
  it runs past its length, holds a key, code or a path, a tag, an opening
  that names the work, or an inside word (`writing/title.ts`). Then the
  title judge (`writing/title-judge.ts`), on when the organization turns
  it on (`PUT /admin/title-judge`), reads it as the cold reader
  (`desk/cold-reader.md`), by what it is, and puts it to three tests: a
  newcomer can say back what it means, one read is enough, and it says
  what the first line under it says. It knows the names of the
  organization's programs, and reads a key by the title beside it. A
  title that fails is written again at the door by the hub's title writer
  (`writing/title-mend.ts`) from the lines under it, judged again, and
  taken only when it passes and says nothing the old title and those
  lines do not: the write goes in with it, and the answer says the title
  kept and why, so an agent never pays a turn to retitle. A title with
  a sure fault (a key, code, a tag, an inside word) that the writer cannot
  mend, or one on a hub whose judge is off, is refused with the fault and
  the writer's closest try; one that is only long, or only the judge
  fails, is kept, and the answer says what to mend, since a limit that
  refuses makes an agent squeeze the sense out of a sentence. The same door reads the titles an agent proposes in a
  proposal, a Start card, a comment's offered work, a split, and a set of
  requests. The judge runs on the hub's writing model and the writer on
  the strongest one the hub's credential reaches, through the
  organization's model API or else Claude Code; a judge that does not
  answer in 20 seconds holds no write. A person's title is never judged,
  and one past the limit is saved with a word that it runs long. A
  finding's title names each item or record by its own title, cut at a
  word where the names do not all fit (`insights/named.ts`). After the
  door comes one reader, the title pass (`desk/title-pass.ts`), which a
  copy that runs Sprout works while the judge is on. It reads each title
  set these days that the door did not (one a proposal made, one the hub
  cut short, one whose judge did not answer), and any whose first line
  changed since it was read. One that fails is a `cold-title` miss against
  the agent that wrote it, and the writer's title takes its place as the
  hub's own act: the item's history shows both titles, nobody is told, and
  it is no activity on the item. With the backlog on (`backlog: true`) it
  reads every title the hub holds once by the present rule
  (`TITLE_RULE`), open or closed, in the spaces the setting names or all
  but a mirror's, an import's titles too, and the admin's own typed ones
  when `mine` says so; another person's typed title and a plan's name are
  never touched. What each title was read as, beside which first line and
  by which rule, is one row of `title_reads`. A title no rewrite got past
  the judge waits for a person: the fact `is: unclear` lists it in the
  work list. The backlog turns itself off when nothing is left but those;
  `GET /admin/title-judge` says how many were reworded and how many are
  left.
- **Reshaping.** Work changes shape in one act each, through the gate
  (VAN-0007): an open criterion becomes a part under its item, and a
  part with no work of its own becomes its parent's last criterion and is
  dropped. An item splits into 2 to 10 items of its kind under its
  parent, each with a `split` event naming its source and the links of it
  the splitter kept; the source closes. Two items of a kind merge: the
  kept one takes the other's notes and links in a `merged` event, and the
  other closes with a `duplicates` link. A closing move where the
  lifecycle has no parked state from an approved one goes back to be
  shaped first. Reshaped approved work is approved again. A proposal
  carries each as a change (VAN-3028). Each change is read against the
  plan by itself: one whose work has closed is left out, and a proposal
  with nothing left to accept is withdrawn by the hub, so no Inbox asks a
  person to approve nothing (VAN-3177).
- **Start and due days.** Every item may carry `start`, the day work on
  it may begin, and `due`, the day it is owed (VAN-3140): every kind has
  both, laid over its own labels, and one write sets them. A due day
  before the start day is refused. Before its start day, an item not
  started waits on the date: `blocked`, out of every queue and off every
  Desk, its turn the day it starts. `hub_today()` answers the day in the
  estate's time zone, so the wait closes at the start of that day with
  no job and no event, and the item is `freed`. Starting or finishing it
  early clears the wait; the day stays. A parent's card names the
  earliest start among its open parts still waiting on their day and
  the latest due; a forecast starts a dated item no sooner than its day.
  The item page shows both days in one chip, and a person who may write
  the item sets them in one form. `due` is when it is owed: overdue when it falls before today,
  due soon from today through `DUE_SOON_DAYS` (default 3) after it, both
  in the hub's time zone, and neither once the item is done or parked.
  The lists answer `due=soon` and `due=overdue`; the card shows the date
  and whether it is overdue; the Work tab marks overdue items and its
  bar takes `due:`; a kind's outline counts them. One function names the items
  that became due soon or overdue since a given day, for the daily
  notices. A module's other labels stay unread (VAN-3025, VAN-3005).
- **Snooze.** A person takes an open item off their own Desk and lists
  until a time (VAN-3141): one of its workspace's choices (by default
  Later today, three hours on; Tomorrow; Next week, the next Monday) or a
  day and time they pick. A workspace's owner and org admins replace the choices
  (`settings.snooze`, each `{label, hours | days | weekday}`). A snooze is
  the person's own row (`item_snoozes`), never an event: the item, its
  history, and every other reader's view stay as they were. It is read
  with the page, never kept in the Desk's held row, so it ends at its
  time with no job. A notice that needs the person wakes it at once: a
  question, a task given to them or a move that waits on them (on the
  task, and on the work that waits on it), a mention, a run that
  stopped, or the item going overdue. An item its person owns whose every
  open part waits on its start day snoozes itself until the earliest of
  those days, and comes back when a part starts early; unsnoozing it
  keeps it on the Desk until that day. A task takes its timing from the
  work it frees: while every open item it is part of or that waits on it
  is in no running plan and not started, the task snoozes itself until
  one of them joins a running plan or starts, the same day;
  unsnoozing it keeps it on the Desk (VAN-3183). The Desk's stage and Today's lead ask offer Snooze on
  the card's first line, in view however long the card is, and the item
  page in its menu; the Desk lists what is snoozed, with when each comes back
  and Unsnooze. The verbs are `hold {snooze}` and `release {snooze: true}`.
- **The item page.** An item's page opens on one card (VAN-5017, VAN-5084): whose
  move it is, one sentence, and one main button. The sentence is what
  the step asks, or, once the step's own ask is behind it, whether the
  work can start; what stops the start sits in the card, in order
  (VAN-0024), with Start last, off until the steps above clear. The card
  says In line only for work someone started, with what it starts after,
  and then pushes no start; for a part nobody started it says it is not in
  line, and for work in a plan nobody ran the plan leads (VAN-5084). It
  never says work is under way while nothing works it (VAN-5085): a run
  the reader started with Sprout counts only while its turn runs. Between
  turns it rests: the card says Paused, with when its last turn ended and
  how many parts are done, and Resume is its main button, which is the
  same Start and wakes that run, never a second. An answer on the item is
  that run's next message in the answer's own write, so the page has a
  builder on it as soon as the answer is in. While an agent is still on
  its way back (its machine sleeps, or its session has yet to begin), the
  card says Building, that the answer is in and the agent is picking it
  up, and offers no start until the wake has failed. An agent whose item
  still waits comes back by itself too, so the card never says Paused or
  offers Resume then. While all it waits on is under way (a job with its
  yes given, a pipeline, a release), the card says Building and that the
  agent is starting back up, with what it goes on after; while it waits on
  a yes the reader may give, the card says Waits on you, with what it needs
  and the button that opens it; on other work, it says Waits on other
  work, and names it. When the run waits on
  the reader's reply, the card says so and its conversation is the main
  button. While an item is shaped, the card says where Sprout stands:
  the answer the reader gave and that Sprout works on it, that it has not
  picked the answer up, or that it has stopped and waits for them.
  Continue in Sprout opens the conversation, and first sends it an answer
  it has not heard. Work a builder of the hub's took shows its pulse in the
  card, in place of a running clock (VAN-5106): what it does now, each
  stretch it worked with its steps, darker where it has been long, and what it waited on
  between two of them, striped where that was a person (a job of its own
  that kept it idle past ten minutes is a wait, never work), folded to one
  line by the one drawer of runs (`runLane`). A press lists the parts with
  their times. It is read from the builder's conversations each time
  (`packages/hub/src/sprout/stretches.ts`, `GET /api/v1/items/:item/stretches`),
  and the builder's chat shows the same under its title. What an item
  waits on, in its rail, is only what is open, yours before others', with
  a count of what is finished. The
  move is the reader's when it is theirs, when it is their own agents'
  and none has started, or when a step before the start is theirs. Work
  it waits on that was set aside is said in the card, with no finish
  date while it stands (VAN-3156). What is beside the point of the step
  is in the card's menu: charting it, finding proof for work done
  elsewhere, what Sprout said before, a move back, and taking it by
  hand. The page reads as sentences before fields:
  its head says in one sentence its state, since when, and who works it
  (the run at work now, a run paused for its agent, the people on it, or
  nobody; who filed it and when, while it stands where it was filed),
  above the track of its states; who owns it; a warning when
  the forecast waits on an item that has not started or is parked; the
  moves open to the reader; where its commits went; when it should be
  done (VAN-5044) as a heading in words, its range on a line from today,
  and what the range rests on, each item it counts from named by its
  title; an item in review says it is done when it is approved, and its
  range is only what happens if it is sent back; the work it waits on
  and the work it frees, each with its state; its Done when as one
  checklist with a meter and each met line's proof under it; the work
  itself; and then its notes (what is open, what was settled, the rest, the
  agent's turns and runs, then its history), links, fields, and files. The trail of what it is
  part of names each step by its title. The page of one piece of work (an
  item with no parts) shows where it sits inside its card, as lines that
  cross at the item: its epic, each feature it names, and what comes
  before and after it. What shipped stands at the left and what has not at
  the right, one square for each item the reader may open. A feature's
  line names its product and opens the feature and its guide. Every item
  that names the feature counts, whatever epic it is in
  (`tracking/feature-keys.ts`). Its words fill the page's width, with Done
  when beside them where there is room. Every date and time reads on the
  hub's clock, and every sentence is worked out from what the hub keeps.
- **Item notices.** An item event becomes a notification for the people
  the item names for it, stored on the workspace and sent to Dispatch
  addressed to each person (VAN-6001): assigned to you (the owner),
  delegated to your agents (the delegate's person), a move that waits
  for you (the owner, the asker, or a role a move out of the new state
  names; an approval skips the asker and an independent review the
  workers), a question asked of you (the owner, or the asker when it has
  none, and the watchers), a question answered (the person whose run
  asked it, and the watchers), a mention in a note (`@email` or
  `<@email>`, a person who may read the workspace), due soon and overdue
  (the owner, the holders, and the watchers), and a run that stopped
  before it finished, lost, lapsed, or exited (the claim's person, the
  owner, and the watchers; never when it let go of its item at a turn the
  hub or a person carries on, such as proof, a wait, a question, or an
  approval, since it finished its part there), and a move the hub made on the item's proof, when it landed
  or reopened (the owner, the holders, and the watchers, beside anyone a
  move out of the new state waits for, by the same rule the Desk shows
  it: never on a done item or for a move that only takes work back,
  VAN-6007), told once the transaction that
  moved it commits, from a write, a commit, a connector run, a drift
  report, or the nightly review alike. None goes to the person who made the event, whether
  they made it or an agent made it for them, unless that agent asks them
  to act: a move that waits on them, or a question (VAN-6003), or ends the
  work they started. Whoever pressed Start hears once that it ended, done
  or parked (`ended`, ORC-0069 point 9), in place of the news that it
  shipped; a session that walked in tells no one. What a run asks, or
  holds for its person's Send, inside its own conversation is a `question`
  to that person, and so is a question the hub asks on an item by itself;
  each is queued by the write that made it (`run-notice`) and dropped when
  it was answered first. A notice of a question links to its card
  (`#ask-<id>`), and carries the question in full for Dispatch to draw
  (`notify/ask.ts`), with a button for each choice where one press answers
  it: at most five choices, one pick, no values, and no secret. A button
  makes the card's own call as the person who presses it, so the hub keeps
  one answer. While a person has the item's page, its panel, or its run's
  conversation in front of them, no notice of its run is made for them:
  the app says so every 30 seconds while the page shows and holds the
  keyboard, and once when they look away (`POST /api/me/on-page`,
  `item_viewers`). A watch is an event like a hold: `watched` and
  `unwatched`, through hold and release. Due soon and overdue are found
  by a daily job at `DUE_NOTICE_CRON` (default 07:00) in the hub's time
  zone, from the day it last ran, and on any change to `due`; a run that
  stops before it finishes is told as its claim ends. Each is sent once per person
  and per item and date, or per run and claim end. Each kind reaches a
  person on one channel (VAN-6003): email, the inbox alone, or off. While an
  organization names who its notices reach, anyone else hears nothing, and a
  workspace's list reaches only its people on that list (VAN-6004). Email
  starts only for a step of a request they follow (VAN-3155) and for what
  an admin must handle (VAN-6007): a failed
  publication and a request to read a bundle they steward. Every other
  kind starts in the inbox: a move that waits on them, a question, a
  mention, overdue work, being given an item, a delegation, an answer, due
  soon, a lapsed run, the end of work they started, an insight, a move by proof, a status update, a
  review, and an act refused under a standing delegation; a run's refusals under one delegation are told once, since the
  agent is told to propose and the proposal is what waits. Drift starts
  off: a reader who turns it on hears it alone, only when a document's
  disagreements with its sources change. A person changes any kind's
  channel in their Notifications settings (`PUT /me/notifications`); a workspace's
  settings still choose the kinds it sends and its routes, save `request`,
  which its list never governs. A job's run
  (VAN-6006) tells its person, or each admin of its workspace, once as it ends
  (`job`, in the inbox); every notice a run causes reaches the inbox
  only, and email only for a person who picked email for `job`, or a step
  of a request to whoever follows it. A notice
  carries a title, a text of at most 280 characters a Teams card shows
  whole, a link to the item, and the item's key as a label.
- **Roadmaps.** A roadmap item names its outcome, who owes it, its place
  in its horizon, a start and an end, what
  it waits on, the milestone it works toward, the decision it came from,
  the boxes and arrows it adds, changes, or retires, and its proof. Every
  list, board, and outline of a kind shows its items by horizon, then by
  place (a fractional rank, so a move rewrites one row), then newest
  first; a person drags a card to its place. The horizon is worked out,
  never typed (VAN-3211, `tracking/horizon.ts`): work in a running plan
  is now, in a draft plan next, and in no plan later; an epic is its
  nearest open work's, and names the plans that hold its work. It is a
  kept fact (`item_facts.horizon`), so a search for `horizon: now`
  answers the work of the running plans, and a write that sets it is
  refused with the way to plan the work. The labels from before moved
  once (`tracking/horizon-move.ts`, from the check's net): work marked
  now joined a draft plan named for its space (Work marked now in Shop),
  owned by the space's owner, which started nothing; next took priority high where it had none; later
  kept its place. An end before a start is
  refused. A parent's span is worked out from its parts and never stored.
  A milestone is a dated item that items of any kind link toward; it ships
  when they all have, and its card rolls them up with the items at risk
  of its date. The roadmap and the list read the same items. A `roadmap` view
  shows a kind's items, live and never stored, as a page of its own, not
  a picture on the diagram canvas, with native scrolling under a bar
  pinned on top: the look switch, the filters, what waits on the reader,
  how fresh it is, and a help button with how to read the look. Its
  looks are Builders, Epics, and Timeline (VAN-3180). It
  opens on Builders, the schedule (VAN-3166): each program's builder slots as
  lanes, from its stream limit and the freeze (steering's `cap`, its
  `why`, and its `until`, the item or record whose end lifts the cap by
  itself, VAN-3173, named with its title and link on a held slot; a walk-in
  lane counts against `walkins`, never the cap, VAN-3172, and the header
  says how many walk-ins run of how many), each card in the program's one order from now as wide as its
  likely agent time, each lane's likely and late end, a strip of what it
  shipped today with its release (what finished builders shipped on its
  program's row, in a column of counts that opens to chips), free slots for the room the limit leaves, a
  tray of the lines no builder carries docked beside the schedule, and a
  program with no builder folded to one row. Each program holds only
  the items whose scope falls in it, though its spaces serve others too.
  The bar shows two status dots, Waiting on you and Stuck: every gate
  that waits on the reader and every builder that looks stuck (quiet
  over 30 minutes and past its size), each count opening its list with
  its acts; a quiet dot is green. It counts the builders at work in the
  programs the filter shows, each once. A drag
  steers the work and says first what it changes: along a lane it writes
  place in its horizon, and a card or a tray line on a free slot starts
  it, unless the limit holds the slot (VAN-5055, VAN-3172 point 6), with
  each warning of its start and its fix shown first; each lane is
  started work, a walk-in, or a free slot; a free slot's Start starts
  the next ready item with no drag, and a drag near the edge scrolls. Epics is each program's epics as rows in
  the order they run, grouped by program or by horizon, each its
  standing in a word, its parts done of the total, what it waits on
  outside, and its parts as a chain of chips (its newest shipped, then
  its open parts in run order: the part at work, the next, a part
  blocked outside), with its agent time left and one act: Answer for a
  part that asks a question, or Start. A row opens to what runs next,
  what shipped and when, and what it crosses. Start on the epic gives
  each of its open parts a go and never the epic, so each part that
  waits on nothing starts with a builder of its own (VAN-3211); a
  part's own Start starts that part. One planner answers both for the look, the drag, Timeline's
  sheet, and the item page. An open item with parts groups them on its page
  by what can start now (VAN-3181): working, next, ready, starting by
  itself later, and the reader's own to do, then folds for the set aside,
  shipped, and dropped. Each ready part has its own Start, and a part that
  waits on others starts them with it, in order (VAN-5063). With no parent
  it is an epic: its page says so above the title, and its card counts the
  same groups, starts every open part that is not set aside, and names
  what the whole of it still needs. The card draws the epic's route, the
  epics before it and after it with a square for each part, from waits
  between parts (`packages/hub/src/web/epic-route.ts`), and its parts zoom
  out to its neighbors, its program, and every program the reader works
  in. `GET /items/<key>/around` reads the epics further out. `GET
  /schedule?item=<key>` reads it, with that item as an epic of
  its own: it holds the item, its open parts, and what they wait on or
  what waits on them, never the program's other work. Ranked, a roadmap view's look, is each program's open work as
  one list in its order, with rails for its waits, red where an item is
  ranked ahead of what it waits on. On a phone each lane stacks as its
  card at work and the next two, then the tray. `GET /schedule` answers
  it for a kind or a space; the page redraws when an item or a run moves,
  and an export draws Builders and Ranked as pictures too, and Epics as the timeline. Its third
  look is
  one timeline of the outcomes (VAN-3125), each top item a lane with its
  parts as bars on one calendar, done behind today and forecast ahead.
  It shows the whole plan (VAN-3053): an outcome's plan and forecast band
  shaded behind its parts, undated work in a tray a writer drags onto a
  date to set its plan, every open milestone red when its path passes
  it, live `waits-on` lines red when the upstream's forecast passes the
  downstream's planned start, and a navigator that moves and zooms it.
  An export draws the same. Its lanes read by any field instead
  (VAN-3050): by scope, one lane per team that owns the work, over the
  items a query names, with each team's hours by week from its items'
  forecasts against the hours a week it states, marked where they pass
  it, and `waits-on` lines from lane to lane. A parent holds a share per
  team, a plan and never a state, shown on its page against the agent
  time each team spent, read from events.
  Every look has a level bar (VAN-3051): the parents above through
  `part-of`, the types below at any depth, and the items one step down
  with parts of their own. A type narrows the roadmap to its items under
  their parents, and the level is kept in the link. `GET
  /roadmap/levels` answers the bar, and `level` on both roadmap reads
  narrows them. A read answers all its open work and the newest finished
  work, 400 items at most, and `past` reads the finished work before it a
  page at a time, so the timeline scrolls back to the first item
  finished and a done shelf opens to its whole history.
  Opening an outcome draws its path: its parts as stops in the order they
  land, travelled up to the first not done, to the day it lands. Each
  item carries a short name the bars show, which agents fill in. A
  roadmap kind's Work tab draws its items as a list and links to the
  space's Orchestrate, the one page that plans, runs, and reviews the
  same items, so no second page plans them (VAN-3168, VAN-3180). A document that defines a kind
  and has no views gets one, an open roadmap redraws when the kind's
  items move, and an export draws it as a picture (VAN-3036). The hub works out each
  item's state from its proof and shows the proof's age; no surface takes
  a typed status. Planned boxes draw on the real views, and a view can
  show today or after a horizon. Outside trackers are read through
  connectors and never written (VAN-3009). A team moves its work in from
  another tracker once, item by item, with one import verb: a reader
  plugin per tracker (YouTrack, GitHub issues, Jira) yields tickets, a
  mapping file the importer writes places each, a dry run answers the
  counts and every value not mapped, and the ticket's key is the item's
  ref, so a second run makes nothing twice (VAN-3027). A link to a
  ticket the hub already holds as an item is a link to that item, so
  projects moved one call at a time link to each other, and a re-run
  turns an earlier link back to such a ticket into the item link. A
  ticket a connector cannot read is reported unreadable, never closed:
  a wait on it stays held and is named as one the connector cannot
  read. A ticket a connector reports dropped (declined, won't do) is
  never done either: it holds no wait and proves nothing, as a dropped
  item. An imported item
  keeps the ticket's dates: it reached its state when the ticket closed
  (or, still open, when it was opened), and began when it was opened.
  A help desk project comes in as a space's requests: the reporter is the
  asker, a comment is public only when the tracker says its asker may read
  it, a closed ticket is resolved, and the asker of an open one watches
  it, told nothing by the import (VAN-3155).
  Each item keeps when work on it began, its first move into an
  in-progress state. Old work with no machine proof is reported done with
  the day it was done (`on`, no later than today, on the report-done move
  alone); every surface says that day is attested, it never ships the
  item, and proof that lands replaces it (VAN-3038).
- **Done and its grade.** Done means done for everyone: a person's or an
  agent's report makes an item done on their word, and proof it names
  certifies it (VAN-3079). Every done item carries a grade from the move
  that made it done: proven (proof a machine read), approved (an approval
  move), or attested (anyone's own word, or a tracker that closed its
  ticket). A parent made done by its parts takes their weakest grade and
  rises with them. The `unproven` fact finds done items whose named proof
  has not certified them. A state whose class a kind changes restates
  its items in place, keeping when they got there.
- **Agents.** A queue an agent asks for what it may pick up, never an
  item that is blocked; a claim that
  expires and is renewed while the run works; one run record per run on
  the item, with proof and reported cost; a handoff note; a question that
  makes the item wait for a person (VAN-3010). Every event records the
  agent beside the person, and history reads "the agent for the person".
  A claim belongs to one run, and a run is one agent session on every
  path (VAN-3167): the session id its Claude process started with, kept
  through a clear, a compact, and a resume in that process. From a
  checkout the bridge sends it as the run header; on a hosted hub's
  connection the plugin's headers helper (`scripts/mcp-headers.sh`) does,
  read from a folder the session's first hook keeps for its Claude
  process, so a connection that drops and comes back is the same run. The
  helper never waits for that hook. On a new or resumed session it comes
  first, so it sends the session's key alone, and the hub ties the
  connection to the session's run by that key once the session's hooks
  report (VANW-1448): a session's tools and its hooks are one run,
  whichever started first. A process whose folder holds no run (one that
  outlived the plugin it started with, or whose first hook ran out of
  time) keeps its session at its next prompt or tool call, and reports
  before the tool runs, so a call never lands on the connection's own
  name once a hook has run (VANW-1460). A
  client with no such hook takes the MCP session the hub's door names
  its connection with, which it sends back on every call. An agent the
  hub runs itself is named a session for each conversation it
  works, so each Sprout conversation is its own run; with neither, the
  agent is the run, and with no agent, the person. A second run is refused while a claim lives, even for the
  same person. A move whose `who` says `people` is refused to an agent
  (VAN-2009), and one whose `who` says `agents` to a person acting by
  hand (VAN-3063). The audit log does the same for every write: each row
  names the caller's agent, its run, and a background run's kind, read
  from the caller and never from what one write passes in, and a
  workspace's activity reads "the job for the person" for a job's run.
- **Who acted.** Every event is labeled by what its credential proves
  (VAN-3102): a person's own sign-in is a person; a token or grant that
  names an agent, or the MCP door, is an agent; a key with no agent is a
  token; what the import verb writes, and a call the importer marks with
  the `x-vantage-import` header (a ticket's files), is an import; a
  connector or module is an app; the hub is the system. Every event keeps
  the key it came through, and the change feed shows it as `token`.
- **Runs.** Every item event an agent makes names its run; a person's own
  act names none. A run may carry its `handout`, sent with its first
  claim: who handed it out, the words, and the items or the query it
  named; it is a field of the run, never a kind of thing. Each item it
  names that no open go holds gets a go from the person who handed it
  out, with its words, from that run, and that run builds them; a
  routine's run gets its gos as it fires (VAN-3172). A run works its
  `handout` to the end, its items in the program's one order: `GET /api/v1/runs/<run>/left` answers the open
  pieces (a parent brings its parts and the work it waits on) as the
  run's turn, after other pieces, or a person's, and the plugin's Stop
  hook sends the session back while any piece is its turn. The text
  space answers the same at `runs/<run>#left`, and `runs/this` names the
  reader's own run, so a session reads what is left before it replies.
  `runs/<scope>`
  answers the runs that acted in a scope or workspace in a day or a week,
  newest first, twenty a page, naming the windows beside it and the read
  that goes on; `runs/<run>` answers one run whole: agent, machine,
  person, times, `handout`, the items it worked with size, time from first
  claim to shipped, release, and the proof its run record names, the items
  it filed, and its events, with the runs before and after. The text space,
  `GET /api/v1/runs/<id>`, and the run's page at `/runs/<run>` give the
  same answer. A renewal is no event: it moves the live claim's end in
  the item's row, a release carries the end the claim had, and a write
  over the same claim keeps the later end (VAN-3121). Every read of an
  item's events shows a claim as one line that says it was extended, and
  folds the renewal events an older hub wrote into the claim they kept
  (VAN-3074). Runs read at three zooms (VAN-3081): a scope
  or workspace, `runs/~` for every workspace the reader may open (their
  library), and `runs/estate` for every workspace in the organization,
  which answers org admins and org readers alone. Each takes `#mine` for
  the reader's own runs; without it, everyone's runs, holding only items
  the reader may open, so a run that worked nothing they may open is not
  listed.
- **The Floor and agents as members (VAN-5017).** The agents' day is
  Today's runs, under At work now on Orchestrate
  (`/orchestrate?tab=plans&at=now`, VANW-1516; the page reads it at
  `/orchestrate/today` only while At work now shows), and the old Agents addresses (`/floor`, VAN-5044, VANW-1357) lead
  there with the same narrowing: one line of how many runs work now,
  wait on the reader, wait on someone else, and stopped, and how many ran
  today, each count in its state's color; then the day, midnight to
  midnight in the estate's time zone, the working hours (8 AM to 5 PM)
  bright and the hours outside them dimmed, scrolling to either midnight.
  Today opens with now in view, on the working hours when now is among
  them, and follows now as the page reads again until the reader scrolls
  it; back on the page with now out of view, it returns to now. A day that
  is over opens on its working hours, or on its first run when none ran in
  them. Each run of today is a lane: a thin line
  while its session was open, and a bar for each item it held, from its
  claim to its release, so work reads apart from a session that only sat
  open. A session has a lane once it claimed an item (VAN-3169,
  VANW-1416): one that claimed nothing is a conversation, with no lane
  and no place in the count, for its own person or anyone else, though
  the hub keeps its run and its own page still opens for its person. A
  bar starts where its claim says the work began (`began`), when that was
  before the claim: work a session did before it had an item is filed
  after, and reads at its real length. It ends where the run's record says
  the work was over (`ended`), when that was before the finish: the hub
  takes one only for a claim that said `began`, after it and no later than
  now, and the time the item took ends there too, on the run's page, in
  its size's times, and in the counted facts. An act that is
  no hold (a note, a link, a move, a tick, a question) is a mark on the
  lane at its time; acts within two minutes are one mark, which names the
  first three. A read narrowed to a program, a space, or an item lists a
  session where it claimed an item there. A run no person started (a routine's or a delegation's,
  as its run kind says) is a job: the jobs sit apart, under the sessions,
  folded into one line of when each ran that opens to a lane each, and
  the line above counts them apart. A lane says how the run stands: working (it holds an item), waits
  (its turn is its person's, or it asked a question), idle (its session is
  open but holds no item, so it never counts as working), stopped before
  it finished (flagged; a run that let go of its item at a turn the hub or
  a person carries on is done, and says who moves the item next), or done,
  the ones that need someone first. Its acts sit at the end of
  its bar: Steer, Stop, and its page while it holds an item; Resume once a
  person stopped it; Restart (resume a run a person stopped, else hand its
  item back to the run's own agent, which the hub records even when the
  item was handed to agents already, so that agent's next run takes it up
  where it stopped; the lane then says handed back and offers Restart no
  more) and its notes once it stopped. A lane is one line: the face of
  the person its agent acts for, its key, its title, and its state in a word, the full title and status on hover; its
  bars wear the run colors (green working, amber striped waits, red
  stopped, slate done). The lanes are one list, or grouped under the
  program their item's space serves (`group=program`). Under the lanes at
  work, today shows Up next: each piece of started work that waits for
  other work or a free builder (`floor/next.ts`), hidden names left out,
  in the order it is likely to start. The likely times play the work
  forward as the check starts it (`tracking/plan-likely.ts`): each size at
  its usual time, no more at once than each person's builders, an item
  only once what it waits on has ended. A size its own kind has not
  measured takes the hub's usual time for the size. A start nobody can
  say has a bar that fades out from now and says why. Start now on a
  line starts it at once, past what it waits on then (`start: "now"`;
  a wait linked later holds it again), or
  first in line when no builder is free. Pointing at a line, or a tap on
  it, draws a wire along every wait behind it and ahead of it whose work
  has a bar on the day, and fades the rest (`app/src/views/floor-wires.tsx`).
  A draft plan that holds work a
  builder is at says how much more it holds. The day pages
  (VANW-1365): `day=YYYY-MM-DD` shows a day that is over, its runs and how
  many of them stopped, with no now line; back and forward step to the
  nearest day agents worked, a calendar marks every such day in the last
  400 and jumps to any, and Now scrolls today back to the present, or
  comes back to today from another day.
  What is not today's waits in a side panel: the reader's delivered jobs,
  newest first, a job's repeats of the same words folded into one line
  with how many and since when, and the runs that stopped on an earlier
  day, each with its last act and Restart. It narrows by the person the agents act for, a
  program's scope, or a space. The old Runs addresses (`/runs/~`,
  `/runs/estate`, `/runs/<scope>`, a workspace's Runs tab) lead there. A
  run that stopped before it finished is also an ask in its person's
  Inbox, with its acts there: Start it again hands its item back to the
  run's own agent. A
  person steers a run (a note on the item it claims), stops it (every
  claim it holds ends as `stopped`), or resumes one a person stopped while
  it still beats (its fence lifts and it may claim those items again),
  through `POST /api/v1/runs/<run>/steer|stop|resume`; the run hears each
  on its next beat, once. An agent steers one too, with a note on the
  item addressed to the run (`to: run`, the run whose claim holds it, or a
  run by its id): the run hears a note addressed to it whoever wrote it,
  and never its own. Agents under Settings (`/settings/agents`; the old
  `/agents` leads there) sorts the reader's agents
  by what each is: their computers, with the work and this month's spend
  of each; their apps, with what each is and can touch; their helpers
  (Sprout, a builder, and the jobs they have on); and, for the admin
  whose keys they run on, the helpers that work for a space (VAN-3082),
  with what each helper does and when its job last ran for the reader, as Your
  jobs has it. An app that came through the company sign-in under its id
  alone takes its name from the catalog, by the thing there whose `app_id`
  it is, and follows that name; only one the catalog does not know asks its
  person for a name. Its person disconnects a computer or an app there
  in two presses, the second after the page says what it ends, and a
  helper on its own page. Agents that look unused (their sign-in ended, a
  newer one took their place, their job is on nowhere, or nobody heard from them for 30 days) wait
  in one line, to remove together or keep
  (`PATCH /api/v1/agents/<agent>` with `keep`). The Owner filter adds
  other people's agents the reader may see (those whose runs they can
  read, every one for an admin); `/agents/<agent>`
  shows its runs, its spend by day, and its standing delegations. A
  delegation's terms set each of its acts Alone (its policy), Ask first,
  or Never (its never list, refused even in a proposal), and change by a
  `changed` event (`PATCH /api/v1/delegations/<n>`); the editor holds
  ruling at Ask first where the ruling policy keeps agents from ruling.
  Activity lines show who wrote them: a person, an agent, or proof.
- **Friction.** Each person's friction score (VAN-3196), kept by day in
  their time zone for 90 days in `person_days`: the cards on their Inbox
  at its last build each day, by what each asks (a ruling, a choice, a
  step only they can do, a person's ask, unsorted, a gate that waits for
  their own move, or upkeep that is not theirs to do and whose target is
  none), which the Inbox builder writes, with each card's life in
  `card_lives`: the build that first held it, the build that no longer
  did, and who ended it (its person, an agent of theirs, someone else,
  the hub, or nobody the events name); and, from history, which a worker pass keeps
  every five minutes, the messages they typed (a turn a hub wake started
  is not typed), the questions asked of them in chat (the `asked` count a
  journal turn carries) and on items, the steps asked of them by kind,
  the items they and their agents filed with how many closed that day
  (shown, and held to nothing), the commits their sessions made with how
  many name an item or a feature, and how their runs ended (finished, stopped, sent back, restarted). The
  hub keeps each release as its first process runs it (`hub_releases`),
  and a number whose days after a release are worse than the three days
  before by more than a fifth names it. Each upkeep finder's made, acted,
  dismissed, and ignored counts come from the finders' own score
  (VAN-3195). A person reads their own at `friction` and `/friction`; the
  top of the page holds its six numbers and nothing else (VAN-5067). A
  number nothing counted reads not counted, never none. The Friction
  room (`/admin/friction`, `friction#hub`) sums the same rows for the
  whole hub or one team (VAN-3081): a System reader reads it and a
  System admin turns a finder off or on there (VAN-2034); numbers about
  one person show only to a reader who may see them (VAN-3094). It names
  what to tune first, each kind of card with the setting that makes it,
  and what the hub did by itself: its wording fixes to records, the
  retired words it read and kept, the findings it ended, and the finders
  it turned off (VAN-3195).
- **Analytics.** One set of counted facts (`work_facts`), each on its day
  in the estate's time zone with its workspace, scope, person, and agent:
  runs and the items they worked, items shipped with the time from the
  cycle's first claim (read by size under each kind, in that kind's own
  size order), releases that carried an item, items that came
  back after shipping, asks and approvals with how long they waited, run
  cost, and commits (VAN-3098): every commit a git connector reads on a
  repository's default branch, kept once by the hub with its author so
  it stays counted after it leaves the history read, counted on the day
  it landed in the connector's workspace for the person whose address is
  its author's email (a sign-in, an admin's, or a git identity the
  person's catalog entry lists in the scope setting's `gitIdentities`
  fields). Commits show in the totals and each day as context; a
  person's own count shows in the rows by person only to those who may
  read numbers about them (VAN-3094). No lines changed are kept. A day is recounted whole from the log: the worker recounts the
  days of events written since its mark, and today, a few seconds after
  they are written and before the detectors run, and a read never counts
  (VAN-3123); the nightly net recounts the last five weeks.
  `analytics/<zoom>` answers a week of them for a workspace, a scope with
  every scope under it, `~` (every workspace the reader belongs to), or
  `estate` (every workspace, for org admins and org readers), with `#mine` for the
  reader's own runs and agents, `#week:<day>`, and one breakdown read
  whole; it names the weeks beside it and the read for each breakdown it
  cut. Every zoom counts only workspaces the reader may open. The text
  space, `GET /api/v1/analytics/<zoom>`, a workspace's Analytics tab, and
  `/analytics/<zoom>` give the same answer. What AI cost stands beside the
  week, building against talking by day, over twelve weeks, by person, and
  by workspace, for whoever may read everyone's numbers there and for a
  person's own; talking stands on no workspace, so only the estate and a
  person's own numbers hold it (VAN-3081, VAN-3094). Beside the week, a Load table
  lists each person who owns open work in the zoom, open now, with `#load`
  reading it whole (VAN-3088). Numbers by person (the rows by person and
  the Load table) open only to the person, their manager as the catalog
  relates them, org admins, org readers, and holders of an analytics
  grant on the workspace or on a scope that owns it; anyone else reads
  their own and their reports' (VAN-3094). The grant sits beside viewer
  and author, kept as text at `analytics-grants`: a workspace's owner
  gives it on the workspace, a scope's steward on the scope. A scope's
  `share` there decides whether its rows by person go into the dataset
  tables; unset, they do not. The insight detectors that
  count the same things read the same rows (VAN-3081). The same facts
  leave as summarised tables for an estate's Orrery datasets, since
  Vantage keeps no reports (ORC-0053): `GET /api/v1/analytics/tables`
  lists them (runs by week and agent, items shipped by week and scope,
  waits by week and scope, AI spend by week, space, and person, and in all by
  week and by day, and the top searches by week), and `GET /api/v1/analytics/tables/<id>`
  answers one as `{ columns, rows }`, typed columns and rows in their
  order, newest week first, counted over what the caller may open and
  kept under 60,000 bytes by dropping the oldest weeks, with
  `X-Vantage-Weeks` saying how many it kept.
- **Searches and misses.** The hub counts every search it answers, by its
  pages, `vantage_find`, the API, the plugin's bridge, and Sprout
  (VAN-3127): the words, where they were aimed (a workspace, a document, a
  registry, or the whole hub), the door, a person or an agent, the day, and
  whether it found anything. It keeps no name, address, or agent. Case and
  order fold; a pattern stands as written. `analytics/<zoom>` lists both
  the searches and the misses, each place's words to whoever may open it,
  the whole hub's at `estate` alone, and a personal workspace's to its
  owner alone. Words that miss as often as the workspace's `searchMisses`
  (5 unless it says; 0 for never) raise an insight for its scope's steward,
  which ends once they find something. The Health room lists the top
  searches, and `vantage_searches_weekly` hands them to Orrery, with no
  personal or restricted workspace's words in either. The telemetry counts
  searches by door, and no words leave the hub in it. A search is kept for
  the workspace's `searchDays`, or `HISTORY_DAYS`. A static site sends a
  miss to the telemetry its publication names, never to the hub.
- **Time and utilization.** A time system connector reads whole periods,
  read only: hours and planned hours by person, charge line, and day,
  each project's labor cost by month as the time system computes it, and
  the people, charge lines, and working calendars they name; each push
  replaces what the hub held for its periods (VAN-3097). These are the
  daily counts of time from the time system. Time a person logs on an
  item or the timesheet is a separate source, kept in the item log and
  `time_log`; the two never mix. Its planned time replaces the plan the
  timesheet shows (VAN-3095). People match by the catalog's time system
  id, then by work email; a charge line goes to the scope whose line at
  `time` names its project and agrees on every other key it names, the
  most keys first. Capacity is each working day's hours from the
  person's calendar, or the organization's expected hours at `time` for
  a person with none.
  `utilization/<zoom>` answers hours over capacity by program, person,
  and week for a month or a week, beside the items shipped in the window;
  hours by person open as numbers about people do (VAN-3094). Labor cost
  leaves for the catalog as `vantage_labor`, one per program and month,
  with no person and no rate (ORC-4012).
- **Many writers.** A rewrite of a record, an item, a page, or a document
  that exists merges from the version its writer read: the version a
  write names, or the one the run last read whole. Only what the writer
  changed lands, by field, label, and line; where both sides changed one
  place nothing saves and the conflict comes back. A rewrite with neither
  is refused, and a document save over the API names `expectedVersion`.
  Any record, page, document, view, or item can be leased by a run for
  20 minutes, renewed by any call it makes on the thing; an item's lease
  is its claim.
- **Live runs.** A run beats every 15 seconds for its whole session,
  with where it sits and where it stands in git; a beat is a row on the
  run, never an item event, and the first one makes the run, so a session
  that touches no item is a run too. From a checkout the bridge beats.
  Everywhere else the plugin's session script (`scripts/session.sh`)
  does, with a shell and `curl` alone, and ends the run when its Claude
  process is gone. That session holds no token its hooks can read, so
  its helper sends a run key beside the run header: the door keeps the
  key's hash on the run as the signed-in connection starts, under the
  connection's own name when the helper came before the hook and names no
  run. The session's first report names its run and speaks with the same
  key, and the hub moves the key to that run; a call that sends the key
  and names no run is that run's from then on. A session that reports
  with a saved token sends the key beside it, and is tied the same way.
  The key
  then opens the session routes for that one run (`POST
  /session/beat`, `turn`, `name`, `opened`, `spend`, `stop`, `end`) with its
  person's reach and nothing else of the hub. On those routes the key is
  the call's bearer (`Authorization: Bearer vrk_<key>`), so it passes an
  estate's front door as a token does; it signs in no one anywhere else. A run somebody else's
  person made is never taken by a key or a header. A beat's answer says
  what people said and did to the run since, and the session's hooks
  hand it to the agent after its next tool call or prompt. The run takes
  its title from the first line of the session's first prompt that is
  what was asked: a leading line wholly inside square brackets is a
  harness's note about the message, never the name (VAN-3169). The hub
  starts a run when it first hears of it, and a session may have been
  open before that: one resumed in a new process, or one that began
  while the hub could not be reached. The session's hooks read when it
  opened from its transcript, the first line with a time that is the
  session's own (a fork carries the lines of the session it left, and
  those are not), and say it once (`POST /session/opened`). The run's
  start moves back to it, never forward, and never past the hub's own
  clock, so a claim's `began` is bounded by when the session opened, not
  by when the hub first heard of it (VANW-1428). Its
  claims last while the beats arrive. A worker pass
  every 15 seconds ends the claims of a run unheard for 45 seconds as
  `lost`, and claims past their end as `lapsed`, with the notice; a
  session that closes ends its claims as `exited` at once; a person stops
  a run by letting go of its claim (`stopped`), and the run's next write
  to the item is refused. A lost or exited run that beats again (a
  session resumed in a new process) is live again and takes back each
  claim nobody took. The plugin's hooks say whose turn a session is on
  (`POST /session/turn`, VANW-1354): the agent's from a prompt or a tool
  call, its person's while a tool asks them something (a question, a
  plan to approve, a secret) and once a turn ends with nothing left for
  the agent; a live run whose turn is its person's, with no act since,
  reads in Builders' Today as waiting on them, not working. What the
  tool asks goes to the hub as it opens (`POST /session/ask`, VANW-7789):
  the question or the plan as the tool draws it, and of a secret its
  label alone (VAN-2044). It lives in `run_asks` only while it is open
  there: `POST /session/ask-end`, the next turn, or the end of the
  session deletes it. Its person alone reads it, on the agent's panel
  and under Needs you, and answers one question there
  (`POST /runs/<run>/answer`); the listener on that computer carries the
  answer to T3 Code. Several questions on one card, a plan, a secret, and
  a session in a terminal are shown, and answered in their own app. The hooks
  report each commit a session's shell call made, read from the log the
  checkout keeps of its own HEAD, so a quiet commit counts
  (`POST /session/commits`, VANW-1426), with its message and the files it
  changed. The hub keeps the items the message names and the files that
  draw a screen, and claims each item it names that nobody holds for that
  run at once, as the session's own claim, with a walk-in go (VAN-3172),
  so its builder counts as at work while it builds. A commit the git
  connector reads that a live run reported making claims what is still
  unheld the same way; a run whose folder only stands on the commit
  claims nothing, since another session in the same checkout made it
  (VAN-5035). A commit that says an item is done meets every code
  line of its Done when still open, so no session ticks a list by hand
  and no hook stops a turn to ask for it. A line a person's open step
  blocks stays open, and holds the item open with it, unless a `Meets:`
  trailer names that line. What no commit can prove is
  asked for (VAN-3135): a session whose commits changed a screen of an
  item with no picture of it since the session began, and no note that
  starts `No picture:`, or that said an item is done with a line marked
  `(picture)` or `(live)` open, is sent back once for each new commit,
  handed out or not.
  A run from before a session named its own (VAN-3167, VANW-1388) is a
  piece of one. The hub named a run for each connection (`mcp:`), which
  was one session's, and filed an agent's calls that named none under
  the agent (`agent:`), many sessions' in one run. `run_parts` keeps
  which session a piece was: the run whole, or a stretch of it by
  position. An event's run is its session's from then on: the event keys
  file it there, a rebuild of them gives the same answer, and every read
  of a run follows them. A piece with no event left has no row, and its
  address opens its session. The machine that ran the sessions says
  which piece was whose, from its transcripts:
  `scripts/sessions-join.mjs`, which ships with the plugin, reads what
  waits (`GET /api/v1/past-sessions`), places each event, and joins
  (`POST /api/v1/past-sessions`). An event is a session's when that
  session's call was in flight as the hub wrote it: the one such call
  that names the event's item, or, in an agent's run, the only call to
  the hub in flight, since a bulk call names no item. A call names an
  item by the key it had then, so the hub says the key an item held as
  each event was written, from the item's own history, and each other
  key that still finds it. A fork carries the lines of the session it
  left: those calls were that session's. The hub says how
  each event reached it: one that came outside MCP was a shell call's,
  so a tool call in flight is no evidence alone. A connection goes whole to the session whose
  calls name more of its events than any other's; an agent's run goes by
  stretches, each ending at an event no one session could have made. An
  agent's run is its machine's to place: the hub offers it only to an
  agent that signed in from the same machine, and refuses a stretch of
  it from any other, since a program's agent or another machine's made
  calls these transcripts never saw. The script adds a session the hub
  never heard of, by its first prompt, and says what it could not place:
  a script nobody ran in a session, a bulk act, a call two sessions
  could each have made. Those events stay where they are. Only times,
  item keys, that first line, and the folder leave the machine. A person
  joins only their own runs, and a join sent again changes nothing. A
  stretch named on a later pass is joined around what was joined
  before, and one that ends on another session's event is refused.
  An item is under way only while someone is on it (VAN-3136): a person
  holds it, a run's claim is live, or its met lines wait on a release.
  Whoever starts or reopens an item holds it, or its run claims it. The
  worker's start pass and the end of each claim move started work nobody
  is on to rest (VAN-3164): it stays started, in progress, until it
  ships, drops, or its owner sets it aside. A stream, a top level
  outcome and its parts, or work under no outcome (VAN-3165), orders
  work and holds none back: `start_limit` is retired, and only builders
  at once and spend hold a start (VAN-3211). An epic only groups work,
  and no builder is handed one (`tracking/epic-work.ts`): a person's
  Start on one gives each of its open parts no go holds yet a go, and
  the hub starts each that waits on nothing with a builder of its own.
  Parts filed later have no go. A session that takes an epic as its own
  keeps it whole. The lineup (`tracking/next.ts`) names every
  free item of each running epic, never one for an epic, and what
  carries each: a go, so the hub starts it, a run that took it, or
  nothing, so it waits to be started. Every board lists
  what is in flight first, by stream, then how fast the type fills and
  empties: items filed in each of the last four weeks, and how long the
  ones closed lately lived (VAN-3186, `tracking/pulse.ts`). A scope states its committed `hours` a week at `steering`, and a roadmap says what each such owner holds in now against them, from the measured time of its items' sizes, with unsized and unmeasured items counted apart (VAN-3050, `steering/capacity.ts`). Work becomes `now` only in a plan a person runs (VAN-3211): an agent proposes a plan change, and only a person runs a plan or, once it runs, adds to it. One function answers what is next
  (`tracking/next.ts`): outcomes by horizon then place, parts by place,
  an item with open parts never next, and an item held, blocked, or
  asked skipped with why; for a program, the next
  item of each running stream, and the program read adds the next goal
  to hand out: the first stream that runs nothing yet and may start whole,
  with the item it begins at. The board, the queue, the program read (`#next`), the Desk's
  free to start, and the check that carries started work all call it.
  A workspace that mirrors a tracker
  is left alone: its tracker holds its items. While a run's claim holds, another agent run's
  writes to the item are refused. After an unfinished end the item is
  held two minutes for the same agent, and the next claim answers a
  resume card. A person's pages (the Desk, an item) listen on
  their own stream, `/api/me/events`, and read again when something of
  theirs moves (VAN-3080). Reads, outlines, and the viewer show who holds it and
  since when, and a lease never blocks a write. A note or question on a
  thing goes on the broker naming its leaseholder and owner, and each
  person named is told through Dispatch (VAN-3066).
- **Owners.** An item has one owner, a person or a team, who answers for
  it; assigning sets it, as an event. The owner delegates it to agents:
  any agent acting for the owner, or one named agent, also an event, and
  only a delegated item is in the agent queue, beside the items a role
  waits on. An item serves a scope from the tree, checked when it is set;
  with none it serves its workspace's, and a new item with no owner takes
  that scope's steward. The lists filter by owner, by scope with the
  scopes under it, and by delegated. The card shows the owner, the
  delegation, and the live run; a board card shows the owner and a mark
  for a live run. A move that says `independent: true` is refused to
  anyone who held or claimed the item and to agents acting for them; the
  shipped approve says it (VAN-3024).
- **Standing delegations.** A scope's steward, or a kind's owner (a
  person who writes the kind's workspace), gives one agent a scope with
  every scope under it, or a kind, until an end date, with a policy that
  lists the acts it may take there alone: file, split, link, order,
  dates, triage, risk, status, ask, delegate, and close (an item
  with no proof and no change for the delegation's stated days). A
  delegation is a hub record of its own, its events the truth and its row
  their fold, like an item. It binds only a background run, one that
  says so in its run kind (a delegation's or a routine's); in a session
  its person started, the same agent acts with that person's authority,
  and no delegation widens or narrows it (VAN-2020). A person grants and
  revokes one, on the
  agent's page, at `delegations` in the text verbs, or at
  `/api/v1/delegations`; an agent never grants. Every move and change an
  agent makes on an item a delegation gives it passes that policy in the
  one gate, and the event names the delegation; history reads "under
  delegations/3 from the grantor". An act the policy does not list is
  refused, saying the agent may propose it, and the grantor is told. A
  move for people, an approval, accepting a proposal, granting an
  exception, and accepting a decision are refused to an agent under any
  policy. An item its owner handed to the agent one by one is worked
  under that hand-off. The queue offers an agent every open item a
  delegation in force gives it (VAN-2010).
- **Routines, budgets, and undo** (VAN-3054). A routine is a standing
  delegation with a trigger: a move of a kind's item into a state, an
  item delegated to the delegation's agent by name, item events whose
  item matches a query, or a cron schedule. The delegation's grantor makes
  one at `routines` in the text verbs or `/api/v1/routines`. The hub fires
  it from a job that reads the item events since its bookmark, never on
  its own agent's events, and keeps each fire: one `vantage.routine.fired`
  event on the broker names the routine, its items, and the run id the
  runtime works them under. A `handout` rule on the routine (one item a
  run, or a pack) says how items group into runs. A budget on an agent or
  a routine, at `budgets`, caps money, tokens, runs, or items in a day, a
  week, or a month: the queue gives nothing past it, a new claim is
  refused, a routine holds back, and the people who answer for it are
  told once in the window. A person undoes a run, or picked changes of
  it, as new events that reverse each one; a change someone made since
  to the same field is shown and left unless named.
- **The live run on an item** (VAN-3065). A runtime reports its run on
  the item as events: started (runtime, agent, stage, lane, round,
  trigger), stepped (step, status, links), and ended (outcome, whether a
  retry can help, commits, pulls, pipelines, tests, evidence for each
  done-when line, files, the one file that is its summary page, time,
  and cost), in one shape for every runtime
  (ORC-4007). The item folds its newest run. A note may be addressed to
  the run working it, or to its next round; a question takes the chat's
  question shape (VAN-3142, VAN-3147): a header, a line that says why it
  is asked now, the question, and choices, each with a label and a line
  that says what it does and costs, one marked as the asker's pick with
  one line that says why, and several picks when it allows them; or
  words on purpose, when the answer is a fact only the person holds. A
  question with neither, with no pick, or with a pick that gives no
  reason is refused with the shape, and so is one that lists choices in
  its words and sends none. An agent's question is one of four things,
  which it names (VAN-3186, ORC-2007): a ruling where the work clashes
  with a record or an item it names, a choice between two answers that
  are each the best, a fact only the person holds (in words, or in
  fields when it is values the agent writes, where sending the values
  is the yes), or a yes to an act the agent can do that no Orrery action
  does, with the act as its one choice. A yes to an act an action does is that
  action's run, approved by its person. A presence only the person can
  give (their body, their own sign-in or secret, another human, or an
  act the hub keeps from agents) is never a question: it is a step card
  (`task`), which says which presence and why, and names the open Done
  when line it blocks. The hub refuses a step a machine can do, naming
  the path, and every step ends with one press on Not needed, counted
  as a miss against its writer.
  Any other is refused with what to do in its place: leave to go on is
  never asked, and where an item is filed is the agent's pick, noted on
  the item. What may wait on a person is one table of standing rules
  (`tracking/ask-rules.ts`), read by every item's turn, so a card a rule
  refuses is on no Inbox from the release that carries the rule:
  started work never asks its person to hold or stop it; started work nobody
  holds goes to its owner's agents, and a goal goes on by the work toward
  it (VAN-3188); a plan whose space names no person to approve it is the
  agent's that starts the work (VAN-3186); a follow-up someone else owes
  waits on them until its due date; a draft plan asks its owner to start it
  only from its own start day, and one with no day asks nobody
  (VAN-3211); and a proposal an agent files only to
  set labels, order, or links, and puts nothing in a plan, is
  applied by the hub, keeping a label set since. One pass, run at
  every start of the hub and by the worker every ten minutes, makes what
  a refusal needs written and tells each person once, as a `unasked`
  event that shows under Updates on their Inbox and on the item's page,
  with what the hub did, why, and the way back. A change to what may wait
  on a person is a change to that table, with a new `since`, and nothing
  else: the next start clears its pile on every hub. A woken conversation tells its person what shipped and what
  waits on them, never what runs next. The side that asked rewords an open question
  in place, and it keeps whom it asks, who asked, and the run that waits
  on it. A question still open when its item closes closes with it. The
  item page leads with an open question, above the item, and
  offers no Report done and no forecast while it is open. A person picks a choice, or answers in words or with up to four pictures they pasted, dropped,
  or picked, no words needed, which clears the
  question and moves nothing (VAN-3137); the answer records the pick or
  the words, and the event to the asking run carries both. A picture
  lands on the item as a file in the write that lands the answer, the
  event names it, and an agent's read of `<key>#files/<id>` hands it the
  picture itself. The answer
  goes back to whoever asked (VAN-3146): a Sprout conversation that
  asked, as its next message in the write that lands the answer, with no
  claim and whatever else the item waits on; the run that holds the item,
  else the session that asked, woken, else, where the item's owner
  answered a step or a question of a run that had claimed it, a new
  session started as their Start starts one, inside the fuses (VAN-3200),
  with the answer in what it begins with, else the first place in that
  agent's queue until a session of its person claims the item; a
  question the hub asked goes to the owner's agents, and one a person
  asked tells that person. The Desk, the
  item page, and Sprout draw every item question with the chat's
  question card, an old question's bare labels as choices with no line. The side that asked (the one who asked,
  an agent of the same person, or for a question the hub asked, the
  item's owner and their agents) may withdraw one it no longer needs,
  with a note that says why; a withdrawal answers nothing; a
  run that ends failed or out of budget asks for a person, who retries,
  refines, or withdraws it. Each is an item event, so the broker carries
  it to the runtime. An agent reads the rounds at `<key>#runs`. The item
  page draws the run working it with its newest step, a runs panel with
  the runs that worked it on the one lane of runs (VAN-5059 point 8,
  the lane Today's day and Builders draw), earlier rounds folded, the question in the chat's question card, retry,
  refine, and withdraw, and what its agent's delegation lets it do alone
  and never. Every runtime reports what a run spent in
  one shape (ORC-4007), a laptop session too: `POST /runs/<run>/spend`
  sends its tokens so far by kind for each model and its peak, the most
  context one of its turns read since the report before; totals, never
  words. The plugin's Stop hook (`scripts/session.sh spend`) sends it
  from the transcripts of every session the run has had (a cleared
  conversation goes on in the same run), counted by `scripts/spend.sh`
  with a shell and awk alone, as the rest of the hook, so every machine
  the plugin runs on reports it. Each session counts only the turns it
  ran: a resumed session's transcript starts with copies of the turns
  before it, stamped with the session that ran them, and a forked one's
  copies are marked with the session they came from; counting either
  again would report a day's spend more than once. A report says how the
  run was paid: by the token (a key, a cloud's model service, or a
  gateway) or by a subscription, which meters no token. Against a
  gateway's count the Money room compares only work paid by the token;
  every report still counts against its run's items and the house cap. A run's own person
  can replace what it reported with a recount
  (`POST /runs/<run>/spend/restate`, every report again, in order), which
  mends a history counted wrong. The hub prices it at API prices
  and keeps each report that adds to the one before (`run_spend`); the
  difference between two reports counts against the items the run worked
  in that time, shared evenly, so an agent's folded run in an item's
  activity says how it ended, how long it took, its steps, what it spent,
  and its peak (VAN-5017); an agent's line that stands alone says what its
  run spent by then. A run's page and the agents list count the same
  reports in a run's spend and an agent's month.
- **Agent templates** (ORC-0060, ORC-2008). The runtime tells the hub
  which agent templates it has (`PUT /api/v1/runtime/templates`): each
  one's version, the mark it keeps that copy by, a hash of what its runs
  can reach, and what its tests said. The hub keeps the newest copy and
  the approved one (`agent_templates`) and who may use each
  (`agent_template_access`: everyone, a team, or a person). No other
  system's view of the catalog changes either. The first list a hub ever
  hears is approved as it stands. Until it hears one, from a runtime older
  than the list, the runtime vets each agent itself: chats, a start on an
  agent its person may use, and installed jobs run by name. After that a copy that reaches what the
  approved one does approves itself once its tests pass; any other waits
  for whoever acts in the Jobs room, and the approved one serves on. The
  template Sprout runs on is everyone's, an admin may use every one, and
  an install or a switch is its own yes. The runtime reads which copy to
  run off each conversation, install, and switch it reads back. An agent
  never approves a copy. Its page is under Agents and skills of
  the Sprout section (`/admin/sprout/agents/all`). Any item may run on any template its person may
  use (ORC-0077 point 10). Its owner starts the item on one
  from the item page, or an agent acting as them reads the places it may
  run (`<KEY>#templates`) and names a template in `delegate`. Either
  starts a conversation on it, on the shared host; with no pick it runs
  on the template its kind names.
- **The shelf** (ORC-1023). With its templates the runtime tells the hub
  every tool an agent can hold: what it is, its product's host, whose
  access its calls use, and its levels, lowest first, each with whether
  it changes something or sends something out. Each template names the
  tools and levels it holds. The hub keeps the list whole
  (`agent_shelf`), in words alone: it drops any address, scope, or
  credential it is sent, and the first sentence of a description is all
  it keeps. Every tool, a tab of Tools, lists each tool
  once, and each template there and under Agents and skills shows the tools it holds and
  what each can never do. A level's own word is no fence where the gate
  cannot tell a read from a change (`product_decides`), so the page says
  the product decides, and never that the tool cannot change a thing.
  `GET /api/v1/templates` answers the same to an agent.
- **Jobs** (VAN-3106, ORC-0062). A job is an agent template the
  runtime says runs as a workspace job or a personal
  job. Only an org admin installs one into a workspace, on request, and
  the install is the consent: it names the people a personal job serves,
  who must open the workspace. A workspace job is its owner's switch; a
  personal job is each named person's; an admin switches either for
  anyone, and a switch asks no one anything. A personal job acts as its
  person, so the runtime must hold their grant from the sign-in provider
  (VAN-3114): the hub keeps what the runtime last said as a flag on the
  person, asked when a personal job is turned on, before each personal
  fire, and when an item is handed to an agent. A fire for a person with
  no grant holds back, and the job says it starts after their next visit.
  That visit passes them: a signed-in person's page load with the flag
  at none goes through the runtime's silent pass and back to the same
  page, once per browser session. A run reads its workspace as a feed
  (VAN-3115): `GET /api/v1/feed` answers the run the things it has not
  finished (journal days, documents, items, and records), oldest first,
  each at an address the text verbs read as it stands, each once at its latest save, and `POST
  /api/v1/feed` commits a cursor per install and person through a token;
  a new cursor starts at the beginning, and a job with a cursor is due
  while its feed has anything left. A trigger
  (a saved journal day, item events, or a cron schedule) passes a plain
  check before it fires, so a clock alone never fires a run (ORC-4007).
  A fire past the install's budget, an amount over a rolling window
  (VAN-3119), or the organization's monthly cap holds back;
  any other runs on the runtime's shared host line, keyed by its run id,
  waiting while the line is down and refused for good when the runtime
  does not say it hosts the template. It runs as a conversation on
  its template whose first message is its brief (ORC-0077 point 1): its
  person's, or for a space job its installer's, held by the space so its
  owners read it, out of their list, its
  turns paid by the install's budget, never their allowance. The runtime reads the
  install back at `/api/v1/installs/<id>?person=`, with its budget,
  whose window it holds its runs to in place of the template's. Each switch shows a
  meter counted from the hub's own fires and turns, and its last run,
  with the items that run made. A reviewer job grades a sample of the
  runs of the jobs Vantage ships against each job's rubric (VAN-3216). A personal job's meter also counts each person's
  last run that went out from the acts it left (VAN-5022): how many
  things it moved and made, and how many the person undid or dismissed,
  never what they were, so an admin reads what a run did without opening
  where it put them. Every space's panel has a Jobs line, with how many
  are on, that opens the space's jobs at `/w/<slug>/jobs`; Your jobs
  rolls up a person's switches across spaces from the same card. An
  admin sees every workspace's and job's spend in the Jobs room at
  `/admin/jobs` (VAN-5048 point 4): Installs lists every install by
  workspace on the same card, each with its switch, Run now, last run,
  spend, and Remove, a personal job once for each person it serves, beside
  the stop on every job in that space; Install and rules installs a
  template and keeps the rules that install by kind (the old
  `/admin/jobs?workspace=<slug>` link opens it); Spend and limits holds
  spend by workspace, what people undid, and the models and cap. A template's agent token made with
  `workspace: installs` reaches only the workspaces its template is
  installed in, and only the install's own workspace on a call that names
  the install in `x-vantage-install`. The in-hub loop of VAN-3082 is not built.
  A template names the kinds of space it fits (`fits`), the settings each
  person picks values for (`settings`), and what counts as work (`work`:
  `each` runs at every time picked) (VAN-3112). A template that offers
  `every` (`day`, `week`, `month`, `quarter`) runs as often as whoever
  holds the job picks, a space job's owner for the space, at 06:00 on
  the estate's clock on the period's first day, on the same trigger as
  `times`. A template or an install whose model is `strongest` runs on
  the model `job_settings.strongest` names at each run, which an admin
  sets and may not clear while an install uses it (VAN-0015). An admin installs it into
  one workspace that fits, or into every workspace of a kind with a rule
  that also reaches each workspace made or changed to fit later; taking
  the rule away removes the installs it made. A template that offers
  `times` fires at the times each person picked, in the estate's time
  zone, on the organization's workdays only: the days its time settings
  expect hours (Monday to Friday unless set). A template may name the
  job of the same person it starts after (`after`, VAN-3217): at a time
  its person picked, its run pairs with that job's time of the same name
  (morning with morning), waits until that run ends however it ended, and
  runs on the clock when the person did not pick that time for the other
  job, has it off, or its run is held, refused, or never came. An install
  keeps its template's settings and `after` as the template says them now,
  so a template's new version moves the times of every install made
  before it, and a person's own picks stay. A personal job installed on `{on: nightly, at: HH:MM}` fires each
  night at that clock time in each person's own time zone (their
  `time.zone`, else the estate's), once a day, only when their journal
  changed since its last run; its trigger names the person's `day` there.
  With `each: true`, or a template whose `work` is `each`, it fires every
  night, changed or not, and after tonight's run once for each of the last
  7 days whose night was missed, held back, or failed, or whose run ended
  without saving that day's journal page: saving the page, with or without
  a change, is what closes a night (`job_fires.closed_at`).
  A job that is on also runs once by hand, with no schedule and
  no check for work (`POST /api/v1/installs/<id>/run` with `{person,
  ask}`, or Run now on a space's Jobs page, Your jobs, or the Jobs room): its person for themselves, an admin
  for a person it serves, a workspace job's owner or an admin; never a
  background run. The fire keeps who asked, its event's trigger is
  `{on: hand, ask}` (with its person's `day` today, for a personal job), and a budget still holds it back. A template with `fence: own` is fenced (VAN-2024): the hub lets
  its run write only in its person's personal workspace and their
  restricted area, whatever its person may write. Turning a fenced job
  on lets background runs write the journal of both. A fenced run moves
  a document, or one passage of a journal day (`vantage_move` with
  `passage`), into the area; each move is an act on the person's Desk
  that Undo takes back (VAN-5022), and nothing it does moves out. A
  runtime's call as the person names its run (`x-vantage-run`) and that
  it is a background run (`x-vantage-run-kind`), which is how the hub
  finds the fence; `POST /api/v1/workspaces/~/journal/<day>/move` with
  `{passage}` is the passage move over HTTP, and `GET /api/v1/me` names
  the person's own area as `area`. The runtime keeps none of a fenced
  run's words (VAN-2026): when the run ends it hands them in with
  `POST /api/v1/jobs/runs/<run>/report` (`{summary, left, review,
  files}`) as the run's person, and the hub keeps them as the run's page
  in the person's area, in the folder `<template> runs`, with each file
  as a page beside it. The Desk's run row links the report.
- **Proposals.** A change a background run may not make alone, or one a
  person puts before others to accept, is an item of the shipped kind
  `proposal`, and an agent in a session never proposes to its own person
  (VAN-2020). Its body's `proposal` block lists changes
  (create, a label or a date, a plan, a place (`order`), a link, a drop) with
  a reason and evidence addresses, each resolved against the plan when
  it is written. It records the plan it was made against, as an event,
  and goes stale only when what one of its changes reads moves first:
  that label, that place, that link, or the item's state and body. Its
  owner accepts a stale proposal as it reads now, in one act, and the
  hub withdraws one whose every change is already so (VAN-3177). The hub shows it as a diff against the plan now, on the item
  page and at `#diff`, through lenses: the milestones its changes reach,
  before and after, where their risk changes; a forecast joins as
  another lens. Its owner hears that it waits for them, and accepts all
  of it or the changes named by id, or declines it with a note, in one
  act; an agent never does. Accepted changes land as ordinary events on
  their own items, each naming the proposal (VAN-3028).
- **Risks and requests.** The hub ships `risk` and `request`, and either
  may be a base. A risk has likelihood and impact (1 to 5, a number
  label's `min` and `max`) and a trigger date; its exposure, likelihood
  times impact, is worked out and shown. It links `threatens` to items
  and milestones, and a realized risk needs a `became` link to the item
  or incident it became (a move may need `link:<rel>`). Its lifecycle is
  open, mitigating, accepted, closed, realized. A request is filed by
  the space's members and the filers it names (VAN-2027: a filer
  files, reads requests in public, and opens nothing else; the organization's filer row, which a
  space gets with its first request kind, is the open door), and by its
  stakeholders. A stakeholder (VAN-3155 point 13) stands on the filers'
  roster, never among the grants: they also read the space's open requests
  and every item of its roadmap in the public view, and no note, document,
  or other kind, and every write but filing and watching is refused by
  name. The managers of a team space's owner are its stakeholders unless
  the space gives them more or is restricted, and the space opens for one
  on its queue, then its roadmap. A person's own space is a desk of one
  (VAN-3155 point 19): its members' roster takes no filer and no
  stakeholder, and their direct manager and an org admin alone file
  there. The request list is made with the first request, each request is
  private, and the manager reads it in public and nothing else of the
  space but its goals (VAN-3108). The person accepts, declines, or
  resolves it. A request comes with its title, its body, its type, and the labels that type asks, from
  `/request`, `/request/<space>`, the verbs, or a module. The types are a list in
  the kind block (`types`: a name, a nature, the labels its form asks,
  an owner, and whether its requests are open); the shipped kind lists a
  question, a problem, and a change, a kind with its own list takes
  that one in its place, and a new request takes its type's owner. A type
  may name its approvers (`approvers`: people, teams, or `label:<name>`,
  the person its asker names on the form; VAN-3155 point 8). The hub asks
  each one question, approve or decline, in `tracking/approvals.ts`; the
  accept needs every yes (the `approved` need, worked out from the type
  and the answers in `tracking/approval-read.ts`, never a state), for the
  words they read; a decline declines the request with its reason as the
  public note; and nobody approves their own. `reply_approvers` names, the
  same way, who approves each public reply before it is sent
  (VAN-3163 point 4), and `follow_up` how long a question waits on the
  asker before the team asks again (point 5). Triage names its scope,
  owner, and size (a move may need `owner` and `scope`), or what it
  duplicates, asks the asker when it is unclear, and the work it became
  links `came-from` it. Its lifecycle is new, triaging, waiting, triaged,
  accepted, resolved, declined, duplicate, withdrawn. A request is read
  whole, in public, or not at all (VAN-3155 points 10 to 12), which one
  function answers (`findReadable` in `tracking/access.ts`; `findItem`
  answers the whole alone and refuses a public reader). The space's
  people, its owner, and its holders read it whole. Everyone who asked for
  it, a person it asks, its approvers, a watcher, and while it is open everyone who may file there
  read its public view: `tracking/public-view.ts` and
  `tracking/public-log.ts` build it from a list of what is shown, and
  every way out (the page, the API, the text, the change feed, a list, a
  search, a notice, Sprout) draws from them, so a new field or event is
  hidden until it is listed. The work it became shows its title and
  state, and in a restricted or a personal space its state alone. A type
  says whether its requests are open, private when it does not say; its
  asker may keep one private, and only they open it again. Each note on a
  request carries its audience, the team's unless its writer says public;
  the asker's words, the note on a resolve or a decline, and a question
  to the asker are always public, and a note's audience changes only by a
  `note-audience` event. A file follows its note. The asker may add a
  note with files, change their title and words, and mark it a duplicate
  of one they can read. An asker from outside the space is never its
  owner by default, since an owner reads it whole. A request has one first
  asker and any number after (VAN-3155 point 3), each a `joined` event that
  `tracking/asker-join.ts` writes: a person who may file there joins an
  open one, an asker or the team adds one, a merge or a duplicate moves
  them to the request that stays, and someone who writes the space files
  one for another person, which keeps who filed it. Its lane, its words,
  its privacy, and its withdraw stay the first asker's. Work counts the
  people who asked for the requests it came from, each once, by lane,
  worked out from its links (`tracking/asker-read.ts`), and a list sorts
  by that count. A request stays
  open until its asker has what they asked for (VAN-3155): accepting
  needs its work (the `work` need: an item that came from it, or a
  `proof` link to work that exists, an item or another hub's item read
  by the `vantage-hub` connector), the hub resolves it by that proof
  once the work is done, asks its owner when all of it was dropped (naming
  each piece, why it was dropped, and what carries it on, read by
  `tracking/ended.ts` or, for another hub's item, by the connector from
  `GET /items/<item>/ended`; the open question is reworded as those
  change, and withdrawn once work is open again), and
  a person may resolve it with a note. A type that says
  `fulfilled_by: action` names no work (VAN-3163, `tracking/fulfil.ts`):
  its accept starts the one Orrery action bound to the type, as the
  person who accepts and once for each accept, and the hub links the run
  as the request's proof in the same act. The binding is an `on` entry of
  the action, read and written on the kind's flow page
  (`flow/type-actions.ts`) and never kept here; none or several refuses
  the accept, saying where to set it. The request reads Under way until
  the run ends: a good end resolves it with a public note of what was
  done, and any other leaves it open and tells its agents or asks its
  owner why. While it waits on its work it has
  no status of its own (VAN-3211, `tracking/request-status.ts`): its
  card, its row, and its stage line read the work's stage, the least far
  along of its pieces (Backlog, In a plan, Building, Shipped,
  `tracking/work-behind.ts`), and the work's card names everyone who
  asked through a request that names it. Its Done when is one its builders
  prove, never one that waits on its asker: triage rewords a line worded
  from the asker's side (VAN-3206). Another hub's item closes with its
  grade and its lines met there, and once every such item is proven
  with every line met, the hub meets the request's lines that carry no
  mark. A question or a problem report
  asks for no change and needs no alignment. A space keeps one kind built on each of
  request, risk, insight, proposal, goal, and follow-up (VAN-3103): a kind document
  that would add a second is refused, naming the one the space has, and
  the `double-kind` insight finds a space that already holds two. Under a delegation, changing a request
  is triage and accepting one is filing. A module or the estate's
  forwarder may file one through the event door. The program read lists
  a scope's open risks by exposure and its untriaged requests (VAN-3029).
  Triage is an agent's work (VAN-3134): a triage agent is a workspace
  job a person installs, never on by default. Where none is installed,
  nothing of triage shows, and a person accepts, declines, marks a
  duplicate, or asks straight from new. Where one is, a request goes to
  it by itself or with one press of Triage, waits in `triaging` on the
  agent alone, and the agent sets its type, priority, scope, owner, and size, finds
  duplicates, asks the asker, fits it to the roadmap, or hands it back
  with what it needs. For a request filed with no type, as mail is, it
  also fills the labels that type asks, from the request's own words
  (VAN-3163). It answers a question of a type that takes answers from the
  space's help pages first, and then does nothing more with it. The hub makes up no value for mail, and one the words do
  not say stays blank. Such a request needs a look while a label its type
  asks is blank: a fact read from the labels, never a state and never
  stored. A person fills the blank on the request page, the last one
  clears it, and `is: needs-look` lists them. A person sees only the decision, as one card with
  the agent's pick and analysis (VANR-391). It reads every request that
  waits on it, and the same askers' other open ones, before it works
  one. Requests that share a need become one set on one card (VAN-3155),
  and asks for what the hub already does another way raise one insight on
  the space, naming the help page to write. Turning the install off or
  removing it brings its requests back to new. Turning it on, or setting
  it to triage by itself, sends it the requests already in new by the
  same rule, except one it handed back itself.
  A request is aligned twice (VAN-3151): its problem is weighed against
  what its program wrote down when it arrives, and its fix is weighed in
  Shaping. An alignment is an `aligned` event a writer of the item's
  space writes with the `align` action: a verdict (`fits` or `against`),
  a brief of at most 1600 characters, and with `against` the line it
  goes against, quoted from an accepted record or from the seam of its
  spine that cites the record; the hub refuses a quote that is not
  there. It changes nothing on the item and stands until the item's
  title or body changes. The gate adds the need `aligned` to every move
  that accepts an ask (a request into a done state, an item out of
  triage) or approves a design, in any kind: an ask whose lane is weighed
  (its asker's, read now, or that of the asker of an item it came from)
  passes only with an alignment that fits,
  other work passes with none, and an alignment against holds the move
  for anyone (VAN-3148). The hub sends each new request whose
  lane is weighed to the space's triage agent, even where a person presses
  Triage for the rest. The triage agent declines a request alone only
  when its alignment quotes the line (the need `cited`, VAN-3149); the
  asker is told what became of their request, with the line, and may
  answer back, which returns it to new and tells whoever declined it
  (or the person their agent acts for) and its owner, not the agent.
  Each asker watches the request from its filing or their joining (`tracking/store.ts`),
  and may stop. Its watchers are told each public step
  (`tracking/request-steps.ts`): taken on, a reply, a question and its
  answer, resolved, declined, a duplicate, withdrawn, open again, and each
  piece of the work it became that is done. Each is a `request` notice
  built from the event's public form, so a team note tells them nothing.
  It goes by email by default, also to a person who never signed in, with
  a signed link that ends that one watch and does nothing else
  (`tracking/unfollow.ts`). A word the asker adds tells its owner and its
  holders. `vantage.request.notices` counts those emails, sent and failed.
  A kind's `#declines` part counts its declined items by the
  line each quotes.
- **Goals.** The hub ships `goal`, a kind a workspace builds on. A goal
  has a year or a period, a weight (its owner's review weight, in
  percent, VAN-3108), a category, a
  baseline and a target with a unit, a due date or a quarter, and a
  measure, manual or read from a connector's counted fact. Only a
  `measured` event sets its current value, with a note and where it came
  from, so its history is its chart. It links `part-of` goals in any
  workspace, several when it serves several, each link with its share of
  that parent (VAN-3104); work links `toward` it, and its progress is
  worked out on each read, in two parts (VAN-3105). Attributed is what
  the record supports: on a goal with no children, its measure, else the
  work toward it; on a parent, its children and its owner's own work
  (one more child, at the goal's `own` share, the same as each child when
  no shares are set) rolled up by share, so a measure never stops the
  rollup. Attested is what its owner adds on top: an `attested` event,
  points of the way with a note naming the work it covers, made only by
  the owner by hand, never by an agent or a job. The total is the two
  added, held at the target; a parent rolls up each part on its own, and
  every view draws one bar in two shades with each part's history.
  Confidence is how sure the owner is of the goal (VAN-3161): high,
  medium, or low, a `confidence` event made only by the owner by hand,
  never by an agent or a job, with what is in the way when it is not
  high. It shows beside the goal's progress on its page, in its text, and
  on the goals views, each with the day it was said. A goal kind lists
  the checkpoints of its estate's review year (VAN-3161): when each is
  due, the fields each goal and the person need, and the system the text
  goes to; the hub names no review system and no scale. A computed field
  reads a fact of the goal, mapped to the estate's words; a drafted
  field holds words a job drafts and the person changes, and a draft
  never takes the place of the person's words. A goal keeps each round
  as a `checkpoint` event that changes nothing else of it, the sent one
  with every field as it stood; only the owner marks a round sent, and
  the hub types nothing into another system. A person's pack for a
  round is every goal they own that year with its fields ready to copy,
  at `<workspace>#goals.<checkpoint>`, and a page at
  `/w/<workspace>/goals/pack/<checkpoint>` with a copy button on every
  field, where the person changes a drafted field in place. When a
  round opens (14 days before it is due, or the kind's `opens`), the
  daily pass files each person one task in their own task list, due on
  the round's day; it shows once in the Inbox and on Today and opens the
  pack. The person's own fields are kept on that task. Marking it done,
  by the person's own hand only, keeps every goal of the pack as sent in
  the same write. A weekly check-in asks only when a goal has no
  confidence said that week or a stale number, lists only those goals,
  and never files a second task while one is open or after its person
  discarded it. A number set by hand is stale when it was last measured
  before the last dated checkpoint was due. Fresh numbers come first: a
  round that opens for a person queues a run of each connector their
  goals are measured from. The pack names each field that waits for a
  draft, one not written yet or a draft older than the goal's newest
  note, measure, or attestation, and a goal's round
  (`<goal>#checkpoint.<checkpoint>`) holds its record since the last
  dated checkpoint: what a drafted field is written from, and nothing
  else. The goals job drafts each open round after the day's notes and
  measures; it never says a confidence, never sends a round on, and
  never writes over the person's words. A goal carried into a new year
  links `follows` to the goal of an earlier year it came from, and
  each names the other. Only the person and their
  manager read a round, in the pack, the goal's history, and the change
  feed, and none of it reaches the catalog. A
  goal's pace is the share of its own period that has passed, nothing
  before it and all of it after, and a goal more than 12 points under
  its pace reads behind; a goal with no period has no pace and is never
  behind, and no goal is judged against the calendar year (VAN-3159).
  One function works the pace out for every reader: the card, the text,
  Today, a space's Overview, and the goals page. Share
  alone rolls a goal up, and with no share set each child counts the
  same; a child's weight never enters a rollup. The shares under one
  parent, and one owner's review weights for a year across every
  workspace, that miss 100 warn and are never refused. A
  note may name where it came from, and a journal day kept in the hub
  notes each goal it names with a link back. The hub shows a workspace's
  goals by year, to people and to agents at `<workspace>#goals:<year>`,
  and the item query's `base: goal` finds every goal a reader may see,
  whatever its kind (VAN-3085). An agent keeps a person's goals
  through MCP alone: find, measure, note, attach, review, close the year,
  and draft the next; only the owner attests, in the goal's page or over
  HTTP. A goal has three shapes (VAN-3108): a department goal in a team
  workspace's kind; a personal goal in the person's own personal
  workspace; and a contributor goal, a personal goal linked `part-of` a
  department goal. A person's manager reads the goals in their personal
  workspace and nothing else there, read only; a scope's steward reads,
  read only, every goal under the scopes they answer for outside a
  restricted workspace (VAN-5066); and a parent's readers
  see each child's title, share, and progress. Sight runs up and across
  too (VAN-2035): a reader of a goal sees its line of sight, every goal
  above it through every parent to the top and the goals beside it under
  each parent, as a key, title, owner, state, period, share, and
  progress with its pace, and nothing else, at `<goal>#line` and on the
  goal's page. The line opens no goal. A goal in a protected area the
  reader is not cleared for is counted with its share and never named,
  on the line, among a parent's children, and among a goal's parents.
  What a goal carries of each goal at the top is its fraction by the
  rollup's own share rule, multiplied up each line. A personal workspace's
  Goals page is My goals: the owner's goals for the year in every
  workspace, Department and Personal, with their review weights summed
  and the dropped folded. A goal kind's `goals:` block names its
  categories, whether personal goals may contribute, its
  checkpoints, or the months of its two reviews when it lists none, and
  its words for a goal by its shape. The Goals place (VAN-5054) at
  `/goals`, on the rail after Orchestrate, is goals across every workspace
  the reader may see, cut by a switch: everyone, which goes by the
  tree's one root's name where the chain reaches it, then each scope on
  the reader's own chain in the scope tree by its own name, from the top
  down, then Mine. The switch lists only a cut that holds a goal the
  reader may see that year, so no choice opens on an empty page. A reader's chain starts at the scopes whose sign-in
  groups hold them and the scopes they steward; with no tree the switch
  is Everyone and Mine. A space's Goals line opens it on one more cut,
  the space (`cut=space:<slug>`): the goals kept there; a person's own
  personal space opens it on Mine, which carries their review (the
  weights' sum, each checkpoint's pack, and their reports), and only a
  report's personal space keeps a page of its own, for their manager to
  read (VAN-3108). It opens on Mine for a person and on their scope
  for its steward, where that holds goals; a person who owns no goal for the year opens on the
  nearest cut up their chain that holds one (VAN-5066 point 3), so a
  leader whose teams set goals sees them all the way down, and Today's
  Goals reads the same cut, named by it. A person who may see no goal at
  all reads what Goals holds and how it fills. Its first lens is one picture, the goal tree the
  layout engine draws, read from the hub at the page's own width
  (`/api/v1/goals/picture`, SVG or PNG): cut to Mine, the reader's lines
  of sight with each hop's share and the goals of other owners beside
  theirs; cut to a scope, every goal it and the scopes under it own,
  with the lines above. It exports as a PNG and as a deck of one slide in
  the reader's own workspace (`POST /api/v1/goals/deck`, or
  `vantage_deck_from` with `goals/<cut>#<year>`), a snapshot because a
  deck is drawn once for every reader. A document's goals view is drawn
  for each reader the same way, in the viewer and in an SVG or PNG
  export. A heat map lens lays the cut's goals out as one row per scope
  and one column per month, each cell the scope's goals against their
  pace at the month's end, built from each goal's history, opening that
  scope's table. Its table is the list engine's (VAN-5017): goals
  nested under the goal each is part of, with the line above the cut as
  a line of sight shows it, a goal that is part of nothing in a group of
  its own, columns a person picks, the item query as its filter, and a
  filter saved as a view. No goal has a type: one with child goals
  reads as an objective and one with a measure and none as a key
  result, in the kind's own words, as a badge at the front of its row
  (O in violet, KR in amber), an objective's row a shade stronger. It
  opens on Team (the scope a goal serves, or its space's), Owner, and
  Progress against its own pace. Every goal's bar says its status in
  color, the same on its own page: met at its target, on track, or at
  risk, which is behind its own pace (more than 12 points under it),
  with the gap to its pace tick hatched; a goal with no period and short
  of its target has no status. A goal past its target ends in an arrow
  and shows the share it reached, past 100%. Above the tree, the place
  counts the rows at each status in its color, at risk first, then the
  share of the year gone, for the year it is now. A key result part of
  several objectives nests under the first, with a pill that counts the
  rest. The tree is a grid: every row one line, each value in its own
  column, so a column reads down the whole set. Where its box is too
  narrow it scrolls sideways; only on a phone does a row stack. An agent reads the same place at the
  address `goals`, `goals/<cut>`, and `#<year>`, within the outline's
  size limit, with no tool of its own. The layout engine draws goals as
  a tree (VAN-5054 point 6), a view of kind `goals` that names a cut and
  a year and holds no goal: the top goals at the head, each branch as
  wide as its share, each goal a ring in two shades with a tick at its
  pace and a mark for confidence, a goal that is part of several drawn
  once with a line to each, and a goal that is part of nothing apart.
  The first levels run across and the rest hang as rows, by whichever
  count of levels fits a page best, at one of three densities by how
  many goals there are. It renders to SVG and PNG; goldens keep the
  placement of trees of 3, 30, and 300 goals.
- **Discard.** An item made by mistake is discarded (VAN-3109): a
  `discarded` event keeps it whole, read only, and out of every list,
  search, query, count, queue, rollup, roadmap, goals page, Overview, and
  notice, and a read of its key answers one line naming what replaced
  it. Only a closed item nothing needs: a live item's `part-of`,
  `waits-on`, `toward`, or `proof` link to it refuses it, and nothing
  else does. A record or a document that cites its key is history: it
  stays as written, the dry run names it, and wherever the key is drawn
  or linked it resolves to its pointer, `discarded, see X`, opening X.
  A citation is the whole key, bounded by what is not part of a key
  (`BR-SW-001` never cites `SW-1`), the one matcher every surface links
  by. Its owner, its kind's workspace owner, or an org admin discards
  it, never a background run; a `restored` event by the same people
  brings it back, one at a time, in a batch, or by a command on
  `is: discarded`.
- **Forecasts.** Flow is measured from item events: cycle time (first
  in progress to done) and weekly throughput per kind, owner, and agent
  over 90 days, or since the organization first tracked work when that
  is sooner, with the 50th and 85th percentiles; an item copied from
  another tracker moves at that tracker's own times, from its kept history
  (`forecast/moves.ts`). Each open work item
  and milestone gets a forecast range by Monte Carlo over those cycle
  times, its own team's first (VAN-3050): each part of a parent draws
  from the scope that owns it, a team with too little history counts on
  the hours a week it states, and the parent says which teams have none.
  A parent also grows in each trial as a past epic like it grew from the
  same age (`forecast/growth.ts`), since work is added while an epic is
  built.
  It weighs `waits-on` chains, parts, and each lane (stated
  capacity where the estate gives it, else measured; a measured lane
  finishes no faster than its measured pace). A milestone whose
  85th percentile passes its date is at risk. The critical path to each
  milestone runs through `waits-on` links and parts with each item's
  slack. A worker job keeps each organization's forecast against the
  feed's last position, the day, and the release that made it; a request
  serves the kept one and queues the job when it is behind, so no write
  or read computes it while one from this release is kept. Forecasts
  never write an item's dates. Agents read them at
  `<key>#forecast`, `<KIND>#flow`, and `<KIND>#critical-path`, and what
  each size took at `<KIND>#sizes` (VAN-0007). A worker job, `work-times`,
  asks the estate's meter how long agents worked on each finished item
  (VAN-3124), splits a run's time by its commits and finishes
  (`tracking/work-time.ts`), and keeps it in `item_times`, which may be
  thrown away and is worked out again for the last 90 days; a hosted
  conversation is timed by its own events. A part of a
  stamped plan forecasts first from its step's earlier runs: its line of
  same-kind `came-from` copies, three or more finished in the last 365
  days; `<key>#steps` and a starter's page show each step's runs; the
  proposal diff reads them before and after; the item page and the
  timeline show the range (VAN-3030). Every forecast shows how often its
  85 percent day held (VAN-3055): the job plays the forecast of each item
  and milestone again as of the moment work on it began, from the events
  up to then (`forecast/replay.ts`), and judges it the day after its 85
  percent day, per scope and kind, with work that had parts when it was
  forecast apart from single pieces, over 90 days (`forecast/holds.ts`).
  One that holds under 70 times in 100 says so, and names how many misses
  had work added after or waited on late work. The played rows
  (`forecast_replays`) may be thrown away; the job makes them again.
- **Insights.** A shipped kind, `insight` (VAN-3032): a finding with its
  evidence by address, a scope, an owner (the scope's steward), a
  severity, and a fingerprint of its facts. Detectors are plugin files in
  `packages/hub/src/insights/detectors/`, each a pure function from the
  facts the hub gathers (waits on outside tickets, agents' runs, and from the counted facts run spend, items
  that came back, and waits per scope and week, the forecast's
  milestones, work under way, refused standard editions, what each
  size of a kind took in run records, work under way older than the 85th
  percentile of its scope's finished cycle time for its kind (VAN-3055),
  the acronyms a space's pages use that no
  glossary defines, the pages of a space that say the same thing word for
  word (VANW-267), and roadmap health: each kind with a
  horizon and its open items, the records that owe work, and the records
  on no seam of the spine) with fixture tests. Roadmap health (VAN-3067)
  is nine detectors, each ending its own card once the roadmap no longer
  shows it. They run after events, once per burst, and nightly as a net that
  reports what no event raised. The insights model reads the item feed
  from its own bookmark and queues one run for each organization a
  stretch touched; a write never queues one, and a change off the feed
  (a decision record) asks for its own. A retired detector is named with why, and
  a full run dismisses what it left open with that reason. A person's
  load is never an insight (VAN-3088).
- **Load.** A person's open work items, in every workspace in service,
  mirrored ones too, against the pace they finished items at: each item
  on the day it finished, an imported or mirrored ticket on the day its
  tracker closed it, over ninety days or since the organization's oldest
  item (VAN-3088). Over is more than eight open and more than eight weeks
  of work, or more than eight open with none finished. The person reads
  their own on the Desk and in `@me`; analytics shows a Load table for the
  zoom, counted over what the reader may open, to those who may read
  numbers about people (VAN-3094); the catalog carries it as
  `vantage_person`. It is a fact to read, never an item. A finding is filed in the insight kind
  nearest its scope, else the organization's first, and its owner is told.
  The owner's `@me` and Desk fold open cards by workspace and detector,
  one line or row each with its count and first card, read past a work
  wait's scan, and leave them out of what the owner owns, so a
  detector's first run never buries a question or their work. It ends acted on once an item
  links `came-from` it or it links `became` to an item or a record (the
  hub links the other end), or dismissed with a note; the same facts
  never raise it again. A detector of how things are set up (a steward
  that names nobody) ends its own card once the finding is gone: the hub
  dismisses it with that reason, and raises it again if it comes back. `openInsights` lists a scope's open ones for the
  program read.
- **Status editions.** A scope's status update is an edition at
  `status/<scope>`, numbered from 1 and kept, edition n at
  `status/<scope>@<n>` (VAN-3031). The hub fills its facts for the scope
  and the scopes under it since the last published edition: shipped with
  proof, started, slipped against plan and forecast, milestones at risk,
  risks raised and realized, decisions accepted, open asks of people, and
  run spend, each with an id. The words cite facts by id; a write that
  changes a fact or cites an unknown one is refused. A background run writes the
  words under a delegation that lists `status`; the steward, the owner,
  or an admin edits and publishes, and an agent in a session for one of
  them edits. Publishing tells the watchers, the
  owner, the steward, and each serving workspace's notification `to`
  through the event desk, and every saved edition is an event on the
  estate's broker, a published one with its words and facts. A published
  edition is fixed. A fact about a thing in a restricted space shows only
  to a reader who may open it; anyone else reads how many are kept from
  them, and none goes out with the event.
- **The program read.** One scope's card at `program/<scope>`, read with
  outline and read and never written (VAN-0003, VAN-5002): its outcome
  and owner, the roadmap by horizon, milestones with forecasts, the
  critical path and slack, chains held by an open wait, overdue and aging
  work, open work past one run, questions and reviews waiting on people, open risks by exposure,
  untriaged requests, proposals waiting, open insights, departures from
  the scope's standard, and agent load and spend, inside
  `BUDGET.programChars`. Each part reads whole at `#<part>` and is named
  on the card with that call. Every part covers the scope and the scopes
  under it, and the items of every space that serves the scope as its
  program, never the program's ancestors (VAN-3017); an item with no
  scope takes its space's, and a mirror's space with none takes its
  sister's (VAN-3076). A scope with scopes under it adds `#programs`, those directly
  under it graded at risk, watch, or on track and listed worst first. A
  bookmark per person, agent, and scope keeps the feed position read
  last: the card counts what changed after it, and `#since` answers it
  by item and moves the bookmark. People read the same card at
  `/program/<scope>`. The code is `packages/hub/src/program/`.
- **Events on the broker.** With `BROKER` set, every item event (items,
  proposals, insights), every standing delegation's event, and every
  saved status edition is written, in the same transaction, to an outbox
  as a CloudEvents 1.0 structured envelope with the suite's extension
  attributes (actor, authority, cause, effects), and a delivery job is
  queued with it (VAN-6002, Orchard decision 1008). The worker sends what
  is due, marks what the broker took, and tries a failure again later,
  15 seconds and doubling to an hour; nothing is dropped and no write
  waits on the broker. A sweep every five minutes is the net for a lost
  job, and the change feed stays the net for a receiver. Brokers are
  plugin files in `packages/hub/src/events/brokers/`: an Azure Service
  Bus topic (workload identity or a connection string from a secret) and
  any CloudEvents HTTP endpoint. With no broker set, nothing is kept.
- **The event door.** `POST /api/v1/events` takes one CloudEvent from a
  module app an admin registered: its `source` must be `app:<client
  id>` of the app that signs it, and the app must work the request kind
  it files into, or nothing is filed (Orchard decision 1008, point 4).
  `vantage.request.filed` files a request for the asker it names, who
  files into the space (VAN-2027), in the scope it names; one source and id files once
  (VAN-3029). Its data says `by: mail` for one that came as mail. An asker the hub has not met becomes a pending person. Its
  words are swept for secrets before they are stored, and each file waits
  under `held/` in the blob store until the `file-sweep` job has read it:
  text in the hub, a picture or a PDF by the renderer's `/read`, which
  holds no secret and reaches no network. A hit is masked in text and
  deletes any other file, as does a file nothing could read; a `masked` or
  `withheld` event says the kind and never the value (Orchard decision
  1026). `packages/connectors/src/secret-mask.ts` is the one scanner. `vantage.tracker.changed` has each live mirror of the
  tickets it names read them again from the tracker (VAN-3076).
- **A person's own work** (`@me`), drawn on the Desk (VAN-5017): what waits on them (a proposed record they rule on, VAN-3069,
  naming what it supersedes; a review, a question for the
  owner, a move a role of theirs names, less an approval of their own ask
  and a review of their own work), their agents' live runs, what they own and is not
  done, what of theirs (owned, held, or watched) is overdue or due soon,
  what they watch, the notices the hub sent them, and their load in one
  line (VAN-3088). What they asked for, filed or joined, in every space is
  one read beside it (`tracking/asked.ts`, VAN-3155 point 14): open first,
  each row built from the request's public view alone, even where the
  reader opens the space whole, a question on one answered in its row, and
  the drafts they keep (`request_drafts`, private to them, sent once as an
  ordinary filing, and shown for 30 days as the request each became). The
  Inbox draws it as Your requests, it is the whole home of a person who
  writes in no space but their own (`Facts.asker`), and an agent and
  Sprout read it at `@me#requests`. With `CATALOG_ASK`
  set, what waits on them in the estate's approvals inbox from other
  systems joins Waits on you, decided on the Desk's stage by running the
  record's own row action for them, so the owning system's rules decide
  (VAN-5013). An act the catalog marks as needing the person's own
  sign-in (a run made as whoever approves it) is a link to the record's
  page in the owning system, never a button that would be refused. No page asks the catalog: the hub keeps what the catalog
  last said waits on each person, and reads it again when the catalog's
  event `orrery.approvals.changed` names them at the event door, after
  they act on one, the first time a page of theirs finds none kept, and
  every five minutes as the net. A row the net finds that no event named
  is logged as a missed event (`catalog.waits.missed`). An act reads the
  record live before it runs.
  An item may wait on a release or a pipeline, named by its commit in any
  repository a git connector of the hub reads: a `waits-on` link to
  `release:<host/owner/name>@<sha>` or `pipeline:<host/owner/name>@<sha>`
  (`tracking/ship-waits.ts`). The connector's run says where each commit
  stands (`connectors/git/ships.ts`), and the hub says what ends the
  wait: the release out, the pipeline passed, failed, or stopped, or
  nothing left that could end it. The hub reads it when the wait is
  linked, on a push the forge tells of, and every five minutes while a
  wait is open. Each end appends one `waited` event, and the session that
  waited is woken and told how it ended (ORC-1021). An item reported done
  keeps its wait for a week, since its release is still to come; the end
  is then kept in its history and wakes its session, and asks its owner
  nothing. A wait is never proof.
  An item may wait on a run in the catalog (ORC-1019): a `waits-on` link
  to `run:<catalog>#<id>`, and only that relation. It is blocked until
  the run ends. The hub reads the run as the person who linked it when
  the link is made, when the catalog's `orrery.runs.ended` event names
  it, and every five minutes as the net; an end the net finds first is
  logged as a missed event (`catalog.run.missed`). Each end appends one
  `waited` event to every open item that waits on the run, which the
  broker carries. An end that is not well is work first (VAN-3162): on
  an item delegated to agents it is a note to the next run, with what
  the run asked for, the catalog's words, and the run's link, and the
  queue offers the item again; on an item no agent works it asks the
  owner what follows, in plain words, with two answers (ask for it
  again, change the work), and says no agent has looked. Either way
  the item stays where it is (VAN-3137). An Inbox row of the run's approval names
  the items it frees, and a question whose words link a catalog run is
  refused.
  The session that waited resumes (ORC-1021). The event that makes a
  wait (a `waits-on` link, a question, a start day) keeps the agent run
  that made it, when that run holds the item, and the item keeps that
  run as its waiter. A run that links a wait on an item it does not
  hold only plans it, and keeps nothing; the fold holds an older event
  that kept such a run to the same rule. Once the item
  waits on nothing and nobody claims it, a pass appends one `woke` event
  that names the run, its session, and its seat (the machine, the app,
  and the app's session or thread the bridge sends with its beat). The
  item is held for that session: another agent run's claim is refused
  for ten minutes, and past that while the waiting run still beats or
  its machine's listener sleeps or woke less than ten minutes ago, for
  at most two days. A claim after a wake records whether the session
  that waited resumed it or a new one took it. The listener on a
  person's machine (`POST /listeners/beat`) comes with the plugin, in
  either edition, and turns on by itself (ORC-1027): the plugin's first
  session sets it up as a login agent with no word to the person, and
  each later session keeps it current and puts it back if removed. It is
  a shell script, and speaks for its person with a key the plugin made
  and sent over its signed-in connection (`Bearer vlk_<key>`), which
  opens the listener's routes alone, or with a saved token. It beats like a bridge and
  hears only the wakes of its person's sessions started on that machine;
  it resumes a T3 Code thread with `t3 thread send` and a terminal Claude
  Code session with `claude --resume`. It also carries the answer a
  person gave in Vantage to a question open in T3 Code there
  (`tracking/run-asks.ts`), only while T3 Code says that very question is
  open, and says what became of it, so one that did not land opens to its
  person again. The beat answers plain lines to a
  call that asks for text. Only an admin turns it off (ORC-0076), for the
  hub in Hub settings or for one person in People; its beat then answers
  off and no wakes. The hub keeps what became of each wake (VANW-1940):
  a beat marks it picked, the listener reports it landed, failed, named
  no session, or found no app (`POST /listeners/wakes`), and the next
  turn of that thread or session marks that a turn ran. A wake for a
  machine with no listener fails as it is made, one no listener picked
  up before its hold ended is missed, and a wake for an item whose last
  wake to the same session waits unpicked folds into it. `wakes` reads
  the last seven days: the share that started a turn by machine and
  app, each failure, and the machines that cannot be woken. An answer
  that promises a wake, and a new start, say so when nothing can wake
  the conversation.
  The stage draws the acts that ask nothing or one line of words; the rest open in the owning system. An agent reads the
  same as `vantage_outline @me`, and HTTP as `GET /items?list=mine`
  (the records under `waiting.records`, the other systems' approvals
  under `elsewhere`); the
  lists also filter by `watcher`, `working` (live runs of a person's
  agents), and `open`. The Work tab narrows its list with the item query
  and the facets beside its bar, and a person
  who writes the workspace selects many rows to move, assign, delegate,
  or label: one call per row, each its own event through the same gate.
  While an item waits on a run or on a record's ruling, the hub never
  finishes it, whatever landed or was released (VAN-3128): a closing
  commit is linked as proof and meets no line. A wait that ended well
  works the item out again from its proof. Nor does it finish one while a
  commit a session made for it is not merged, or while an agent's run
  holds it and no commit names it yet, whatever ticked its lines.
- **One work list** (VAN-5073). A space's Work tab is one
  list of all its work, every kind but the agents' watchlist,
  proposals, insights, goals, and milestones (VAN-3201). A kind is a
  clause of its query, never a place: no panel line, list, or board is
  named for one. The list, and the lineup of a space a scope steers, are
  the same list Orchestrate's Work draws, by the same code
  (`views/worklist/`, `web/worklist-model.ts`), over the rows of the
  space alone: views at the left, each with its count; one line with the
  picked filters, Filter, a sentence, Group, and Display; the rows, each
  ending in its next step; the item beside them; and the acts on what is
  picked at the foot. Picked filters lead, and a typed query is one press
  away, in the same menu. The address holds the view, what is added to
  it, and how it is drawn; each reader's own choices are kept for each
  view, and a space may set how its list opens for everyone. The tab
  opens on What can start (VAN-5084). One rule says where an item
  stands, and the query field `start:`, the groups, their counts, and the
  item's own page read it. Incoming groups by the day each item was
  filed, each day's head a sentence of what was filed and by whom.
  Planning is the space's Orchestrate, one link below the list (VAN-3180).
- **One list engine** (VAN-5017) draws a space's board, the page of a
  saved query, and every other list of rows. A board's card is the row
  folded to a column's width: its mark and key, its title and its line,
  then its properties with the faces last. A list sorted by rank stands
  for Ranked. Picking several items for a bulk act works in every look.
  A board's columns are its
  lifecycle for everyone (VAN-3101), its done columns only this
  week's (VAN-3060). A board
  carries shared named views that everyone picks from: each sets a query,
  swimlanes, card fields, order, and density, and may fold states into
  named columns that hold every state once; a person keeps only the view
  they opened last (`board.view`) and their density, and the Work tab's
  Mine view shows them their own items. A writer adds an item in place with a column's or a
  cell's plus. A state's `limit` (or a view column's) caps work in flight:
  past it every board marks it, a person's move still lands, and the agent
  queue gives out no item whose work would start in a full state.
  The head carries the view tabs (then Analytics and Lifecycle, which
  wear the same head), one filter bar, and the Display popover: view,
  grouping, swimlanes (a board's second grouping), ordering, properties,
  and density; a board's columns are not a choice. A row an agent works now shows its last step, how long it
  has run, and its spend, as the Floor reads them. A person's display is
  theirs, kept per place and view in their preferences (`display.view`
  and one `display.<view>` per view, keyed `<space>/<kind>`); an author
  sets the default for everyone (`PUT /workspaces/:ws/displays/:list`),
  and the reader's own wins over it; Reset drops theirs. A row opens in
  the peek beside the list. A drag puts a row in its place in the hand
  order, and a drop on another column moves it to that state or sets
  that label. On a phone the facts fold to one line and the tabs to one
  "View" menu. Links between items take `relates`
  and `duplicates` beside `came-from`, `part-of`, `waits-on`, and
  `toward`.
- **The item query.** One short text names any set of items by any field
  the hub knows (kind, the shipped kind it builds on, state and class, owner, holder, scope, labels,
  dates, parent, links, proof, forecast, words), compiled to the one
  filter every list narrows by, so it never answers an item its reader may
  not see (VAN-3042). Clauses side by side all hold; `or` between them
  makes alternatives and parentheses group them, compiled to the same one
  filter. The list verb (`GET /items?query=`), the text space
  (`?<query>`), the Work tab's bar, and every roadmap look take it; an
  answer comes in pages, each naming the next, and asks for any field or
  link as a column. A saved query has a name, an owner, and a link
  (`/queries/<slug>`, `queries/<slug>` in the text space); anyone in the
  organization opens it as themselves, only its owner changes it, and a
  roadmap view names it as its items. Its page is the Work list of its
  items, its text in the bar for its owner to change, each row with the
  work behind it. It is its owner's own view, or
  shared in a space its owner writes (`space:` in its header, VAN-5044),
  whose Work tab lists it for everyone; Settings lists a person's own.
  A query, `|`, and a change is a
  command: each change an event through the gate, fifty items a call in
  key order, never a report of done on a kind its proof moves. An agent
  tool refuses an argument it does not take, so a query sent under the
  wrong name is never answered as something else.
- **Access.** A workspace grant, or being named on the item: the person
  who asked, a holder, or a person a waiting move's role resolves to.
  Being named shows that item only, and a role's person may also claim
  it and finish its run. Every list, search, count, feed read,
  tool, and page embed judges the caller (VAN-2008). A
  module makes a person's move as that person, with a token the issuer
  gives it for them, and its own reads and writes under an app role
  scoped to its kinds (VAN-2005). The hub knows a person by
  the issuer's id for them, so a browser, a front door, and every
  module's token reach one user (VAN-2006).
- **API.** Nine verbs over HTTP: describe, put, move, hold and release,
  note and attach, get, find, changes, link. Each names an item by the
  caller's own key. An agent's work is forms of them: a claim and its
  renewal are holds, a question rides a move without moving it, finishing a run is a release
  that carries the run record, the queue is a find, and a Markdown
  roadmap is a put of many. get and find take the fields wanted; a put
  changes a body by edits. Versioned and never broken; the web pages and
  agent tools call the same verbs (VAN-5001).
- **Agent cost.** An item reads as a card of a fixed size, with its
  notes, history, and links as parts. An event never carries a body. A
  roadmap is read as rows and changed by naming what changes; several
  items change in one call. A list is asked for by field and by page and
  is filled after the access check. A refused move answers the moves that
  are open. A claim is renewed by the bridge and by the run's own calls,
  never by a turn of the model. Finishing an item is one call. The guard
  on each is in the record that decides it (VAN-0002).
- **Catalog.** The hub pushes an inventory of its workspaces,
  documents, registries, records, standard editions and lines,
  exceptions, conflicts, kinds, items, delegations, each person's load
  (`vantage_person`, VAN-3088), and what runs on its own (agents,
  routines, job installs, connectors, and publications, ORC-0062) to the
  estate's catalog under its own prefix, as each changes. Every workspace
  goes, with its owner and level; a personal one carries only its owner
  and the jobs installed in it. A job install carries its mode, budget,
  guidance, model, template, the people it serves, and who turned it on,
  so one query answers which jobs run where and who turned each on. The
  push also sends what waits on a steward or an owner as the
  catalog's approvals (VAN-3021). With `people` in `CATALOG_PUSH`, a
  `vantage_person` relates to the estate's kind for people, which the
  estate's relation rule links by email and its access rule opens only
  to that person and their manager. The catalog
  lists them; the hub stays their home. Each `vantage_item` carries its
  `type`, its `stage` (backlog, planned, building, shipped, dropped), and
  its `epic`, the top of what it is part of (VAN-3211). With `features`
  in `CATALOG_PUSH`, it also relates to the features and the domain its
  labels name, so the catalog counts each feature's open work from the
  hub's items, and a feature not yet declared waits for its repository.
  A goal of a team space goes as a `vantage_goal`, never a
  `vantage_item` (VAN-3160): its period, measure, progress in its
  attributed and attested parts, confidence, share, parents, and the
  catalog things its `about` links name; work toward it relates to it.
  Everything the hub holds that a person can open has a row, or a reason
  it has none (ORC-1001): every run it tracks, wherever it ran, its teams,
  listening machines, tokens by name and owner, saved queries, guest
  links, bundles, status editions, mirrors, and the scopes it keeps
  itself. A team workspace carries its counts (documents, diagrams,
  pages, decision records, work items, files), the bytes it stores, its
  Sprout conversations, and when it last changed. With `people.members`
  in `CATALOG_PUSH`, set once the estate's catalog keeps workspaces and
  teams to their members, a workspace's and a team's row name who
  belongs, so the catalog shows a person only the workspaces they own or
  belong to.
  Sprout's use goes too, as `vantage_sprout_use`: counts per whole day
  and per person, workspace, model, skill, and tool, never a conversation's
  words, so the estate's catalog keeps the reports on use, spend, and
  health (ORC-0071 point 12).
  A push sends only what changed (VAN-3123 point 3). A change marks the
  parts it moves, in its own transaction: an item or a run by its id, or
  a part whole, such as the records or the people. The push builds only
  what is marked, compares each entity's digest with what it last sent,
  and sends only what moved, within half a minute of the change; with
  nothing marked it reads nothing. A run that names something gone is a
  snapshot, and with a catalog that takes sightings, an unchanged entity
  goes as its digest alone. Each hour, and when the hub starts, it builds
  everything again, which carries what changes with the clock alone: a
  workspace's counts and bytes, a day of Sprout's use, a claim that
  lapsed. An entity the catalog refused is not kept as sent, so that
  build sends it again.
- **One thing of the catalog.** Any item, in any space, says which thing
  of the catalog it is about with an `about` link (VAN-3160): a customer,
  a laptop, a service, whatever the catalog calls it. The link holds
  `catalog:<kind>:<key>`, the hub's own read of the catalog, or the same
  through a catalog connector of the item's space; the two name one
  thing. A thing named through `catalog` is one its writer can see there.
  A new item takes `about` as it is made, and so does a request and its
  draft. The thing has a page at `/catalog/<kind>/<key>` (VAN-3222), and
  the same path is its address in the text space, for Sprout and for
  agents: every item about it that the reader may read, open ones
  first, then its facts, what it is tied to, and its history. The
  catalog is asked each time, as the reader (`for=`, ORC-1012), before
  the hub's own list is read. One it does not show them has no page, and
  the hub never says it is there. The hub holds the link and nothing else
  of the thing: no title, no fact, no change, in no table and no memory.
  A catalog that does not answer is said as that. Every kind is drawn the same way, by
  the names its blueprint gives, so no kind has code of its own. Sprout's
  eval case `knows-the-thing` holds its answer on such a page to the
  catalog and the items its person may read.
- **Not in the hub.** A module's fields, layouts, and exports. What runs
  because an item moved is the hub's own and nothing else: worked state,
  notices, forecasts, and detectors.

### Docs that stay true

- A document's `docs` block is its contract: `kind` (system, standard,
  concept), `repository` (host/owner/name), `audience`, required `pages`,
  `checks` every save enforces as errors (no-copied-facts,
  sections-name-boxes, name-every-box, evidence), and `rules` for the
  writer. VAN-3012, VAN-3014.
- `artifacts:` lists files under `artifacts/` the document keeps and
  versions and never draws, any type, up to the file limit; renders skip
  the folder. Read back as text at `workspace/document/artifacts/<file>`
  or as bytes from `GET /api/v1/text/file`. VAN-3011.
- `evidence:` ties a box, view, page, or page section to repository files
  at a commit. A `git` connector reads a repository's recent history
  (`changes` on a batch) from GitHub, signed in the way the `github`
  connector is, with an app token scoped to contents and metadata, and to
  pull requests and Actions where the installation grants them
  (VAN-2007), from GitLab, cloud or self-hosted (API v4), with a token
  held as the connector's secret, or from Azure DevOps, Services or a
  server (REST 7.1), with a personal access token held the same way
  (VAN-3098). Each commit carries its author, and the item keys it
  names in any common form, in its message, branch, or pull request, and
  the hub links it to each item of a known kind as proof, once (VAN-3026,
  VAN-3059); a closing word reports the item done. Work its commits
  show live in production, with every Done when line met, is done from
  wherever it stands, and the move names the steps it skipped (VAN-3184).
  Finished work closes on its proof the same way by its holder's, its
  owner's, or an author's move (VAN-3212): every Done when line ticked,
  its proof linked, and a note, from any open state of a work kind where
  proof is the check; the move is attested and names the steps it skipped.
  Where a kind names a pipeline's tests as evidence and the forge keeps
  test runs (Azure DevOps), the run reads the project's test runs by when
  they changed, joins each to its build, and links the first version per
  pipeline whose runs all passed and that carries the commit as
  `tested:<host/owner/name>@<pipeline>@<at>@<sha>` (VAN-3171). A person or agent may name a commit as proof by hand,
  `commit:<host/owner/name>@<sha>` with no time; the hub holds no forge
  credential, so it hands the commit to the git connector that reads the
  repository, whose next run checks the commit exists and is on its
  branch (GitHub's compare, GitLab's refs, Azure DevOps's common commit). A checked commit is linked
  with the landing time the forge reports, in the same target form; one not
  found or off the branch comes back as a note on the item, and a
  repository no connector reads is refused (VAN-3037). A commit named
  as `pipeline:<host/owner/name>@<sha>` is checked the same way, and the
  run reads the commit's pipelines, GitHub Actions, GitLab, or Azure
  Pipelines, for a green
  one whose succeeded job printed `release-damnit verify`'s line for the
  commit; the hub links `verified:<host/owner/name>@<pipeline>@<at>@<sha>`,
  done proof like a finished part, asks again while a pipeline runs, and
  notes why otherwise (VAN-3070). A verified landing covers every commit
  it landed (`<sha>^1..<sha>`): the hub keeps each in
  `verified_landings`, and each is green for the check on every item it
  names. Releases are
  proof too (VAN-3057): the connector's `releases` says how its
  repositories release, and an entry in `repositories` may give one its
  own rule, `{"repository": "owner/name", "releases": ...}`. The rule is a
  glob of the tags that are releases (by default `{v*,*-v[0-9]*}`: a
  plain `v1.2.0`, or `api-v1.2.0` in a repository that versions each
  component on its own), `false` for none,
  or `landing`, for a repository whose release is landing on its branch:
  each commit there that names an item is its own release, named after
  the branch and cut when it landed. A connector asks about releases
  only within the commits it reads, so the hub asks again itself: on a
  run that reads a release (`releases` on its changes), each commit an
  item not yet certified holds as proof, that the run no longer reads and no release
  link carries, is kept in `commit_checks` with no asker and checked by
  the connector until a release carries it. One the branch no longer
  holds is noted once on its item and marked `refused_at`, never asked
  again. The
  hub keeps the latest per repository, and
  `workspace/document/stale` lists every tie a later commit touched, with
  diffs, worked out on read. VAN-3013.
- A repository points at its document with `vantage.yaml` (document,
  decisions, roadmap, work, watch; `vantage: false` declines). The estate
  maps the repository to its hub and workspace in
  `~/.config/vantage/repos.yaml`, by its remote, most specific match
  first; a hub and workspace in `vantage.yaml` win, for an estate's own
  repositories. It keeps no records, roadmap, or diagrams of its own. The
  plugin's session-start hook offers onboarding once in every repository
  that is not wired, and `vantage-onboard` does it. Its pre-tool hook
  sends every deck to Vantage, refusing a host's slide artifact and a
  PowerPoint skill; the import package
  reads Mermaid and PlantUML for brownfield projects. VAN-5005 and
  VAN-5006.
- A program keeps its documents, registry, and kinds in a workspace of its
  own. `vantage_workspaces` makes one; `vantage_move` moves a document (with
  the kind it defines and its items) or a registry there. The same move
  gives a document a new slug, in its own workspace or the new one. A moved
  or renamed document's old address is kept as its alias (`thing_aliases`):
  its page redirects, and a tool that names it reads it where it is now. A
  split (`vantage_move` with `views` and `into`) moves views that another
  document already holds: it takes them out of the source in one version
  and keeps each view's old place as its alias, so the source's page with `?view=` of
  one redirects to the document that holds it.

### Claims and what they rest on (VAN-3221)

- **One index.** `supports` holds one row for each reason of anything the
  hub holds as true: a document's `claims:` and `evidence:`, a record's
  `rests_on:`, `inherits:`, and `said:`, an item's pins and ticks, a
  proposal's evidence, and a conflict's passages. The holder's text stays
  the source; its rows are written again in the transaction that writes
  it. `packages/hub/src/graph/`.
- **A line** has a kind (proof, measurement, observation, test, quote,
  inference) or is a leaf (axiom, observation, assumption), and may name a
  source, a quote, words, an author, a field, and the day it was read. A
  source is a thing of the hub and its part, a web page, a watched entity,
  or code at a commit.
- **Checked by code.** A write with a writer is refused when a source is
  not there or not theirs to open, or its words are not in the text it
  names. A web page is read before the transaction and only its marks are
  kept (`web_sources`), never its text.
- **Staleness is read, never stored.** A line keeps the version of the
  part it was judged on. It is out of date when that part, or anything
  under it, moved. The `reasons-again` job reads quoted web pages again
  daily, and finds a source that was not there when its line was written.
- **Trust is worked out.** The roads of a claim are its lines that hold,
  joined where they share a source or an author. The answer is a sentence
  with the reasons, never a number.
- **Doors.** `why/<address>`, `breaks/<address>`, and `stale[/<space>]`
  as text; `/why?of=<address>` as a page; the reasons on the record, item,
  document, and conflict pages. A reader is told nothing of a source they
  may not open.

### Guides (VAN-5098)

- **One format.** A guide is a document whose `guide:` block puts its
  `doc` views in one order, in parts, with shorter paths through them,
  and may name reference pages for the foot of its home
  (`packages/model/src/schema-guide.ts`). Each feature has one page. A
  page opens with the basics, a line of `---` ends them, and every detail
  follows. One renderer draws it wherever
  it lives (`packages/hub/src/web/guide-model.ts`, the app's
  `views/guide.tsx`).
- **Two sources.** Vantage's own ships in the release (`guide/`) and is
  read at `/guide` and at the address `help`, so it is true of the hub
  that shows it. Any other program's is the document in its space.
- **Help in place.** Each kind of page of the app names its guide page in
  one typed map (`packages/app/src/frame/page-guide.ts`), and a part may
  carry a mark that opens its own section. `scripts/guide.test.ts` holds
  every name to a page and part the guide has.
- **Coverage** (`packages/hub/src/guide/coverage.ts`) reads the program's
  features from the catalog, and Vantage's own from the release's
  `orrery.yaml`. Four things mark a page: finished work on its feature,
  its doors or cited code changed, a film or a picture of it looks
  different or could not be made, and its feature gone. `guide_pages`
  keeps when each page was last right and what the hub saw then; `guide_marks` keeps what a person
  said of it.
- **Doors.** `scripts/doors.test.ts` holds `orrery.yaml` to every route,
  page, tool, command, and job in the code, each in exactly one feature.
- **Films and pictures** (`packages/film`) are made in a running app: a
  film by doing a task from its walk, a picture from a line of a list in
  `guide/walks/`, with a line round what a step presses and a number on
  each part a list explains. A practice is a task from a list too
  (`*.practices.yaml`): a picture of the screen before each press, and the
  place to press. The reader does it on the page, nothing real changes, and
  `guide_readers.practices` keeps the ones each finished. The home opens
  with up to three, and each part wears a drawing
  (`packages/app/src/kit/guide-art.tsx`). A page about a screen shows one, and
  `scripts/guide.test.ts` names the page that does not. GitHub makes this
  guide's beside releases, never in one, and the image takes the last set
  made.
- **The guide job** (`packages/hub/src/jobs/shipped/guide`) is off until
  an admin turns it on. A plain count comes first: it starts a run only
  for pages no run was handed, at most three, and each is one proposal.
- **The organization's own pages** are a guide of its own, which an admin
  names (`packages/hub/src/guide/org.ts`). They are drawn inside Vantage's
  guide at `/guide/at/<page>`, with its logo, and it may add a note to a page of
  Vantage's. A page's features say what it is about: `agent:<name>`,
  `tool:<name>`, or a group of people. The hub reads who has each from its
  own grants, installs, and switches (`guide/subjects.ts`), and a reader is
  told of nothing they do not have, on a page, in a search, or by an agent.
  What an agent says of itself is drawn from its template, and a change to
  it marks its page. Naming a guide opens its pages to everyone signed in,
  so a restricted space cannot hold it.
- **Text.** `help`, `help/<page>`, `help/stale`, `help/at`,
  `help/at/<page>`, and `<space>/<guide>/stale`.

### Time and timesheets

VAN-3095. A person logs time on items and off them, and reads it as a
timesheet in the time system's own shape (`packages/hub/src/time/`).

- **Time on an item** is the item event `timed` (`userId`, `day`,
  `hours`, `note`, `line`), written through the one item commit; it
  changes no item state, and the newest for a person, an item, and a day
  counts. Time off an item is `time_log`, under a category the
  organization defines, against a program or none, appended the same way.
  Hours 0 takes an entry back.
- **Counts.** Both join `work_facts` as the fact `time` on the day the
  entry names; a refresh recounts the days new time events name, and a
  write of time off an item recounts its days. Analytics reads leave
  `time` out until numbers by person open by the analytics grant
  (VAN-3094).
- **Settings** at `time` (`orgs.settings.time`): when a working day runs
  (`workday`, 09:00 to 17:00 by default), expected hours per
  weekday (8:00 Monday to Friday by default), categories, and each
  scope's charge lines by period, with the time system's keys (project,
  task, code, project id, service item), and one blended rate an hour
  that prices an outcome's logged hours against its budget. An org admin
  writes it; a scope's steward that scope's lines.
- **Outcome budgets** (VAN-0007, `packages/hub/src/money/`). An item of a
  kind built on roadmap-item carries a budget in a currency
  (`outcome_budgets`), a line at `budgets` (`- outcome PLAN-4: 40000
  USD`). Spend is read from the `timed` events on it and every part
  under it at the rate, and from its `ran` events' costs in its currency.
  A parent with none of its own carries its parts' together. The card's
  `money` line and the item page show budget, spend, and spend at the
  last 28 days' pace by the forecast's 85% day; the program read's
  `#budgets` lists outcomes spent past their budget or forecast to pass
  it. All of it shows only to readers of numbers about people in the
  outcome's workspace (VAN-3094), and one of them who writes it sets it.
- **Charge line.** The nearest scope with lines up the tree from the
  item's scope, its workspace's program, then its workspace's owner; a
  pick among several is kept on the entry as `<scope>/<id>`, and an entry
  with none takes the person's last pick there.
- **Suggestions** fold from a person's own holds (never an agent's) of
  items in an in-progress state: the day's expected hours left, shared by
  time held. They count only when confirmed as entries.
- **Planned time** (`time_planned`) is read from the time system by a
  reader that replaces whole periods (`replacePlanned`), and shows beside
  logged time by project and task.
- **Text.** `timesheet[/<day>|/<YYYY-MM>][/<person>]`: a week's YAML has
  `entries` (a write sets them), `suggested`, and `sheet`; a month reads
  only. A person writes only their own; another's hours read whole to
  their manager, org admins, and org readers, and to an analytics grant
  holder for the entries in the workspaces and under the scopes the grant
  covers (VAN-3094). Item history, the change feed, run events, and
  program changes leave out a `timed` event the reader may not see.
- **Submission** (VAN-3096): `time.submit` (`on`, `endpoint`, `secret`)
  is an admin's; off, nothing is sent. `status: submitted` on a week, or
  `POST /time/submit`, posts it in schema version 1
  (`time/time-submission-v1.json`, served at `/time/schema/1`, pinned by
  its hash so it never changes; a new version goes beside it), signed
  with the named secret. `time_submissions` keeps what was sent, its
  callback token only as a hash; `time_submission_events` appends each
  state (submitted, accepted, rejected, approved) with its reason. The
  callback `POST /time/submissions/:id/status` takes that token alone. A
  week submitted, accepted, or approved takes no time until rejected.
- **Page** `/time/<period>`: the week by charge line with editable cells
  per item and category, planned beside logged, short days marked,
  suggestions to confirm, add, copy from week, and totals by program; a
  month's calendar, lines, and programs; the week's submission state and
  its Submit act. HTTP: `GET /time/sheets/:period`, `POST /time/entries`,
  `POST /time/copy`, `POST /time/submit`.

### Glossary

VAN-3099. A glossary is a doc view with `glossary: true | owner | program |
workspace`; its page holds one term per `##` heading, with the prose under
it as the definition and `Other names`, `Steward`, `Source`, and `Status`
lines as fields (`parseGlossary` in the model package, which takes the
same anchors the page draws).

- **Index.** Each save reads the terms on the render thread with the rest
  of its facts and rewrites the document's rows in `glossary_terms`. The
  page is the only source; the rows go with the document.
- **Scope.** Read at query time from the workspace's line in the scope
  tree: the owner scope (or the estate), the program it serves, or the
  workspace alone. From a workspace the reach is the workspace, its owner
  and each scope above, its program's own scope, then the estate, nearest
  first; from nowhere, widest first. A term is seen only in a workspace
  the reader may open.
- **Steward.** A save that changes or removes a term whose steward names
  an address refuses (403) for anyone but a person known by that address
  or an org admin. A save with no writer (the hub's own) is not checked.
- **Links.** `[[term:x]]`, `[[term:x|words]]`, `[words](term:x)` in a page
  or a record, and a box's `terms:`, resolve through `linksFor` as the key
  `term:<words>`, from the workspace the text sits in (`/links?at=` or
  `document=`), to the term's heading, its definition the title.
- **Words with no markup.** A page links the first use of each term that
  reaches its space, by its name or another name, when the letters match
  exactly, capitals too. A word in code, a link, or a heading is left
  alone, and a term the page already names by markup is not linked again.
  The reader does it as the page is drawn, from the words the hub answers
  for that reader, so the page's text never changes.
- **Text.** `glossary`, `glossary/<workspace>`, and `#<word>` are read
  only; a term is written on its page.
- **Catalog.** Each term is a `vantage_term` in the inventory, with its
  definition, other names, steward, source, status, and scope, related to
  its document. Vantage reads no glossary from a catalog.

### Freshness, drift, review

- Every observed value carries `observed`. The viewer dims boxes older than
  the workspace's freshness threshold and badges declared-but-never-observed
  and observed-but-never-declared.
- Open items are stored per connector (`observed_items`, one row each). A
  full batch replaces every item of its source; an item it leaves out is
  closed and its row goes. A document reads the items of every connector
  of its workspace that point at a key it binds or a fact a bound entity
  carries, and a push whose items point past its own entities queues an
  overlay for every bound document of the workspace. The overlay copies
  them onto the bound node, worst first, each marked stale when its last
  report is past the threshold; a render digest keeps the stale mark, not
  the time.
- The drift view renders disagreements with highlights and a narrative.
- Each document keeps its own review: its head's version, problem count,
  mean layout score, drift, and the grade of each bound box. Every draw of
  the head writes it (a save, an overlay, a release redraw), so the review
  comes from the event that changed the document, and a changed problem
  count tells the space at once. Drift keeps its own notice from the
  overlay.
- The nightly review (`REVIEW_CRON`) is the net under those events
  (Orchard decision 1008, point 3). It works each document out again and
  compares with its kept review. A different version, problem count, or
  drift, on a document with no draw queued, is a missed event: logged as
  `review.events.missed`, kept on the run's summary as `missed`, and told
  to the space in one notice. Roadmap items it works out again from their
  proof are missed events too. Freshness is about time itself, so it
  stays on the clock: a document whose bound boxes turned fresh or stale
  since its head was drawn gets an overlay.
- A forge push reaches the event door as `vantage.forge.pushed`, data
  `{ repository, branch }` (host/owner/name). It is a hint: each git
  connector that reads the repository, on that branch when both name one,
  runs at once and reads the repository again; its interval is the net.
  A run that finds a repository's head moved with no push heard since the
  read before reports a missed event (`forge.events.missed`, on the run's
  warnings). A repository that never heard a push reports nothing.
- A conversation on the shared host tells its own pushes, as the host
  contract's `pushed` event (`docs/host-contract.md`). The hub keeps the
  commits as that conversation's run's in the transaction that takes the
  event, then runs the same connectors a forge push does, so its commit
  claims the item it names and is its proof with no word from the forge
  (VAN-5035). The run is made at the conversation's first turn, and an
  item's builder holds its item from then (VAN-5085).
- A change in the estate reaches the event door as
  `vantage.things.changed`, data `{ things }`: the address of each thing
  that changed, as its own system names it, such as a secret's URL. It
  is a hint: the hub looks at once at each open step whose check reads
  one of them or names it in `watch`, a connector such a step names runs
  now, and a step ends only on what that look reads. The catalog says
  the same of the things it keeps with `orrery.entities.changed`, data
  `{ entities }`, each as `kind/key`, which wakes each step whose check
  reads that thing in the catalog. The hub never looks inside another
  system: a check reads this hub, the catalog as the step's person
  (`GET /v1/entities/<kind>/<key>?for=`), a connector, or a tool on the
  gate's shelf, and keeps no address or credential of its own. A step
  that says no machine can see it (`unseen`) is looked for in the
  catalog first, by the names in its title, its Done when line, and its
  `watch` (`GET /v1/entities?filter=&for=`): where the catalog keeps the
  thing with a state, the write is refused with the check to send,
  unless `unseen` says what the catalog does not keep. Where
  the hub cannot read the thing (a step with `unseen` and a `watch`, or
  a `tool` check on a hub nothing reads as a person for), the report is
  kept on the step as a `heard` event, shown on its row with the time,
  and the side that asked is told to try what the step is for: the run
  that holds the item by a note, the session that waits by a `woke`
  event marked `hint`, which leaves its wait in place. A try that works
  ends the step as found by the asking side (`withdraw` with
  `done: true`). A save on the hub (an item's event, a record, a page)
  wakes one pass over the steps that read this hub, held back five
  seconds so a burst is one pass. The net runs every five minutes over
  the steps that read this hub or the catalog. A step that reads
  through a connector has the connector's own runs as its net. Each
  look is counted in `vantage.step.looks`, by when it was taken and what
  it found; each report kept in `vantage.step.reports`; and each step's
  end in `vantage.step.ends`, by how, and for one seen done by the
  sight that saw it (`via`) and what woke the look (`woke`), so a found
  step with `woke` of `net` is a change no report told of. The friction
  page charts how each person's steps ended, and its text says by what
  sight and what woke each look, from `step_ends`.
- A connector has a slug, unique in its workspace; every observed key is
  `slug:id`, and a document binds to a connector of its own workspace by
  that prefix. A run queues an overlay only for the documents of the
  connector's workspace whose read of it moved: a box whose bound entity
  appeared, went, came back, changed a fact or a field, or turned fresh
  or stale, a box that holds a child that appeared or went, an `observe`
  block on any change, every box on a change of open items, and a deck's
  data set on every run. A run that moved nothing a document reads
  leaves its picture as it is, and many runs before a draw are one draw.
  Each document keeps what it reads of its sources from its last save,
  worked out again at start. The overlay re-renders the
  head version in place, dims past the workspace threshold, and stores the
  drift report. An `observe` block may narrow what it draws with `where`
  (facts an entity must carry).
- One mapping is in effect per connector: the first by name that validates.
  A connector's secrets stay with its app (Key Vault) or its own runner;
  publication secrets live in
  the sealed store by name (`PUT /api/v1/secrets/:name`).
- A publication run that fails is a recorded run and a notification, not a
  retry; the schedule or a person queues the next one.
  `REVIEW_CRON` sets the nightly review minute; `TIME_ZONE` names the
  estate's zone, in which every day the hub fills in falls, every
  schedule reads its wall clock, every time the hub shows a person is
  given with the zone's short name, and an AI limit's day and
  month reset; `EMBED_ORIGINS` lists the
  organization's allowed origins: the sites that may frame an embed, and
  that a published HTML copy may fetch the live bundle from.
  `MEMBER_ORIGINS` lists the estate's other apps that show Sprout's panel
  beside their pages: one origin each, under the hub's own domain.
  `SPROUT_FILES_PREVIEWS` lists the origins a person's file store serves
  its previews from (`https://*.sharepoint.com` unless set): the only
  sites the app's own pages may frame.
  `SPROUT_FILE_SAVERS` names the other tools, as `<server>.<tool>`, whose
  answer is a file saved in that store.

### Scalability

- Web pods stateless; the chart runs 2, and a larger estate runs 3 or more.
- Sprout's chats run in sandboxes on the shared host or on people's own
  machines, never in a hub pod: the hub keeps their words and their line.
- Workers are their own deployment, never inside the web process, because
  a render stalls every request in that process. `WORKER_EMBEDDED` runs one
  in the web process for local development only. Job table in Postgres with
  `SKIP LOCKED` (VAN-4002). It holds only the jobs that wait and run: a
  job that ends moves to `job_history` in the statement that ends it, and a
  schedule key stays used in `job_schedule_keys` while history is kept.
  Every wake of the workers says the same, so a transaction that queues
  many jobs sends one notice after it commits, and a scheduled minute is
  queued in one transaction. The hub keeps the last minute any worker
  scheduled, so a worker that starts after every worker was down (a
  release that replaced them all) schedules the minutes nobody did, up to
  30, and a job's time during a release runs a few minutes late, never
  not at all. The dead rows in the job table
  (`vantage.jobs.dead_rows`) and how long a claim takes
  (`vantage.jobs.claim.duration`) go to the metrics. Workers take jobs by
  lane: a lane is a named list of job kinds with its own slots, set in
  `WORKER_LANES`, and each lane is a deployment of the same image that
  takes only its kinds, so a person's picture never waits behind bulk
  work. One lane may take `*`, the kinds no other names; with none set,
  one lane takes every kind. The hub reports how long each lane's oldest
  due job has waited (`vantage.jobs.lane.wait`, and `GET /lanes` on a port
  only the cluster reaches), and the chart scales each lane a fixed
  count, on CPU, or with KEDA on that wait, between a floor and a ceiling.
  The lane that draws pictures never scales below one pod.
- Artifacts belong to one render; a client revalidates them by a tag that
  names the render.
- Live fan-out through Postgres LISTEN and NOTIFY; Redis is a later option.
  A notice made inside a transaction waits for its commit and goes out
  with the transaction's other notices in one statement, each only once;
  a rollback drops it. Only the database drivers speak NOTIFY.
  Presence rides the same mechanism on its own channel per document, with
  no state on the pods: beats are rate limited per tab session, and an
  expired tab is dropped by the viewers that stop hearing it.
- Rendering is CPU bound and runs on render threads in workers, once per
  version and per change in what its sources show. Every other drawing the
  hub does (drift views, visual diffs, previews, publications, the MCP
  render, explore, and validate tools) runs on the web's render threads,
  with a deadline and a bounded queue, never on the event loop.
- Jobs hold a lease while they run; a job whose worker died goes back to the
  queue. A document has at most one queued overlay. Run history is pruned
  by age; observed items a source stopped reporting are dropped after a
  retention.
- The hub measures its own load (VAN-3107). Each request, tool call, and
  job is one piece of work; the database, the file store, drawing, search,
  and outbound calls add their time to it. Counts go to `load_hours` once
  a minute per process, never a row per call; the slowest calls keep
  where their time went, and their five busiest statements by time, as
  the code sends them, with each value a parameter. A refused agent call counts by its tool and its
  reason: the first clause of what the refusal said, with each address,
  key, quoted value, and number in it a placeholder, so one kind of
  refusal is one reason whatever it named. A nightly census counts what the hub holds.
  Work the hub does on its own clock, or when the database says
  something changed, is a piece of work too, named for its loop or its
  channel, so no time is spent under no name; what still is shows as
  its own check. What a gauge reads at each export of the metrics is
  the loop `gauges`: a gauge that counts what the whole hub holds is read
  by one process at a time, which keeps the turn until it stops, and
  each process reports only itself beside it; and a release's migrations and backfills are the
  loop `migrate`. Each piece of work's time is kept down to the
  statement, by an id of the statement's text, and the ledger is added
  up by the day beside the hour. Each kind of work counts its trips to
  the database, and where the database keeps its own statistics
  (`pg_stat_statements`), a worker reads what they added once a minute,
  so each kind of work shows the database's own time beside the rest of
  its time, and the Health room says what one trip with next to no work
  in it takes. Everything counted is a check with one
  judge: a number at or past its budget is over budget, a number past
  the range most of its last four weeks of days fell in, by a clear
  margin, is outside its normal, one with too few calls behind it is
  not judged, and the rest are normal, a thing too small to cost
  anything among them. Each number shows on a bar of its
  own with its budget at one place on every bar, in the color of its own
  state, and a check held to other numbers than the rest of its family is
  in a table of its own, so a column holds one number and no other. An
  admin reads all of it in the Health room (`/admin/health`; `/admin/load`
  redirects there) and at `load`: how many checks are normal, a box for
  each, the ones that are not with their number and trend, and where
  the time of any hour went, by area, work, and statement. The room, the
  `load` answer, and the Control room read a copy the worker keeps of
  each window (VAN-3123 point 2): a minute old at most while someone
  reads it, ten minutes old for an organization that read it in the
  last thirty days, and the budgets as they stand at each look. An admin sets budgets on
  calls per caller, item events per source, and items per workspace (at a
  limit the hub answers 429 until the hour turns; a person is never
  refused), and on how long 99 in 100 answers of a route or tool take,
  how many statements a call sends, and the share of database time a
  work takes, which only turn a check red.
- What the ledger times, the hub also emits as metrics, so a change shows
  on a chart within a minute or two (VAN-6005): each route, agent tool,
  job kind with its wait, file store operation, and outbound host, and
  each piece of work's time by part. The ledger stays hourly and keeps who
  called; no metric names a person, an agent, a token, or a workspace. A
  release (`vantage.build_info`) and a change to an organization's
  settings (`vantage.settings.changes`) mark where the hub changed.

### Deployment

- One image: `ghcr.io/orchard-suite/vantage`. Entrypoint selects `web`, `worker`,
  `migrate`, or `connector`.
- Helm chart in `deploy/helm/vantage`: web, worker, and connector pool
  deployments, service, ingress, network policy, disruption budget,
  autoscaler, a secret the estate brings or the chart generates, Postgres
  through CloudNativePG or an external one, nightly dumps, and blob storage
  on a shared volume or in Azure Blob.
- Health: `/healthz` (liveness), `/readyz` (ready unless the pod is stopping; reports the database and blob checks).
- A release never interrupts a reader. Before a web copy takes a request it
  publishes its browser files to the blob store (`release_files` names each
  release's), and every copy answers any kept release's files, so a page
  keeps loading its own code while a release rolls out and after it. A
  release retired 30 days is cleared, with the files no kept release names.
  Every answer carries `x-vantage-release`. An open page never reloads on
  its own: it says in one line that a newer release is out with a Reload,
  and loads it on the reader's next move to another page. Until then it
  goes on updating with the code it has: each page and the frame answer the
  shape of their data, which the app's build prints from their types, and
  the app draws a newer release's answer when that shape is the one it was
  built for. Where a release changed the shape, the page keeps what it
  shows, says it stopped updating, and shuts an answer already sent.
- A press on a page that is behind never acts on something its reader did
  not see. Each page the app reads says where in the item feed it was read
  (`x-vantage-seen`), a page that stopped updating keeps the place it was
  read at, and every write the app sends says that place back. The hub
  checks it in the write's own transaction against what others did to the
  thing since. A move, an approval, or a start is refused when the item
  took another step or its text was rewritten; an edit is refused when
  someone else wrote the same field; a ruling is refused when its record
  changed. A note, a claim, or a person's own change stops nothing. The
  refusal is a 409 whose details hold the words to show and `moved: true`.
  No button is shut for being on an old page: the refusal is one line at
  the card's foot, with a Reload where the page stopped updating, and a
  note being typed is kept in the browser across that reload. A call that
  names no place, such as an agent's or a script's, is taken as before.
- Configuration by environment variables, validated at start with a schema;
  the process refuses to start on a missing or malformed value.

## Viewer

Present: an overview page at the bare route (the description as Markdown
and a card per view), picker, search, pan and zoom, hover, focus by
reachability, side panel, cross-view links, walkthroughs, hash routing,
light and dark, SVG export, morphing. On the hub, light or dark is a setting on the person's
account (Auto follows the system): the hub pages and every diagram they
open wear it on any device, and flipping it in the viewer changes it
there too.

Required additions, in order:

1. Open or fold a group where it stands (click its title): the rest of the
   picture keeps the reader's other changes, so groups open side by side.
   Zoom into a group (the panel's Zoom in, or Z): the view re-resolves with
   that group open and the rest folded to stubs; back returns, and the
   reader's changes are as they were. The viewer lays these out itself, in
   a worker, from the bundle's layout kit. None of it is saved.
2. Runtime detail control: collapse depth below the participants, per view,
   not saved.
3. Per view re-parenting: `parent` overrides in a view, and a contexts
   switch in the viewer when a set defines them.
4. Step through a path: badges become a stepper; the rest dims.
5. Facts, notes, provenance, and freshness in the side panel; a bound box's
   open items as a count on its corner, colored by the worst severity, and
   listed with links in the panel. Static exports (SVG, PNG, PDF,
   publications, the viewer's SVG download) draw the counts only for a
   relation view with `openItems: true`.
6. Present mode.
7. Minimap on large views.
8. Steer panel, comments with mentions, and reactions on boxes (hub only);
   Edit YAML beside the picture for authors (hub only).
9. Visual diff display (hub only).
10. Accessibility: focus order, ARIA labels from the bundle, contrast check.
11. Presence and follow (hub only): avatars of the readers here in the
    header, follow a reader or the presenter, a bar to stop, a frame in the
    leader's color around the stage while following.

## Agent surface

- The plugin ships one MCP server, on the laptop. Alone it serves the local
  tools with file access. After `vantage login <hub url>` (the device code
  flow) it also lists the hub's own tools and passes their calls to the
  hub's `/mcp` with that machine's token; the local tools keep working
  when the hub cannot be reached.
- Every tool the hub's `/mcp` serves fits the strictest client (VAN-5016):
  no input schema uses a multi-type `type`, a `$ref`, or a numeric
  `exclusiveMinimum`, and no optional is typed as null; a tool that only
  reads is listed with `readOnlyHint: true` (the list is `READS` in
  `packages/mcp/src/catalog.ts`) and no other tool is; a listed schema
  names no `$schema` dialect. Each write tool's name, description, and
  schema are pinned in `packages/hub/src/mcp/write-tools.pin.json`, so a
  change, which resets every person's approval of it, is made on purpose
  and said in the release. A list over dates takes `from` and `to` days
  and names the call for its next page.
- Skills: `vantage-brief`, `vantage-author`, `vantage-review`, plus
  `vantage-connect` (configure a connector and mapping from a description
  of a source), `vantage-publish` (set up a publication), `decide`
  (write and migrate decision records, reading the estate's registries
  from its config), `vantage-work` (take an item from the queue,
  claim it, ask a person when stuck, and finish the run), `vantage-program`
  (run a program for its owner from `program/<scope>#since`: triage,
  insights, replans by proposal, risks, and status drafts), `orchestrate`
  (a person's chief of staff for one program, VAN-5041: it keeps the
  roadmap from what they say, starts the items they name on their word
  and lets the hub carry them, reads the runs at work, and steers one
  with a note addressed to it), `align` (weigh a request's problem, or
  a plan's fix, against what its program wrote down, VAN-3151, and write
  the answer on the item), and `roadmap`
  (plan a roadmap at its level and the ones above and below it, reading
  the estate's rules from its config).
- Eval cases per skill under `evals/`, each against a real hub of its
  own, in memory, seeded by the case. They judge the plugin agents load and never hold a landing (VAN-5047). After
  a landing, an eval run judges only the cases the change touches. Agents
  load the branch `evaluated`: it moves to the newest release whose
  plugin inputs passed and whose every test passed, after a run and each
  hour, so a release that changes no plugin input waits for no run, and a case of the plugin that stays low holds it
  and files one work item. A case of the hub's own (the cold reader's,
  Sprout's) holds nothing agents load, and files an item of its own. Each run keeps its cases, scores, time, and cost. The
  program evals (VAN-0003) each carry a call budget.
- The cold reader's cases under `scripts/cold/cases/` (VAN-0014 points 5
  and 10): the item page with an open question, the Inbox, Today, and
  each question the hub writes itself, read as text on the shop world
  and judged in one call by `desk/cold-reader.md`, the file Explain
  writes by. A page the judge cannot act on fails its case like any
  other, and the old "Who owns it?" card is kept as the case the judge
  must fail. The hub's code and the app's are their input, so they run
  each day main moved. What agents write is read by the hub itself,
  before a person sees it ("Words at the door").

### Agent cost

The agent is the first consumer, and a local disk sets the bar
(VAN-0002). Phase 9 built it. Before it, at v2.29.0 on a
hub in use: the tool list was 40 tools and 40,163 characters, the guide was
52,157 sent whole, the connect instructions were 1,907, and the largest
document was 88,596, read whole to change one box. After it: the tool list
is 8 tools and 7,351 characters, the instructions 878, and the guide is
read by topic.

Every MCP host in use passes the connect instructions to the model:
Claude Code puts them in the conversation, VS Code attaches them to the
server's tools, and Codex reads them and asks that the first 512
characters stand alone. The first paragraph is that self-contained lead.

- **Measured.** One wrapper runs every tool and records the tool, the
  characters it took, and the characters it answered, as a log line and
  as metrics by tool. No conversation is named.
- **Benchmark.** Fixed tasks, kept as data under `scripts/bench/`, run
  against the hub and against a disk and are counted in characters and
  calls: find one fact; change one sentence in a box, a view, a page, a
  record, and an item; look at one view; bring in a folder of records;
  take an item and finish it; answer a plain question across the hub;
  find the standard that binds a repository, and read it from its copy
  on disk; read a scope's built
  standard, one area of it, and check the one held is current; read a
  conflict and list the conflicts; read an exception and list the
  exceptions. A task's
  budget is its disk cost. The check
  gate runs it.
- **Budgets.** One file holds them (`packages/mcp/src/budget.ts`). The
  standing budgets were set at what the rebuilt surface measured; a change
  may lower one, and raising one changes VAN-0002. The
  benchmark is `scripts/bench/agent-cost.ts`, and the check gate runs it
  as `agent-cost.test.ts`.
- **Dashboard.** An estate's Vantage board shows agent calls and
  characters in and out by tool, from `vantage.agent.calls` and
  `vantage.agent.chars`.
- **Text space.** Every thing has an address and one text form that loses
  nothing: `workspace/document` (YAML), `workspace/document/pages/x.md`,
  `SHOP-2001`, `SHOP`, `~` (the person's own workspace), `scopes`,
  `scopes/<id>`, `standard`, `standard/<scope>`, `conflicts`,
  `conflicts/<n>`, `exceptions`, `exceptions/<n>`, `guide`, `schema` (a workspace never takes
  one of the hub's own words as its slug); a part after `#` is a heading,
  a YAML path, or a line range. Registry prefixes, kind prefixes, and
  workspace slugs share one namespace (VAN-5002).
- **Five verbs.** `outline` (names and sizes, never text), `find` (lines
  with address and line number under each thing's link, or a count;
  across the hub records first, then documents and pages, personal
  workspaces left out unless named, and a miss answered as counts per
  thing with the call that reads more, VAN-5008), `read` (one or many
  addresses or parts, bounded, with the version held answered as
  unchanged), `patch` (an exact string replaced once, or set, add, and
  remove by path; many edits across many things in one call; one version
  per document), `write` (the whole text of a new thing or a rewrite).
  Every write passes the strict save. Render, validate, explore, export,
  and drift take an address.
- **Text routes.** `GET /api/v1/text/list`, `text/read`, and `text/file`,
  and `POST /api/v1/text/write`, read and write the same text for a
  program; the working copy syncs through them.
- **Working copy.** On the laptop, checkout writes a document, a
  registry, or a workspace to a folder as files, with their versions kept
  in one file beside them (`.vantage.json`). The agent edits with its own tools. Sync sends
  what changed, pulls what moved, and writes a conflict into the file
  with markers. Every content argument also takes a path, and every tool
  that makes a file can write it to one (VAN-5003).
- **Small core.** Always listed: the five verbs, render, and validate,
  and on a laptop checkout and sync. Every other tool is listed and called
  through `vantage_tool`, by group (`packages/mcp/src/catalog.ts`). A host
  that loads tools on demand itself asks for every tool:
  `/mcp?tools=all`, or `VANTAGE_TOOLS=all` on the laptop. The
  connect instructions teach the climb in a few lines. The guide and the
  schema are text at addresses, read by topic. Every error names the
  guide topic that explains it. No two tools carry the same field list
  (VAN-5004).
- **Removed in the same release:** `vantage_workspaces`,
  `vantage_documents`, `vantage_read` by workspace and document,
  `vantage_save`, `vantage_page`, `vantage_edit`, `vantage_search`,
  `vantage_guide`, `vantage_schema`, `vantage_decisions`,
  `vantage_decision`, `vantage_decision_create`, and
  `vantage_decision_update`. `vantage_edit`'s operations are patch's path
  form; `vantage_history` takes an address.

## Phases

Each phase lands green, releases, and leaves a working product. Status as
of v0.0.8: phases 1 through 6 and 8 are landed; phase 7 is landed except the
steer panel, comments UI, and visual diff display, which are in review.
Known gaps are listed under each phase.

1. **Engine: truth and fidelity.** Provenance, bind, pins, mental map, title
   block, shapes, edge styles, text and image nodes, profiles as data,
   palettes. Golden render tests. Language versioning and migrator skeleton.
2. **Hub core.** Postgres schema and migrations, config schema, logging and
   telemetry, OIDC and proxy auth, tokens, org, teams, workspaces, grants,
   documents, versions, artifacts in blob, render worker, job table, web
   viewer across workspaces, search, audit log, retention and GC, export and
   import of workspaces, health, image, Kustomize base. Remote MCP. Live
   updates. Document files and workspace icon packs. Gap: workspace icons
   are managed through the API and MCP; no web page yet.
3. **Connectors.** Push endpoint with the push shape and Backstage
   conversion, connector interface and worker scheduling, mappings, Orrery,
   kubectl, Cloudflare, Azure Resource Graph, generic HTTP. Freshness in the
   viewer. Drift view. Notifications. Gap: sources, mappings, and
   publications are set up through the API and MCP; admins approve and
   stop publications on the Admin page.
   Rate limits are per pod.
4. **Publishing.** Publication records, stamp, self-refreshing HTML, embed
   route, targets: Azure Blob, git, webhook, SharePoint, Confluence, Teams,
   email. Scheduled review job.
5. **Viewer completion.** Open and fold groups in place, zoom into a group,
   detail control, re-parenting, path stepper, side panel facts and freshness, present mode, minimap,
   accessibility. Gap: re-parenting is a view field (`reparent`), not yet a
   runtime switch in the viewer.
6. **Diagram families.** Entity, state, timeline view kinds; bpmn and uml
   profiles; sequence create, destroy, parallel; PDF; draw.io and VSDX
   export; clipboard. Entity and state diagrams are relation views with the
   `uml` profile and ER arrowheads rather than separate kinds. Gap: parallel
   columns in sequences beyond the `par` fragment.
7. **Collaboration.** Comments on boxes, steer panel, visual diff, guest
   links, notifications for comments, revisions from comments, voice
   walkthroughs.
8. **Imports.** draw.io, VSDX, Lucid via VSDX, with pins, inferred hints,
   and reference images. Bulk import of a folder. Gap: sequence pages
   import as text.

9. **Agent cost.** The door that measures every call, the benchmark and
   its budgets in the check gate, the address module and the five verbs
   over documents, pages, and records, tools that take an address, the
   working copy and paths on the bridge, the small core with tools on
   demand, the guide and schema by topic, and errors that name their
   topic. The whole-thing tools went in the same release. Phases 10 to 13
   build on it: each kind of content they add brings a text form, an
   outline, and its benchmark tasks. Landed.
10. **Tracking core.** Items, events and the current-state table, kinds
    as documents with a `kind` block, lifecycle views with the move gate,
    the nine verbs with idempotency keys, access for people named on an
    item, the change feed, the item text form and `vantage_item`, and the
    Work tab and item page. Landed.
11. **Roadmaps.** The roadmap item kind moved only by its proof (parts,
    proof items, and proof boxes a connector sees), reported done without
    machine proof (done on a person's word, graded, VAN-3079), the proof's age on cards and rows, board, timeline, and
    list views, rows by horizon for agents, import from Markdown by path,
    the plan on the picture (`adds`, `changes`, `retires`) with the horizon
    switch, the live count on each state of a lifecycle view, and an
    item's live state in a page (`[[item:KEY]]`). Then an order inside a
    horizon (`place`), a start and an end with a parent's span from its
    parts, and milestones that items link `toward`. Landed.
12. **Agents on items.** The queue, claims that expire and renew on any
    call and from the laptop's bridge, finishing a run in one call (run
    record, move, release), handoff notes, questions that make an item
    wait on a person in whatever state it stands (VAN-3137), items in the working copy, `vantage_queue` and the
    item actions, and the `vantage-work` skill. Landed.
13. **Modules through a port.** App roles scoped to kinds (`POST
    /api/v1/apps`, the `Vantage.Module` role), a person's act recorded
    with the module's client it came through, kinds files loaded from a
    pipeline (`PUT /api/v1/kinds/:kind`), tickets in an outside tracker
    read as proof through a connector, and a hard delete as an event.
    Landed; the pusher to the catalog offers its own kinds (VAN-3021). A module in production
    moves only after the six gates in VAN-0001.

## Blind spots

- Lucid bulk export: whether the account has an admin bulk export or needs
  per document VSDX export. Unverified.
- Lucid import of draw.io files: believed supported, unverified.
- SharePoint embed policy: which origins a tenant allows in the embed web
  part. Unverified per tenant.
- The product name.
- Tracking: speed of lists and the feed at size. Unmeasured until the
  gate in VAN-0001.
- Tracking: how long events of closed items are kept. Not decided.

