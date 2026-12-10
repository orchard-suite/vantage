### Working with items

- `vantage_outline SW` lists the kind: its states with a live count, its
  moves, its labels, and its items in the kind's order (`SW#doing` for one
  state, `SW#done` for one class). Every list, board, and outline of a
  kind shows the same order: by horizon in its choice order when the kind
  has one, then by each item's place, then newest first. An item nobody
  placed comes after the placed ones, so a kind nobody orders reads newest
  first.
- Every kind has two more parts: `SW#overdue` and
  `SW#due-soon`. Its outline counts both, and a row says `OVERDUE` or
  `due soon`. The card has `due: 2026-11-30, overdue`; set the date in
  `labels.due`. The Work tab marks overdue cards and rows and filters by
  Overdue and Due soon.
- The hub works out these facts and never stores them (VAN-3071):
  `SW#backlog` (in a state not started that an approval leads to, such
  as `ready`, with no horizon and no milestone), `SW#stale` (approved,
  open, and something its approval rests on moved since, VAN-3111: an
  item above it whose text changed, a record that changed in substance
  (a write marked `minor` never counts), a box that says something new
  or is gone, a line of its standard that moved in a later edition, or
  a record accepted since on a spine seam of a record it rests on, that
  neither its approval nor its links name; an item sent back to a state
  before its approval is not stale), `SW#quiet` (open with no event for
  the kind's `stale_days`, for a kind that sets them), and
  `SW#blocked` (open, with a waits-on link to an item not done or
  parked, a ticket not closed, or a catalog run not ended, or not
  started before the day it starts, VAN-3140), `SW#waiting`
  (not done, with a question open on it: it waits on the person the
  question asks, in whatever state it stands, VAN-3137), `SW#released` (open, in a
  state proof alone never moves on, nobody holds or claims it, and a
  release carries every commit that names it: shipped, and nobody
  closed it, VAN-3129), and `SW#orphan` (released, and nothing names
  whose turn it is: no open line of its Done when, no item it waits on, no
  question waiting, no gate out of its state, VAN-3129, VAN-3152; `unreported`, its old name, reads the same
  set), and
  `SW#unproven` (done on a person's word, in a state proof moves on to
  another done state, and the proof it names has not certified it yet;
  an item that names no proof never is, VAN-3079), and `SW#freed` (not
  started, nobody holds or claims it, not stale, and everything it
  waited on is done or parked, or the day it starts has come: the work
  just became free to start, VAN-0007, VAN-3140). Letting go of an
  orphan, or finishing a run on it, answers with the calls that give it
  a turn. A move that closes an item answers with the items it
  freed (`frees SW-14, free to start now`), and each freed item shows on
  its owner's Desk, with no email. The outline counts each, with what
  it means; the facts no item has share one `none` clause. The query
  names each as `is: blocked` (and `-is: quiet`), `find` takes `fact`
  (`GET /items?fact=blocked`, and the roadmap's `fact=`), and the Work
  tab has a chip for each. Nobody sets them; move, label, or link
  the item and the fact follows.
- The Work tab narrows a kind with the item query (see Queries below),
  typed in its bar, and lists the saved queries as chips. A person who
  writes the workspace selects many cards and assigns, delegates, moves,
  or labels them at once: each card is its own call through the same
  gate, and a refusal stays with its card.
- `vantage_outline @me` is your person's own work across every
  workspace: what waits on them (a review, a question, a move a role of
  theirs makes, each with what it waits for, and each proposed record they
  accept or decline, with what it amends or supersedes and its link), what their agents work now
  under a live claim, what they own and is not done, what of theirs is
  overdue or due soon, and what they watch. Each list gives its total.
  Its second line is their load (see Load), a fact to read, never an
  item to work.
  Where the hub reads the estate's approvals inbox, it also lists the
  approvals that wait on them in other systems, each with the system
  and its link (VAN-5013), as the catalog last said them: the hub reads
  them again when the catalog says they changed. Only your person decides one, on the Desk
  or at its link: name it to them, never act on it.
  Over HTTP it is `GET /items?list=mine` (those under `elsewhere`);
  people read the same on their Desk, with the notices the hub sent them.
  A worker keeps it from the feed, so it can be a moment behind another's
  change, never behind your own: under your run header your read waits
  for what your run wrote.
- `vantage_read SW-12` is the item's card, then its body. The card names
  the moves open to you now. It lists the item's place among the others
  (VAN-5011): `parents`, the chain from the top down, each with its link;
  `parts`, a page of the items it is the parent of, each with its state,
  owner, forecast, workspace when it differs, and link, and which one sets
  its date; and `links`, every relation both ways (waits on and blocks,
  relates, duplicates and duplicated by, toward, came from and led to,
  decisions, boxes, views, proof), each with its link. A thing you may not
  see is counted, never named. Its parts are read a page at a time:
  `SW-12#parts`, `SW-12#notes`, `SW-12#history`, `SW-12#links`, `SW-12#files`.
  Each note names its id, which edits or retracts it
  (guide#notes-on-an-item).
  A parent's `SW-12#frontier` is where its plan stands (VAN-0007): the
  open parts under it, at any depth, and the open items they and it wait
  on (an unknown, most often), split three ways. An outcome still being
  charted has one before it has a part: the unknowns it waits on. Now: what can be decided or
  built now (not blocked, not stale, nobody holds it, and shaped), the
  one that frees the most first, each with how many it frees (the items
  it is the last open blocker of). Waits: what is blocked, with what it
  waits on. Not shaped yet: parts short of the approval their kind
  draws. Its head line counts each, and the work already held or stale.
  Nothing is stored: a link or a move changes it. The item's page shows
  the same, under its parts, and its owner answers an open unknown there
  in one move. An open outcome whose kind takes parts has Plan this on
  its owner's view of its page: it delegates the outcome to the owner's agents with a
  note to the next round to chart it (guide#unknowns). Until a run ends
  on it or it is taken back, the page says it waits for an agent instead.
  A stale item's card says what moved, each with its link (`stale:`),
  and `SW-12#footing` lists what its approval rests on and what moved
  since. Its owner, or an agent that writes its workspace, reads what
  moved and says it still holds with the `holds` action
  (`{"item": "SW-12", "holds": {"note": "why"}}`, or `POST
  /items/SW-12/holds`): each thing that moved is judged at the version it
  has now, and the queue offers it again. `change` judges only the thing
  of that name, and `version` only the version you read: a refusal says
  it moved again since. An item with nothing moved, or never approved,
  is refused. When it no longer holds, move it back to `shaping` with a
  note. A stale item cannot start: its move from a not-started state into
  work is refused until it holds again or goes back to be shaped. `SW-12#footing` shows, for each record and item above that
  changed, the text approved beside the text now.
- Whoever changes the ground says what it shakes (VAN-0007). A change
  that would make approved work stale asks its writer first: a record
  changed in substance, a record accepted on a spine seam beside one the
  work rests on, an accepted successor of a record it rests on, and an
  item given a new body above work approved under it. The write is
  refused with up to eight of the items, each with its link, the count,
  and the read that lists every one
  (`?rests-on: SHOP-2001 state: open`). Read each, then mark it in the
  header of the same write, `touches: { SW-12: holds, SW-14: reshape }`
  (on a record, an item, `vantage_decision_supersede`, or a `put`):
  `holds` when it still holds as approved, which judges only what your
  change moved; `reshape` to send it back to `shaping` with a note that
  names your change, or, where that move is not yours, a note for its
  owner. The answer says what each mark did. Name only the items the
  write shakes. Work in a workspace you do not write goes stale for its
  owner, as does work under a wording fix (`minor`), a ruling on a
  record's page, or a proposed revision; a person sees the list on the
  record's page before they accept it.
- An item's page shows the same: its parent chain in the breadcrumb, a
  Parts section with a bar of done of total, and a Links section. Its plan,
  `/w/<workspace>/work/SW-12/plan`, is the roadmap's timeline over
  `under: SW-12`; `look=path` opens its path.
- A new item is a `vantage_write` to the kind's list (`shop/work/shop-work`),
  written as `guide#writing-an-item` says: its top for any person, the
  worker's detail last.

  ```markdown
  ---
  title: Prices answer from a cache
  labels:
    area: api
  parent: SW-3
  ---
  Checkout reads prices from one cache, so it loads at once.

  ## Done when

  - The price list answers from the cache.
  - A price change shows within a minute.
  ```

- The bullets under an item's `## Done when` are its criteria (VAN-0007).
  They stay text in the body; a wrapped line joins its bullet, and a
  nested bullet is a detail of it. A criterion is met when someone ticks
  it with one piece of evidence: `{"item": "SW-12", "tick": {"criterion":
  2, "commit": "shop@4f2a9c1"}}`, or `check` (the check that showed it, a
  name or a link), `note` (how it was met), or `picture` (a picture of it
  attached to the item, by its file name). `criterion` is its place
  in the list or its words; `open: true` takes a tick back, with a note
  that says why. Over HTTP it is `POST /items/SW-12/ticks`. A tick names
  the line's words, so a reworded line is open again until it is ticked
  as it says now. The card says `criteria: 2 of 3 met (SW-12#criteria)`,
  and `SW-12#criteria` lists each with its evidence and day. A run's end
  whose `evidence` names a line with proof ticks it, with that proof as
  its check. Tick each as you meet it. A pass with one still open (a
  check's pass, or a move into done that is not proof's) needs a note
  that says why, and the history keeps which were open. The item's page
  and the Desk's check show each criterion with what met it, a picture
  beside its line, and the Desk's shipped work shows each line with its
  evidence; a person who writes the workspace ticks or opens one on the
  page.
- A line says how it is met (VAN-3128). A line with no mark is met by a
  commit: the change itself shows it. A line that starts `(live)` is met
  by a check against a running system: run the check yourself and tick
  it with `check`. A line that starts `(picture)` is met only by a
  picture of it (VAN-3135): take the picture, attach it, and tick the
  line with `picture` in the same call; any other evidence is refused,
  and the check waits until it has one (guide#pictures-as-proof). Every
  line is met by proof (VAN-3138). A person decides by answering, never
  by ticking: a judgment or a sign-off is a question on the item
  (`ask`), a step only a person can do is their task under the item
  (`task`, VAN-3139), an approval in the catalog is a wait on its run
  (`waits-on run:<catalog>#<id>`, guide#waiting-on-a-run), and a ruling
  on a record is a wait on the record (`waits-on SHOP-2001`,
  guide#waiting-on-a-record). A write that adds a line marked `(person)`
  is refused, and names all four.
- The hub finishes an item whose every line is met (VAN-3128). Once every
  criterion is ticked and a release carries every commit that names it,
  the hub makes the item's finish move: its report-done move, or the move
  that asks for the check. The check itself it makes only where proof
  makes it (guide#who-does-each-step). An item with no Done when is never
  finished this way.
- Work changes shape in one act each (VAN-0007), through `vantage_item`:
  - `{"item": "SW-12", "promote": {"criterion": 2}}` makes an open
    criterion a part: a new item under SW-12, the line's words its title,
    and the line leaves the list. `kind` picks the part's kind when SW-12's
    kind takes more than one.
  - `{"item": "SW-14", "demote": {}}` folds a part with no work of its own
    (not started, never run or held, nothing met, no proof, no parts) into
    its parent: its title becomes the parent's last criterion, and it is
    dropped.
  - `{"item": "SW-12", "split": {"into": [{"title": "Cache the list
    prices", "links": [{"rel": "decision", "target": "SHOP-2001"}]},
    {"title": "Cache the sale prices"}], "note": "why"}}` makes 2 to 10
    items of its kind under its parent. Each carries a `split` event that
    names SW-12 and the links of SW-12 it keeps (only links SW-12 holds;
    link others after), and a came-from link to it. SW-12 is dropped.
    Move its open parts first.
  - `{"item": "SW-15", "merge": {"into": "SW-12", "note": "why"}}` carries
    SW-15's notes and links over to SW-12 of the same kind, links SW-15 to
    it as `duplicates`, and closes it in the lifecycle's duplicate state, or
    its drop. Over REST it is `POST /api/v1/items/SW-15/merge` with
    `{"into": "SW-12", "note": "why"}`.

  Each closing move passes the gate. Where the lifecycle draws no parked
  state from an approved one, the item goes back to be shaped first, with
  the same note. Reshaped approved work is approved again: a piece starts
  where a new item of its kind starts, and a kept item that was approved
  goes back to be shaped. A proposal carries each as a change.

- A plan that worked is the template (VAN-0007). `{"item": "PLAN-4",
  "stamp": {"start": "2026-03-02", "title": "Open the south store"}}`
  starts a new plan like PLAN-4: PLAN-4 and every part under it, at any
  depth, as new work in the same kinds, each at its kind's first state.
  It copies titles, bodies with their Done when, labels, owners, scopes,
  and the waits-on links among those parts. It copies no history, notes,
  ticks, proof, holders, or state, and leaves a wait on anything outside
  the plan behind. `start` moves the plan's earliest date there, or `end`
  its latest, and every other date moves the same number of days; with
  neither, the dates stay. Every copied item links `came-from` the item
  it was copied from, so each step keeps a line of its earlier runs. The
  answer names the new keys, the first 20, and the read that lists the
  rest. Dropped parts stay behind; at most 200 items. `{"item": "PLAN-4",
  "starter": true}` lists it as a starter of its space: create's item
  form shows the space's starters, each opening its Start one like this.
  Each is a person who writes the space's act; the page has both.

- An item has one owner, who answers for it: they approve it, answer its
  questions, and are told when it waits for them or slips. In the text it is `owner:
  ada@example.com` (or `team:platform`, or `none`). It serves a scope from
  the scope tree, `scope: payments`; with none it serves its workspace's.
  A new item with no owner takes its scope's steward; in a person's own
  space with no steward, that person; `owner: none` keeps it ownerless. An item a tracker import brings
  into a person's own space names that person as its asker when the
  ticket names none, never the run that imported it. A scope the tree
  does not have is refused. `owner: steward` gives an item its scope's
  steward now; `owner: none | owner: steward` gives every ownerless item
  its own.
- A person is named by any address they are known by: each one their
  sign-in carried (email, preferred username, UPN), the one the scope
  tree names them by (or, when the catalog names a steward by its own
  key, the addresses their catalog entry lists in the fields the scope
  setting's `addresses` names, `email` and `emails` unless it says), and
  any an admin added. The hub shows a person by one of them, the one
  their account goes by: the UPN, else the preferred username when it is
  an address, else the email, so a mail alias never names them on a
  page or a record. A steward the tree names
  who has never signed in is a pending person: they own what serves
  their scope, go by the name their catalog entry gives (as does anyone
  whose sign-in gives no name), and their first sign-in makes it theirs. A steward that
  names a scope of the tree (a program's team) is that scope's steward.
- The title, the labels, the parent, the owner, the scope, and the body
  change with `vantage_patch`, like any text. The state, the holders, and the links
  are actions: `vantage_item` (through `vantage_tool`), several in one
  call, each landing alone:

  ```json
  {"actions": [{"item": "SW-12", "move": "doing"}, {"item": "SW-12", "hold": "me"},
               {"item": "SW-12", "note": "Cached behind the API."}]}
  ```

  A refused move names the moves open to you and what each needs.
  `link` takes `came-from`, `part-of`, `waits-on`, `toward` (a
  milestone or a goal), `relates` or `duplicates` (another item), from a risk
  `threatens` (an item or a milestone) or `became` (an item, or
  `incident:<id>` on the event desk), `box` or `view`
  (`workspace/document#id`), or `decision` (`SHOP-2001`). On a machine with a disk, `attach` takes the file's path.
- `place` puts an item in order among the items of its kind in its
  horizon: `{"item": "SW-12", "place": "first"}`, `"last"`, `{"before":
  "SW-9"}`, or `{"after": "SW-9"}`. It is an event on the item, and it
  needs the author role in the item's workspace. A place beside an item
  in another horizon is refused; over HTTP, a `put` with `labels.horizon`
  and `place` moves it there in one write. A horizon changed alone puts
  the item after the placed ones there. On the board a person drags a
  card, or uses its Up and Down buttons, which call the same put.
- A workspace has one board per kind, and its columns are the kind's
  lifecycle for everyone (VAN-3101); no display changes them. A board
  carries shared named views that everyone picks from: each sets a query,
  swimlanes, card fields, order, and density, and may fold states into
  named columns that together hold every state once. Read them with
  `GET /api/v1/workspaces/<ws>/boards/<KIND>`; an author of the workspace
  (also of a locked mirror) saves one with `PUT .../boards/<KIND>/views/<id>`
  and `{"name": "Waiting on people", "query": "is: waiting", "columns":
  [{"name": "Working", "states": ["doing", "review"]}, ...]}`, and removes it with
  `DELETE`. A link opens a view with `bv=<id>` (`bv=all` for the whole
  board) and the reader's own items with `mine=1`. To slice items for
  yourself, use a query, not a view. A view's column may carry its own
  `limit` across its states. A person who writes the workspace adds an
  item in place with a column's or a swimlane cell's plus: it is made with
  that cell's label, then moved to its state through the gate.
- `{"item": "SW-12", "watch": true}` watches the item for your person:
  they hear its questions, its answers, its due dates, a lapsed run, and
  a move its proof made, without holding it. `"watch": false` stops. A watch is an event on the
  item, like a hold, and anyone who may see the item may watch it. The
  card lists its `watchers`. Over HTTP it is `POST /items/SW-12/hold`
  with `{"watch": true}`, and `release` with the same to stop.
- `{"item": "SW-12", "snooze": "Tomorrow"}` takes the item off your
  person's own Desk and lists until one of its workspace's choices (by
  default `Later today`, `Tomorrow`, `Next week`) or a day
  (`"2026-12-20"`); `"snooze": false` brings it back now (VAN-3141).
  Snooze only when your person asks. It is theirs alone: the item, its
  history, and everyone else's view stay as they were. A question to
  them, a task or a move that waits on them, a mention, a stopped run, or
  the item going overdue brings it back early. An item they own whose
  open parts all wait on their start day snoozes itself until the first
  of those days. `vantage_outline @me` lists what is snoozed. Over HTTP
  it is `POST /items/SW-12/hold` with `{"snooze": "Tomorrow"}`, and
  `release` with `{"snooze": true}`.
- To name a person in a note, write `@ada@example.com` or
  `<@ada@example.com>`; a person who may read the workspace is told.
- People see an item when they can open its workspace, or when it names
  them: who asked, its owner, who holds it, the person whose agent it is
  delegated to, or a role a move out of its state waits for. Being named
  lets a person make the moves the lifecycle gives them. Its owner, the
  person whose agent it is delegated to, and a person a role on a move
  out of its state names may also work it: claim it, and finish the run.
  Nothing else.
