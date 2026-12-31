# The hub's shell and object grammar

Every signed in page is a page of one app (VAN-5026), in one frame, drawn
with one grammar (VAN-5017). Use these pieces; never draw your own version
of one. If the kit lacks something you need, add it in the same style, in
its own file, general enough for the next page.

## A page

A route answers its page with `sendPage(ctx, c, page)` (`app-page.ts`): a
browser that asks for HTML gets the app's shell, and the app asks again for
the page's model as JSON, through the same route and the same gate. The
model is the frame's fields below and a `view`: one member of the union in
`views.ts`, `{ kind, ...model }`. The app draws each kind with one
component, registered in `VIEWS` in `app/src/views/index.tsx`. A new page is
one more member of the union, one route that sends it, and one view.

A view's model is built by a pure function next to its route, so the app
may import it and a test may call it. It carries data and words, never
HTML; the one exception is prose a person wrote (a record's body, a
comment), which the hub renders and escapes and sends as `Prose`.

Sign-in, guest links, embeds, exports, and error pages stay pages the
server draws (`html.ts`, `auth-pages.ts`): no frame, no app.

What a page passes beside its view (`PageModel`):

| Field | What it does |
|---|---|
| `place` | Where the page is. A rail place (`home`, `work`, `mentions` light Desk; `runs` Floor; `library`, `shared`, `starred` Library; `account`, `admin` Settings) lights its rail button. `{ kind: 'workspace', slug }` lights a row in the Spaces panel instead. Never both. |
| `node` | The row of the open space: `room`, `work`, `work:<PREFIX>`, `records`, `records:<PREFIX>`, `standard`, `docs` (the Docs line, and every document of the space), or `part:<tab>` (Runs, Settings, and the rest under More). With none, the space's own row is lit. |
| `crumbs` | The page's own steps after the scope path, which the frame adds (the program or team, then the space). A label shaped like a key (`BCN-12`) or a kind (`BCN Beacon roadmap`) draws as a key chip. |
| `actions` | Up to three acts in the top bar: icon buttons (`{ label, icon, href }` or `{ label, icon, copy }`), or one `primary` act with its words. |
| `query` | The page is the Search place; the palette opens with these words. |
| `settings` | The Settings nav the page sits beside: every settings and admin page (`sendAdmin` in `settings-send.ts`). |

### A page's top

What a page is for starts in its top third (VAN-5067): at most a title, a
line of facts, and a line of controls above it. `page-tops.json` in the app
holds what each page shows above its data, and `page-tops.test.ts` opens
every page on a computer and a phone and fails any line that is added. A
new page gets an entry there. Put a thing where it belongs:

| What | Where it goes |
|---|---|
| Words that explain the page | The guide; for one thing, `about` on `PageHeader`. |
| A filter, a sort, a layout | The one line of controls (`.pline`): `FilterPop`, a `Picker`, or the Display button. |
| Views, more than fit | `ViewTabs` with `most`, which folds the rest into More. |
| A form that adds | A `PopButton`, or a page of its own. |
| The main act | `actions`; on a phone, an icon in the top bar (`InBar`). |
| Facts about something else, a history, a list beside the data | Beside or under the data, or one count that opens it. |
| Something wrong | One line with `role="status"`: what happened and what to press. |

## The frame

The app (`app/src/app.tsx`) keeps the frame mounted and swaps the page
under it: the rail (`frame/rail.tsx`), the Spaces panel
(`frame/spaces.tsx`), the top bar (`frame/topbar.tsx`), the phone's bottom
bar, the palette (`frame/palette.tsx`), and create (`frame/create.tsx`).
The frame's own model (`frame-model.ts`: the reader, their preferences,
scope tree, spaces, and badges) comes once with the shell, and again from
`/api/app/frame` when the reader's stream says something of theirs moved.
Its look is `look-shell.ts`.

Each rail place's address is one constant, `RAIL` in `frame/rail.tsx`. A
part that builds a place repoints it there in one line.

The page sits in `<main class="wrap">`, inside `.main`, a CSS container
named `main`. The wrap has no maximum width: a page uses the whole window, with a
small even margin. Cap the measure of prose (a paragraph, a form), never a
page. Lay a page out by the room it has with
`@container main (max-width: ...)`, not the window: the open panel changes
the width. Use a viewport `@media (max-width: 640px)` only for phone
changes (type sizes, 44px tap targets, fixed bars).

The window never scrolls. The shell is the window's size, and `.main` is
the box a page scrolls in, so the rail, the Spaces panel, and the dock stay
whole at any depth of the page. A page that is one long read does nothing:
it scrolls in `.main`, and `position:sticky` with `top:var(--topbar)` pins a
part under the top bar. A page that is panes with their own scrolling (the
Inbox, Orchestrate) puts `fills` on its one root and lets it flex to the room
left; content taller than that room must scroll in a pane of its own, since
nothing outside it will. Never give a page the window's height by hand, and
never read `scrollY`: the window's is always 0.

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
app reads them in `useFrame().shell.prefs`.

The hub honors each one it stores, so a page that draws lists or times
inherits them without asking:

- **Density.** The shell carries `data-density="compact"`. A list row
  shrinks its block padding under `.shell[data-density=compact]` on a
  wide screen (`look-settings.ts` names the rows that do); a new list
  adds its row class there.
- **Dates.** Draw every time with the kit's `Time` (`kit/time.tsx`): it
  reads the reader's form, clock, and time zone; a date alone keeps the
  day it names. A calendar starts its weeks on the reader's `week.start`.
- **Names.** `PersonLine` draws the full name, the first name, or the
  face alone, as the reader set `names.show`. Headers and sentences
  keep the full name.
- **Key hints.** The shell carries `data-keys="off"`; a `kbd` inside a
  button hides.
- **Hidden spaces.** `spaces.hidden` holds the spaces the reader hid and
  the mirrors they chose to show; a mirror they were not granted by name
  and hold nothing in starts hidden (`shell-groups.ts`).
- **The rail.** Desk, Floor, and Library leave the rail, and Starred the
  Spaces panel, when the reader hides them; Desk and Floor may show only
  while their badge counts something (`rail-badges.ts`, read with the
  frame).
- **Defaults for everyone.** A person's own value wins, then the default
  an admin set for the organization (`org_prefs`), then the built-in one;
  `readLayered` says which applies.

### Settings pages

Every settings and admin page sends its model beside the one Settings
nav through `sendAdmin` (`settings-send.ts`), and the app draws it; the
admin pieces the views share are in the app's `kit/admin.tsx`. A section
is the kit's `Sec` (`kit/settings.tsx`), with rows of a label and a
control. A page with no form of its own heads itself with
`MarkTile({ form: 'icon', icon })`.

### Acts

A view writes through `useWrite()` (`lib/write.ts`), which sends JSON with
the session's CSRF token and answers the hub's error in words, or
`useActs()` (`lib/acts.tsx`) for an act that says its outcome in the toast
and reads the page again. Moving to another page is a plain link: the
router (`lib/router.ts`) takes every same-origin click.

## The grammar (`app/src/kit/`)

Styles are `look-grammar.ts`. The interface kit page, `/kit`, shows every
piece live.

| Piece | Component | When |
|---|---|---|
| Key chip | `KeyChip({ k, href?, card? })` (`marks.tsx`) | Every key a page draws, in rows and inside sentences: mono, muted, never wraps, always a link (a key with no page links to its search). With a `card` (`{ title, mark, line }`), hovering or focusing it opens its hover card. Never inside a button or another link. |
| Mark tile | `MarkTile({ tile })` | The 28px tile at a page's head, by form: `work` board, `records` seal, `standard` bookmark, `exception` shield, `docs` book, a `space` its letter, an `item` its ring, a `record` its seal, a `person` or an `agent` its face, `sprout` Sprout's own mark. |
| Page header | `PageHeader({ tile, title, sub?, about?, actions?, bar?, long? })` | The head of every page: the tile, the title, one line of facts, and the acts at the right. `about` holds what explains the thing, behind an i. On a phone the top bar says the name (`bar` when it is not the breadcrumb's last step), and the head keeps the facts and one row of controls. |
| Ring, seal | `Ring({ cls, look? })`, `Seal({ status })` | A work item's state; a record's status, a diamond so a decision never reads as a work item. A row passes its `look` (`tracking/look.ts`), so the ring says what the class hides: blue and filled while someone builds it, faded and dashed when paused, green and filled when certified, amber and dashed on someone's word. |
| Person | `PersonFace({ who, size })`, `PersonLine({ who })` | A round face on the person's family tint; the line adds their name as the reader set it. |
| Agent | `AgentLine({ a, live, note?, short? })`, `AgentMark({ a, live, size })`, `AgentPlace({ a })` | Every agent at work, from the `AgentShown` the hub read for it (`auth/agents-shown.ts`), never from its sign-in name. The round face of the person it works for with its AI's logo on the bottom right corner, and a green dot at the top right while it works. Beside it "Claude, for you", and under that the computer it runs on. A plain face is a person who did it by hand. A background job is Graft's bee, whole, with the job's name. An agent whose AI nothing says wears the line bee, the one icon for agents and builders everywhere (`bee`, VAN-5010). |
| An agent's sign-in | `SignInFace({ label, live, size })` | Only where a person manages keys (Settings, Agents): a tile with the logo its name says, else the line bee. |
| Another system | `SystemFace({ name, size })` | Orrery, GitHub, Jira, Dispatch: a square outline with two capitals. |
| Nobody | `Nobody()`, `NobodyFace({ size })` | Where no one owns or holds a thing: a dashed face and "Nobody", never blank or "none". |
| Menu button | `MenuButton({ label, items, align?, onPick? })` (`controls.tsx`) | Every choice of one among several, and every short menu: bordered, with a chevron, opening a `role=menu`. Never a native select. An item with `href` is a link; one with `checked` makes the menu pick one. |
| Picker | `Picker({ label, options, onPick?, align? })` (`picker.tsx`) | Every filter over a list the data sets: programs, people, spaces. A button names the filter and its current choice; it opens a menu with a box to find one from eight choices up, so fifty cost one line. Never a row of chips for data. Options with `href` are links for a filter the page reads from its address. |
| Segmented control | `Segmented({ label, options, onPick? })` | Two to five views or modes. A set the product fixes, never one the data sets (that is a picker). Fits its content on a desktop, fills the width on a phone. Options with `href` are links for a choice the page reads from its address; an option with a `count` draws it under its label, as the Desk's tabs do. |
| Switch, copy, error | `Switch`, `CopyButton`, `WriteError` | An on and off setting; a value to copy; the words a write failed with. |
| Time | `Time({ at, children })` (`time.tsx`) | Every moment a page shows, in the reader's form. |
| Floor card | `FloorCard` (`app/src/views/floor-card.tsx`) | One agent run, wherever it shows: the Floor, the Desk's Floor column, an agent's page (CONSISTENCY rule 12). Its face, the item its line is about, its last act, time running, spend, and Steer and Stop while it works, Resume when a person stopped it. The acts post to `/api/v1/runs/<run>/{steer,stop,resume}`. Lay cards in `.fcards`. |
| View tabs | `ViewTabs({ label, tabs, menuApart? })`, `ViewMenu({ label, tabs })` (`view-tabs.tsx`) | The views of one thing as quiet links, the current one pressed, a rule (`sep`) before a group that is not a view of the same rows. On a phone the row folds to one "View: Board" menu button; `ViewMenu` sets that button among a header's actions instead. |

## The list engine (`list/`)

A space's list and lineup, and Orchestrate's Work, are the one work list
(VAN-5073): its rows, views, groups, order, and columns are
`worklist-model.ts`, drawn by `app/src/views/worklist/` in one grid and
styled in `look-worklist.ts`. A space's page builds it in `space-work.ts`,
Orchestrate's in `orchestrate-page.ts`.

One engine draws every other list of rows (VAN-5017), a space's board
among them. The hub builds a
`ListSource` (`list/model.ts`): rows of any kind, each with its mark, key
chip, title, a drawn cell per property, the group it falls in under each
grouping, and its parent; the groupings with their groups (a group may
carry the drop a board column stands for: a move, or a label); the
properties; and the display options. The app's engine
(`app/src/views/list/engine.tsx`) draws List, Board (with swimlanes when
the display names a second grouping), Backlog, Table, or Tree, and mounts
the roadmap surface for Timeline and Path. A row opens in the peek, which
draws that thing's own page from its model: J and K step, Enter opens the
full page, Esc closes. The engine saves Display changes, drags rows to
their place, drops them on a group, and folds the tree.

A display settles in `list/display.ts`: the address's `view`, then the
reader's own (preferences `display.view` and `display.<view>`, keyed by
place `<space>/<prefix>`, `prefs/display.ts`), then the space's default
for everyone (`PUT /api/v1/workspaces/:ws/displays/:list`), then the
source's built-in one. Work's source is `work-source.ts`; its head
(`work-head.ts`) is the one every view of a kind wears, with Analytics
and Lifecycle.

Faces take a size: `sm` (16px, 20px on a phone), `md` (20px), `lg` (28px).
Every color is a token (`packages/render/src/tokens.ts`); a face takes its
family's tint through the kit's `.fam-<family>` (`familyFor(name)` in
`packages/render/src/kit.ts`).

## Preview hub

`scripts/preview-hub.ts` runs the hub in process, its database on the
machine's shared test Postgres, seeded with a believable world from the fixture names, and serves it on the port you
give, signed in as Ada Example, a Platform admin, with its days and times in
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
a roadmap change (kind `BCNP`) she accepts in parts; an item of hers due
tomorrow; two mentions of her, one that asks something; two proposed
records she owns; conflicts between records of every kind (one that may not clash, an amendment, a merge, a declined fix, a settled one; `scripts/preview-seed-conflicts.ts`); a standard with lines
from Beacon and Platform in several areas, a proposal that would add a
line, and an exception in force;
Ada's restricted area, with a classifier job that ran by hand and moved a
journal passage and two pages into it, waiting on her Desk with Undo; her
journal for each day of the month so far, written in sittings by three
writers, one after midnight (`scripts/preview-seed-journal.ts`); a day
brief with times she picked, which wrote its page at seven and at five, each
shown in today's journal where it arrived; Bob's brief, on but waiting for his next visit
(`scripts/preview-seed-jobs.ts`); three finished outcomes in Comet, each with
its showcase (`scripts/preview-seed-showcases.ts`); one Sprout conversation of Ada's with two finished turns,
played by a scripted session with no model (`scripts/preview-seed-sprout.ts`); documents of every form in every space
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
