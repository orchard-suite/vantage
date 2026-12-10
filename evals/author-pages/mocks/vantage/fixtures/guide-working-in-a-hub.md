## Working in a hub

Everything the hub holds is text at an address. Five tools reach all of it.

| Address | What it is |
|---|---|
| `platform/shop` | a document: its YAML |
| `platform/shop/pages/overview.md` | one of its pages |
| `SHOP-2001` | a decision record |
| `SHOP`, `platform` | a registry, a workspace: they have an outline and no text |
| `~` | the person's own workspace |
| `scopes` | the organization's tree of owners, and each workspace's scope (guide#scopes-and-owners) |
| `program/payments` | how a program is doing and what waits, in one card (guide#running-a-program) |
| `favorites` | the workspaces in Starred, at the top of the person's Spaces panel: `organization` (the `pinned` workspaces, each `at` its position, 0 first, and whether a person may hide one, `hideable`), the person's own in order (`mine`), and the pins they hid (`hidden`). Its outline is the list as the panel draws it. `mine` and `hidden` are the caller's; `organization` is an admin's |
| `time`, `timesheet` | the organization's expected hours, categories, and charge lines; your week of time by charge line, `timesheet/<day>` another week, `timesheet/<YYYY-MM>` a month (guide#time-and-timesheets) |
| `load`, `load/budgets` | what the hub spends its time on and holds, and what needs a look, for admins; `load/7d` and `load/30d` widen the day; the budgets that warn and refuse (guide#load-and-budgets) |
| `analytics-grants` | who reads numbers about people in each workspace and under each scope, and which scopes share them in the dataset tables (guide#analytics) |
| `files/<id>` | a Word or Excel file in the person's own file store, by the id the store gives it, read and changed as text. The hub reaches it as that person, once an admin turns its `files` template on; the file stays in the store. A whole write saves over the version you read, and is refused once the file changed since: read it again. A file open in Word or PowerPoint is refused too; change it there, from Sprout's pane. A changed Excel file sets only the cells whose lines changed, in place, so a person working in it keeps their place. A patch reads it fresh. Write `files/new/<name>.docx` or `.xlsx` with its text to make a new file at the top of the store; `files/new/<name>.pptx` takes a deck's address as its text and saves that deck. The answer names the new file's own address. The store keeps each version before, and the person can put one back from the chat |
| `guide`, `schema` | this guide and the JSON Schema |

A part comes after `#`: a heading (`SHOP-2001#decision`,
`guide#sequence-view`), a YAML path (`platform/shop#views.context`,
`#nodes.orders-api`), or lines (`#L120-180`).

A workspace's outline lists its documents as far as its size limit lets
it, then says how many it showed and the call for the next page:
`vantage_outline platform#documents:61` lists them from the 61st on, in
the same order. Page on until no `more:` line comes back to see every
document. `vantage_validate` with a workspace (`platform`) checks every
document in it at once, as a save would check it, and answers each one
that fails with its errors: a broken link, a box that names nothing. A
large workspace answers a part and names the call that checks on from
where it stopped (`platform#documents:121`).

Climb, and stop as soon as you can act:

1. `vantage_outline` says what is at an address, as names and sizes. With
   no address it lists the workspaces and registries.
2. `vantage_find` answers the lines that hold every word, as
   `address:line: text`, under a line that names each thing and its
   link. With no `in` it searches the whole hub: records come first, then
   documents and their pages, then your own personal workspace's; other
   people's personal workspaces are left out (name one in `in` to look
   there). Your journal's days are not in it: name `~/journal` in `in`. When no line holds every word it
   answers how many lines in each thing hold some of them, and the call
   that reads more; it never answers loose lines. In a kind, words look
   first among the items the search index finds them in, sixty at a time
   (`SW#page-2`); a pattern, or words the index does not find, look
   through every item in the kind's order. It says which it looked
   through and the call for the rest, an address that opens as given
   (`shop/work/shop-work#page-2`). Words and patterns match in any case;
   a pattern may start with `(?i)`, and `matchCase: true` matches case.
3. `vantage_read` answers one part, or several in one call.
4. `vantage_patch` changes what is saved. `vantage_write` writes something
   new.

Never read a whole document to change one line of it. Never write a whole
page to change one sentence. Every answer has a size limit; a list answers
a page and names the call that reads the next.

A patch swaps one exact string. It needs no read first and no version: the
old text must be there exactly once, and that is the guard. A whole
rewrite is different (guide#many-writers-at-once). Put every
change in one call. Edits to one document and its pages save as one
version; each thing saves whole or not at all, and the answer names each
in a line. New documents written in one `vantage_write` may link each
other: each is checked against the others as they will stand, so a set of
pages that name each other saves in one call. A new document with no
`title:` of its own takes its first page's `# ` heading.

```yaml
# vantage_patch arguments
message: Rename the cache and say so on the page
edits:
  - { address: platform/shop, old: "subtitle: Redis 6", new: "subtitle: Redis 7" }
  - { address: platform/shop/pages/overview.md, old: "on Redis 6.", new: "on Redis 7." }
  - { address: SHOP-2001#decision, old: "one cache", new: "one cache per region" }
```

When the old text is there more than once, give more of the text around
it, name a part in the address, or set `all: true`. When it is not there,
the answer shows the nearest lines.

YAML also changes by path, which keeps comments and formatting and needs
no old text:

```yaml
edits:
  - { address: platform/shop, op: set, path: nodes.orders-api.subtitle, value: ASP.NET 11 }
  - { address: platform/shop, op: add, path: nodes.azure.children, value: { name: Cache, type: cache } }
  - { address: platform/shop, op: add, path: relations, value: { from: orders-api, to: cache, label: reads } }
  - { address: platform/shop, op: remove, path: relations.legacy-sync }
```

- `set` writes a key, creating it when it is missing, or replaces a list
  item.
- `add` appends to the list at the path, creating the list when it is
  missing, or adds the keys of a map value to the map at the path.
- `remove` deletes a key or a list item.

Markdown (a page, a record, an item, a journal day) also takes new text
with no old text, put by a part:

```yaml
edits:
  - { address: platform/shop/pages/overview.md#checkout, op: after, new: "Gift cards are taken too." }
  - { address: platform/shop/pages/overview.md#returns, op: before, new: "## Shipping\n\nTwo days." }
  - { address: platform/shop/pages/overview.md, op: after, new: "Last checked in March." }
```

- `before` puts new above the part: above a heading, or above a run of
  lines.
- `after` puts new below the part, at the end of its section. With no part
  it appends to the text.
- New is its own block, a blank line from its neighbours, unless it
  carries on the list or table it lands beside.

A path is dot separated keys. In a list, a segment finds the item whose
`id` it is, then a node by the slug of its name (its default id), then an
index: `relations.0`. A node id also finds the node at any depth below, so
`nodes.orders-api` reaches it inside `azure`. `facts` and `tags` are lists:
add to them, or set the whole list.

Every write is checked first. A version with errors (text that does not
parse, a `type` that is neither built in nor declared under `types:`, a
name that points at nothing) saves nothing; the answer lists each error as
`code at path, line N: message (guide#topic)`. Read that topic, fix them
all, and save again. Warnings save. Every other refusal ends the same
way, with the topic that explains its rule.

`vantage_write` takes whole texts. A document and its pages in one call
are one version. Write to `~` for a new diagram in the person's own
workspace, named after its title; never ask the person for a slug. Answer
with the link the write gives, as `[Name](url)`.

### Many writers at once

Many sessions on many machines edit one hub at once (VAN-3066).

- **No blind rewrites.** A `vantage_write` to a record, an item, a page,
  or a document that exists merges from the version you last read whole
  with `vantage_read` (or last wrote): only what you changed since lands,
  field by field and line by line, and where someone else changed the same
  place nothing is saved and the conflict comes back. Reads in pages
  (`#L1-400`, then `#L401-900`) at one version that cover every line are a
  whole read. A rewrite of a thing you never read whole is refused with
  the read that fixes it. A working
  copy sends the version it checked out. A patch needs no read: its old
  text is the guard. Over the API, a document save names
  `expectedVersion`.
- **Leases.** Before a long edit, lease the thing:
  `vantage_lease {"address":"SHOP-2001"}`. Any record, page, document,
  view (`platform/shop#views.context`), or item can be leased; an item's
  lease is its claim. A read's header, an outline's line, and the viewer
  say who holds it and since when. A lease lasts 20 minutes, any call you
  make on the thing renews it, and `release: true` lets it go. A lease
  never blocks a write: a write to a thing another run leases saves and
  says who holds it, so tell them.
- **Talk on the thing.** `vantage_lease {"address":"platform/shop",
  "note":"...","ask":true}` leaves a question (or, without `ask`, a note)
  for whoever leases it and its owner. It goes on the estate's broker,
  naming both, so a session on any machine hears it, and each person it
  names is told through Dispatch. Sessions never message each other
  directly. On an item it is the item's own note or question.
- **Code.** Edit code only in your own session's worktree and land from
  it, never in a shared checkout.

Every answer that names an item, a record, a document, or a page gives
its URL on the hub once: a read in its header (`url`) or, for an item or
a record, as `url:` in its fields; a find above each thing's lines; a
write or a move at the end of its line; a queue, an item action, a
program, and a status edition's facts as `[KEY (Title)](url)` at the
first mention, with no title where the line already says it. Name a thing
to a person only as a link, `[KEY (Title)](url)` or `[Name](url)`, with
the URL the answer gave, at every mention. A key always carries its
title, so a person knows what it names without opening it: `[DEV-12
(Clone the test database)](url)`, never `[DEV-12](url)` alone; the
plugin sends back a reply that names a key without its title. Never a
bare key, never the thing's contents in place of the link, and never a
URL built from a pattern. In text you write, write the bare key: the hub
links it for each reader.

`vantage_render`, `vantage_export`, `vantage_explore`, and
`vantage_validate` take `address` for a saved document; the hub reads its
own copy, with its imports, pictures, and workspace icons, so an explored
layout is the one a render draws. A saved document draws in every format,
theme, and title block a file does: png, svg, pdf, drawio, and vsdx for
one view, html, pdf, drawio, and vsdx for the whole document. Send `text`
only for YAML that is saved nowhere.

### On a machine with a disk

Work on files. `vantage_checkout` writes a document, a registry, a record,
or a workspace into a folder: each document in `workspace/document/` with
its YAML, pages, and pictures, and each record in `decisions/REGISTRY/`.
A scope's standard, `standard/<scope>`, is one read-only file in
`standard/`, stamped with the version it holds and when it was fetched.
Search, read, and edit them with your own tools; render and validate the
YAML by its `file`. Then `vantage_sync` the folder. It sends what changed,
answers one line per thing saved, and brings back what changed on the hub.
A new page or picture in a document's folder, and a new record file under
`decisions/REGISTRY/`, are sent too. When both sides changed the same
lines, both are written into the file between `<<<<<<<` and `>>>>>>>`: fix
the file and sync again.

Wherever a tool takes content, give its path: `file` on a write, a path
for each asset, a workspace icon's `file`, `dir` for a folder of records to
import. With `out`, a render, an export, or an explore writes its file to
that path and answers the notes, a saved document's too; open the picture
when the question is how the diagram looks.

### Every other tool

`vantage_tool` lists the rest by group (documents, review, records, live, work),
says how to call one, and calls it:
`{ tool: vantage_history, arguments: { address: platform/shop } }`.

To delete a diagram, `vantage_delete` takes the workspace and the
document. It cannot be undone, so use it only when the person asks to
delete that diagram by name; to start over, write a new version instead.
The workspace's rule may refuse: by default only the person who made the
diagram, the workspace owner, and org admins may delete it.

A program keeps its diagrams, decisions, roadmap, and work in a workspace
of its own; what several programs share goes in their platform's
workspace. `vantage_workspaces` lists the workspaces you may open and
makes a team workspace you author. `vantage_move` takes a document or a
registry prefix and the workspace it goes to (`to`). A document can also
take a new slug (`slug`), with or without a new workspace; a slug alone
renames it in place. The slug follows the rule a new document's does, and
a slug another document holds there is refused. A document keeps its id,
history, and every link to its boxes; when it defines a kind, the kind and
its items go with it; its old address sends people and tools to the new
one. With `passage`, the exact words of one passage of a journal day
(`<workspace>/journal/<day>`), it moves that passage into the same day
of the workspace `to` names; the passage must be on the page once. A
registry keeps its prefix, so its citations never change. Moving
follows the delete rule where the document is, and needs author where it
goes.

To reshape a library, move many things in one act: `vantage_move` with
`plan`, a list of steps that each name a thing by any address it had
(`SHOP-2001`, `workspace/document`, `x/<id>`) and where it goes (a record:
`registry`, `number`, or `category`; a document: `to`, `slug`). Run it
with `dryRun: true` and give the report to a person: it lists every move,
every page and record it rewrites, and every source it cannot. A person
applies it; every link the hub knows is rewritten, every old address
still finds its thing, and `vantage_move` with `undo: <id>` puts it back.
Every thing also has a permanent address, `x/<id>`, which never changes;
an outline ends with it and with what links to the thing.

A split moves some of a document's views into another document: write
each view there first, with the boxes, relations, and page it draws, then
call `vantage_move` with the source's address, `views`, and `into`
(`workspace/document`). The split takes the views out of the source in
one version and remembers where each went, so an old link that names one
by `?view=` opens the other document at that view. Call it the same way
for a split already done by hand: it only records the links then. A split
needs author in both documents.

A move or a split leaves a trail. A document moved to another workspace
takes its links with it: each page that named it as `document>view` now
names `workspace/document>view`, and its own links to its old neighbours
name their workspace. The answer lists each document it rewrote, and each
reference it could not: a box, a picture, or a `beside` cannot cross a
workspace, so fix those by hand. A deleted document's address answers
410 with where its views went (`details.went`), when a split recorded
them.
