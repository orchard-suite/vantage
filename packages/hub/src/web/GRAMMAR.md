# The hub's shell and object grammar

Every hub page sits in one frame and draws its things with one grammar
(VAN-5017). Use these pieces; never draw your own version of one. If the
kit lacks something you need, add it here in the same style, in its own
file, general enough for the next page.

## The frame

`appPage(options, script)` in `frame.ts` draws the whole page: the rail
(`shell-rail.ts`), the Spaces panel (`shell-panel.ts`), the top bar, the
phone's bottom bar, the palette (`palette.ts`), and create (`create.ts`).
Its look is `look-shell.ts`; its behavior `shell-script.ts`.

What a page passes in `FrameOptions`:

| Field | What it does |
|---|---|
| `place` | Where the page is. A rail place (`home`, `work`, `mentions` light Desk; `runs` Floor; `library`, `shared`, `starred` Library; `account`, `admin` Settings) lights its rail button. `{ kind: 'workspace', slug }` lights a row in the Spaces panel instead. Never both. |
| `node` | The row of the open space: `room`, `work`, `work:<PREFIX>`, `records`, `records:<PREFIX>`, `standard`, `docs` (the Docs line, and every document of the space), or `part:<tab>` (Runs, Settings, and the rest under More). With none, the space's own row is lit. |
| `docs` | The open space's documents (`{ slug, name, icon }`): the Docs line opens into their tree. |
| `crumbs` | The page's own steps after the scope path, which the frame adds (the program or team, then the space). A label shaped like a key (`BCN-12`) or a kind (`BCN Beacon roadmap`) draws as a key chip. |
| `actions` | Up to three acts in the top bar: icon buttons (`{ label, icon, href }` or `{ label, icon, copy }`), or one `primary` act with its words. A toggle adds `pressed` and the `data` its page script reads (a star: `{ pressed, data: { star: id } }`). |
| `query` | The page is the Search place; the palette opens with these words. |
| `user.shell` | The reader's preferences, scope tree, and spaces. `frameUser` in `pages.ts` reads it once per request (`shellNav` in `shell-data.ts`). |

Each rail place's address is one constant, `RAIL` in `shell-rail.ts`. A
part that builds a place repoints it there in one line.

The page body sits in `<main class="wrap">`, inside `.main`, a CSS
container named `main`. Lay a page out by the room it has with
`@container main (max-width: ...)`, not the window: the open panel changes
the width. Use a viewport `@media (max-width: 640px)` only for phone
changes (type sizes, 44px tap targets, fixed bars).

A page that fills the window with its own scrolling panes (the Desk) sets
`.main:has(>.wrap>.yours){height:100dvh}` and lets its wrap flex; never
subtract a frame height by hand.

### Keys

- `[` folds the Spaces panel (saved per person on a wide screen).
- `Cmd K` or `/` opens the palette; `C` opens create. Neither fires while
  the reader types in a field.
- Esc closes the open menu, popover, peek, dialog, or panel sheet.

### Preferences

A setting that must follow a person to every device is a preference. Add
it as one line in `PREFS` (`../prefs/model.ts`): a name, a zod schema, and
a default. `GET /api/v1/me/prefs` answers every name; `PUT` sets the names
it carries and refuses an unknown name or a value of the wrong shape. The
frame reads them in `user.shell.prefs`. A page script writes one with
`vtSend('PUT', '/api/v1/me/prefs', { 'your.name': value })`.

The hub honors each one it stores, so a page that draws lists or times
inherits them without asking:

- **Density.** The shell carries `data-density="compact"`. A list row
  shrinks its block padding under `.shell[data-density=compact]` on a
  wide screen (`look-settings.ts` names the rows that do); a new list
  adds its row class there.
- **Dates.** Draw every time as `<time datetime="<ISO>">relative</time>`.
  The frame rewrites it into the reader's form, clock, and time zone
  (`prefs-script.ts`); a date alone keeps the day it names, and
  `data-keep` leaves one alone. A calendar starts its weeks on the
  reader's `week.start`. A page that swaps
  part of itself fires `vt-times` on the new part.
- **Names.** `personLine` draws the full name, the first name, or the
  face alone, as the reader set `names.show`. Headers and sentences
  keep the full name.
- **Key hints.** The shell carries `data-keys="off"`; a `kbd` inside a
  button hides.
- **Hidden spaces.** `spaces.hidden` holds the spaces the reader hid and
  the mirrors they chose to show; a mirror they hold nothing in starts
  hidden (`shell-groups.ts`).
- **The rail.** Desk, Floor, and Library leave the rail, and Starred the
  Spaces panel, when the reader hides them; Desk and Floor may show only
  while their badge counts something (`rail-badges.ts`, read once with
  the frame).
- **Defaults for everyone.** A person's own value wins, then the default
  an admin set for the organization (`org_prefs`), then the built-in one;
  `readLayered` says which applies.

### Settings pages

Every settings and admin page draws its body beside the one Settings
nav through `settingsPage(frame, { title, on, body, ... })`
(`settings-nav.ts`); an admin page goes through `adminPage` in
`admin-kit.ts`, which does the same. A section is an `.st-sec` with an
`.st-h` heading and `.st-row` rows (a label and a control); a control
that saves a preference sits in `<span class="st-pick" data-pref="name">`
and saves on its `vt-pick`. A page with no form of its own heads itself
with `markTile({ form: 'icon', icon })`.

### Scripts every page has

`SEND_JSON` gives every page `vtSend(method, url, body, headers)`, which
sends JSON with the session's CSRF token and rejects with the hub's error,
and `vtTyping(target)`. `window.vtPalette()` opens the palette and
`window.vtCreate({ form, space })` opens create on a form (`item`,
`record`, `page`, `diagram`) and space. A button does the same with no
script: `data-create`, with `data-create-space="<slug>"` and
`data-create-as="<form>"`.

## The grammar (`grammar.ts`)

Styles are `look-grammar.ts`; behavior is `grammar-script.ts`, on every
page. A control reports a pick with a `vt-pick` event on itself, bubbling,
with `detail.value`.

| Piece | Function | When |
|---|---|---|
| Key chip | `keyChip(key, href?, card?)` | Every key a page draws, in rows and inside sentences: mono, muted, never wraps, always a link (a key with no page links to its search). With a `card` (`{ title, mark, line }`), hovering or focusing it opens its hover card. Never inside a button or another link. |
| Mark tile | `markTile(tile)` | The 28px tile at a page's head, by form: `work` board, `records` seal, `standard` bookmark, `exception` shield, `docs` book, a `space` its letter, an `item` its ring, a `record` its seal, a `person` or an `agent` its face. |
| Page header | `pageHeader({ tile, title, large?, sub?, actions? })` | The head of every page: the tile, the title in the display face, one subtitle line (parts set apart by gaps, never dots), and the actions at the right. |
| Person | `personFace(raw, size)`, `personLine(raw)` | A round face on the person's family tint; the line adds their full name. Dense rows may use the first name. |
| Agent | `agentFace(label, live, size)` | A square face with two lowercase letters from the agent's program word (`agentLetters`), a dot while it works. |
| Another system | `systemFace(name, size)` | Orrery, GitHub, Jira, Dispatch: a square outline with two capitals. |
| Nobody | `nobody()`, `nobodyFace(size)` | Where no one owns or holds a thing: a dashed face and "Nobody", never blank or "none". |
| Menu button | `menuButton({ label, items, name?, align? })` | Every choice of one among several, and every short menu: bordered, with a chevron, opening a `role=menu`. Never a native select. An item with `href` is a link; one with `checked` makes the menu pick one. |
| Segmented control | `segmented(label, options, name?)` | Two to five views or modes. Fits its content on a desktop, fills the width on a phone. Options with `href` are links for a choice the page reads from its address; an option with a `count` draws it under its label, as the Desk's tabs do. |
| Peek | `peekSplit(listHtml)` | A list whose rows open beside it: each row carries `data-peek="<url>"`; the peek loads the thing's pane (`<url>?pane=1`). J and K step, Enter opens the full page, Esc closes. Below 1100px it lays over the page; on a phone it is a full sheet. |
| Display popover | `displayPop(id, contents, label?)` | The container of a view's Display options: a bordered button opening a `role=dialog`. The list engine fills it (`displayPopover` in `list/engine.ts`). |
| Floor card | `floorCard(run, { reader })` in `floor-card.ts` | One agent run, wherever it shows: the Floor, the Desk's Floor column, an agent's page (CONSISTENCY rule 12). Takes a `FloorRun` from `floorRuns()` (`../floor/read.ts`). Its face, the item its line is about (the claim, the item a stopped run left unfinished, or the last one it acted on), its last act with that act's key when it was on another item, time running, spend, and Steer and Stop while it works, Resume when a person stopped it. The acts post to `/api/v1/runs/<run>/{steer,stop,resume}`; the script is on every page. Lay cards in `.fcards`. |
| View tabs | `viewTabs(label, tabs, { menuApart? })`, `viewMenu(label, tabs)` (`view-tabs.ts`) | The views of one thing as quiet links, the current one pressed, a rule (`sep`) before a group that is not a view of the same rows. On a phone the row folds to one "View: Board" menu button; `viewMenu` sets that button among a header's actions instead. |

## The list engine (`list/`)

One engine draws every list of rows (VAN-5017). A page hands it a
`ListSource` (`list/model.ts`): rows of any kind, each with its mark, key
chip, title, a drawn cell per property, the group it falls in under each
grouping, and its parent; the groupings with their groups (a group may
carry the drop a board column stands for: a move, or a label); the
properties; and the display options. `drawList(source, display)` draws
List, Board (with swimlanes when the display names a second grouping),
Backlog, Table, or Tree, and asks the source's `mount` for Timeline and
Path. Rows open in the peek; wrap the result in
`peekSplit`. `LIST_SCRIPT` (`list/script.ts`) saves Display changes,
drags rows to their place, drops them on a group, and folds the tree.

A display settles in `list/display.ts`: the address's `view`, then the
reader's own (preferences `display.view` and `display.<view>`, keyed by
place `<space>/<prefix>`, `prefs/display.ts`), then the space's default
for everyone (`PUT /api/v1/workspaces/:ws/displays/:list`), then the
source's built-in one. Work's source is `work-source.ts`; its head
(`work-head.ts`) is the one every view of a kind wears, with Analytics
and Lifecycle.

Faces take a size: `sm` (16px, 20px on a phone), `md` (20px), `lg` (28px).
The ring and the seal stay in `marks.ts` (`ring(class)`, `seal(status)`).
Every color is a token (`packages/render/src/tokens.ts`); a face takes its
family's tint through the kit's `.fam-<family>` (`familyFor(name)` in
`people-faces.ts`).

## Preview hub

`scripts/preview-hub.ts` runs the hub in process over PGlite, seeded with
a believable world from the fixture names, and serves it on the port you
give, signed in as Ada Example, an org admin, with its days and times in
America/Chicago:

```sh
bun run build                     # once: the viewer and telemetry bundles
bun scripts/preview-hub.ts 4400   # then open http://localhost:4400
```

It holds the scope tree Acme > Technology > Platform and Payments, with the
programs Beacon and Comet; the spaces Beacon, Comet, Platform, Payments,
and Ada's own; the kind `BCN` (Beacon roadmap) with 34 items in every
state, owned and held by people; three agents (one working now that Ada
steered, one she stopped that still beats, runs that finished with their
cost, one whose session closed before it finished, an item delegated to
them, and a standing delegation over Beacon); an agent of Ada's held for
a resume; three questions waiting on Ada; an item in review she approves;
a plan change (kind `BCNP`) she accepts in parts; an item of hers due
tomorrow; two mentions of her, one that asks something; two proposed
records she owns; conflicts between records of every kind (one that may not clash, an amendment, a merge, a declined fix, a settled one; `scripts/preview-seed-conflicts.ts`); a standard with lines
from Beacon and Platform in several areas, a proposal that would add a
line, and an exception in force;
Ada's restricted area, with a classifier job that ran by hand and moved a
journal passage and two pages into it, waiting on her Desk with Undo; a day
brief with times she picked; Bob's brief, on but waiting for his next visit
(`scripts/preview-seed-jobs.ts`); documents of every form in every space
(`scripts/preview-seed-docs.ts`):
a twelve slide deck with notes, a page three people wrote in turn, a
large diagram in a folder; three starred documents; and two starred
spaces. Its worker keeps running, so what a page saves is drawn.

The sign-in is the script's own: it adds the proxy header `x-forwarded-user`
to every request that lacks one, so a plain browser and Playwright both
arrive as Ada. To be someone else, send your own header; the seeded people
are `ada`, `sam`, `bob`, `cy`, and `dee`:

```js
const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-user': 'sam' } });
await (await ctx.newPage()).goto('http://localhost:4400/w/beacon');
```

The hub is in memory and starts fresh each run; stop it with Ctrl-C. A
code change needs a restart. A part that needs more data adds it to
`seed()` in the script, through the hub's own API (`call(...)`, with each
person's own headers) so every write lands as a person's or an agent's
would; never raw SQL that skips the event log.
