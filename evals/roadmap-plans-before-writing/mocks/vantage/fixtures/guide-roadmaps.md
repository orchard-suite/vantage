### Roadmaps

A roadmap is items of a kind built on the shipped roadmap item. Its
items are outcomes: they keep the horizons now, next, and later, and the
states their proof moves. The work under them is a kind built on
`agentic-work`, `part-of` the roadmap item it serves. Dated commitments
are milestones; there are no sprints or cycles on the base. A work item
that is approved but has no horizon and no milestone is in its kind's
backlog (`SW#backlog`), worked out by the hub, never a horizon:

```yaml
kind: { name: Platform roadmap, base: roadmap-item, parts: [shop/shop-work] }
views: []
```

Nobody makes or keeps a roadmap document (VAN-3068). A workspace that has
work has its roadmap from its first item: its Work tab opens on all its
work as a tree, every kind it defines, the items at the top with their parts, the
levels joined by `part-of`. It is the query `workspace: <slug> parent:
none`, so `GET /roadmap?query=workspace:shop parent:none` reads it, and
any other query (`saved: <slug>` too) reads as a roadmap the same way.
A department's workspace (one whose owner scope has scopes under it,
and that serves no program) opens on its whole scope instead, `scope: <dept> parent: none`: the
department's goals with every program's roadmap under them. Its Lineup
look is `scope: <steering scope> state: open sort: lineup`, where a drag
places an item in that scope's lineup (guide#steering-a-department). The
steering scope is the space's owner scope when it steers, else the
nearest steering scope above it, so a program's space under a steering
department shows the department's lineup too. A query that names its own
`scope:` keeps it. With no steering at or above the space, the look says
no lineup is set and who may set one. A
kind's definition is setup: its lifecycle, labels, and delivery
path are listed under the workspace's Settings and edited in its flow,
never shown as a roadmap among the documents. Every other roadmap is a
perspective: a saved query at `/queries/<slug>`, shown as a board or a
timeline, or a roadmap view with its own `query` in any page, deck, or
document.

- An item's outcome is its body. `horizon` is `now`, `next`, or `later`.
  `promised` is a date, set only for a real promise. `start` and `end` are
  the plan: when the work starts and ends, set from a person or from
  capacity the estate's rules state, never invented. An end before its
  start is refused. Who owes it holds it.
- A parent with parts has a span worked out from them, the earliest
  start to the latest end of every item under it. Its card and outline
  show it (`span: 2026-01-05 to 2026-03-20, from 3 parts`), and the
  timeline draws it as a bar over the parts. It is never the parent's own
  labels; set the dates on the parts.
- Nobody types its status. The hub moves it from its proof: its parts
  (items that are `part-of` it) and the items or boxes it names with a
  `proof` link. Shipped when every piece is done and every proof box is
  seen by a connector. Building means someone is on it (VAN-3136): a
  person holds it, a run's claim on it is live, or every line of its Done
  when is met and waits on its release. Landed work is progress, never a
  start. Whoever moves an item into building holds it while they work it,
  or, for an agent, its run claims it. When nobody is on it any more, the
  hub moves it back to where its work starts (its `work stops` move) and
  tells nobody: the run's end already told the owner. A part stands
  started as long as it began, so its parent reads it as under way. A box is proof
  only when it is bound to something a connector reads. Proof moves an
  item forward, never back (VAN-3130): a commit that names a shipped item
  links as follow-up proof, its release links too, and the item stays
  shipped. A person reopens it, with a note; work that is more than a fix
  gets its own item.
- A commit names its item in any common style (VAN-3059): `#SW-12`, a
  bare `SW-12`, a `Work: SW-12` trailer, a forge's closing words (`Fixes
  SW-12`, `Closes`, `Resolves`, `Implements`, any form and case), Jira's
  `SW-12 #done`, or Linear's `Part of SW-12`, in its subject, its body,
  the branch it came from, or its pull or merge request's title or body.
  Only a key whose code the hub knows counts, so `SHA-256` is never an
  item; a known code with no item is a warning on the run. Any key an
  item ever held names it. The
  hub links each commit to its item as proof, once, with the repository,
  the hash, and when it landed. A mention is progress: it puts the item
  under way only while someone holds it. A commit your session made
  claims the item for your run (VAN-5035), so your own commit starts it. A closing word says your
  part is done: the hub moves the item to the state its report-done move
  leads to (`reported`), as your finish call does. A commit never ships
  an item by itself.
- A commit says which lines of its item's Done when it meets, in a
  `Meets:` trailer (VAN-3128): `Meets: SW-12#1, SW-12#3`, each line by
  its place in the list, from 1. The hub ticks each with the commit as
  its evidence when it first links the commit. A place the list lacks,
  or a `(live)` or `(picture)` line, is a warning on the run, and stays
  open. A commit that meets no line says `Meets: none`.
- A release ships what was reported done. The `git` connector's
  `releases` says how a repository releases: a glob of the tags that are
  releases (`v*` unless it says otherwise), `false` for none, or
  `landing`, for a repository whose release is landing on its branch (a
  GitOps or docs repository that never cuts a tag). An entry in
  `repositories` gives one repository its own rule:
  `{"repository": "acme/deploy", "releases": "landing"}`; a plain
  `"acme/shop"` takes the connector's. With tags, the connector finds,
  for each commit that names an item, the first release that carries it;
  with `landing`, each such commit is its own release, named after the
  branch and cut when it landed. The hub links that release as proof
  (`release:<repository>@<tag>@<cut>@<sha>`, with the branch as the tag
  for `landing`, never named by hand). An item reported done ships once
  releases carry every commit naming it, placed on the day the last
  release was cut, or the last commit landed; an item still building
  stays building however many releases carry its commits. Its card says
  `2 commits landed, all released`.
- A kind may draw its delivery path (VAN-3059): a lifecycle state names
  the `evidence` that puts an item there, a list where any entry is
  enough: `{branch: main}` or `{branch: release/*}` (a branch that carries
  the commit), `{release: v*}` (a release whose tag matches; `**` takes
  any release the repository's own rule names, a landing too, as the
  bases do), `{deployment: production}`
  (a deployment to that environment, read from the catalog by an `orrery`
  connector with `deployments` set). `undeployed: true` on a branch or
  release entry applies it only to a repository with no deployments, so
  a library ships on its release. The hub walks an item forward from where
  it stands, through each evidence state whose evidence carries every
  commit naming it, and stops at a gate (an approval move). Send back
  returns it to building; evidence that carries every commit, one of them
  landed after the send back, moves it forward again on its own. The
  shipped templates are `delivery-expedited` (building, in delivery,
  shipped on a production deployment or, with no deploys, the release
  tag) and `delivery-gated` (building, in delivery, in test, validated by
  an approver, shipped on a `release/*` branch or production). A kind
  with no evidence anywhere ships on a release, as above. Pipelines
  never call the hub. People draw and change a kind's path at
  `/w/<workspace>/flow/<space>:<kind>`, which saves the kind's own document
  (VAN-3062); write the same YAML yourself.
- A move the hub makes from proof is placed when the proof landed, never
  when the hub noticed: a release found on a later run still ships the
  item on its release day, and flow measures from it.
- A commit that names no item (work landed before the item existed) is
  named by hand: `{"rel": "proof", "target":
  "commit:gitlab.com/acme/platform/shop@a1b2c3d"}`, the repository as
  host/owner/name and the hash, never a time. The hub never trusts the
  name: the git connector that reads the repository checks it on its next
  run (queued at once when the hub schedules it). A commit on the branch
  the connector reads is linked then, with the time the forge says it
  landed, and counts like one that names it: progress, never shipped by itself.
  A commit the forge does not have, or has only on another branch, comes
  back as a note on the item saying why. A repository no git connector
  reads is refused at once: connect it first.
- A landing whose release pipeline passed `release-damnit verify` is
  proof the hub checks itself (VAN-3070). Name the commit as a pipeline:
  `{"rel": "proof", "target": "pipeline:gitlab.com/acme/platform/shop@a1b2c3d"}`,
  never a run id or a time. On its next run the git connector checks the
  commit as above, then reads the commit's pipelines (GitHub Actions
  workflow runs, GitLab pipelines). In a green one it reads the logs of
  the jobs that succeeded, release jobs first, for the line verify prints
  when the landing proof holds (`release-damnit verify: <commit> landed
  by ... passed on tree ...`), naming that commit. Found, the commit and
  `verified:<repository>@<pipeline>@<at>@<sha>` are linked as proof. A
  verified pipeline is a piece of proof that is done, like a finished
  part, so an item whose named proof is all done ships, on the day the
  pipeline finished; its commits alone still never finish it. While a
  pipeline runs it is asked again on each run. A failed pipeline, a
  green one with no verify line for the commit, or a forge that hides
  pipelines comes back as a note. A GitHub App needs `actions: read`
  for it, and a GitLab token `read_api`.
- A ticket in another tracker that a connector reads is proof too:
  `{"rel": "proof", "target": "ticket:jira#OPS-12"}`. It counts as under
  way while the connector reports it open or cannot read it, and done
  once a read made after the link no longer reports it. A ticket is
  never a parent or a milestone.
- Done means done, for everyone (VAN-3079). Report an item done (`move`
  to `reported` with a note) and it is done on your word: it stands in
  Done, counts for flow, and takes no forecast. Proof it names certifies
  it: once every piece is done it moves on to `shipped`. Proof under way
  never undoes a report. An item that names no proof is done on your word
  for good. Work done before the hub knew of it may carry the day it was
  done: `"on": "2026-03-02"` beside the report-done move, no later than
  today; any other move with `on` is refused. The day is your word and
  never proof: the card's `proof:` line and the Work list row say `done on
  2026-03-02, attested`, and the day goes once proof moves it on.
- Every done item carries a grade, set by the move that made it done:
  `proven` (the hub moved it on proof a machine read), `approved` (a
  person made it done through an approval move, so someone else checked
  it), or `attested` (a person or an agent made it done on their own
  word, or a tracker closed its ticket). A parent made done by its parts
  is only as sure as its least sure part, and rises when they do. Nobody
  picks a grade: the kind's lifecycle says who may make each move into
  done. The card's `state:` line says it (`reported (Reported done, done,
  attested, awaits proof, since 2026-11-24)`), and so do rows, the
  roadmap, and the history.
- Link what the plan changes on the picture: `adds`, `changes`, or
  `retires` with `workspace/document#box-id`. The viewer draws a box still
  to be added as a dashed ghost and one still to be retired hatched, and a
  switch shows the system today or after a horizon. A save that deletes a
  box an item still `adds`, `changes`, or names warns with each such item;
  the item's links mark the box `(box deleted)`. An `unlink` takes it away
  whether or not the box still exists.
- People see a kind's items on its document as a roadmap in lanes, a
  timeline, or a path (see Roadmap view), and on the workspace's Work tab,
  `/w/<workspace>?tab=work&kind=PLAN`, as the same roadmap or a list.
- Read a roadmap as rows: `vantage_outline PLAN#now` (a state, a class, or
  a label choice narrows it). Move one item's horizon with a patch of
  `horizon: now`, and its order inside the horizon with `place`.
- The timeline draws an item with a start and an end as a bar, a parent
  as a bar over its parts' span, an item with one date as a point, and
  each milestone its items link toward as a marker at its date.
- A roadmap kept in Markdown comes in with `vantage_work_import`, reader
  `markdown`: a table with an outcome column, or bullets under Now, Next,
  and Later. On a machine with a disk give `file`. Running it again makes
  nothing twice. A team's tickets come in the same way; see Moving in from
  another tracker.
- An item that cannot start before another says so with a `waits-on`
  link to it. The build order is these links, never prose. The item is
  blocked, and out of the queue, until the one it waits on is done or
  parked.
- Work that waits on another team that keeps another tracker waits on
  its ticket: `{"rel": "waits-on", "target": "ticket:jira#OPS-12"}`, a
  connector in the item's workspace (or `ticket:ops/jira#OPS-12` for
  another workspace's). The `youtrack`, `github`, and `jira` connectors
  read only the tickets items wait on or are proven by. A ticket is
  closed once a read made after the link no longer reports it; until
  then, open or not read yet, the item waits and is not in the queue.
  A ticket the tracker will not show (not found, its project archived,
  or the connector's user without access) is never closed: the
  connector reports it unreadable, the wait stays held, and the item's
  card (`unreadable`) and the program's waits name it, "waits on
  OPS-12, which the connector cannot read". Restore the access, or
  unlink the ticket once the work is truly done.
- Work that waits on a run in the catalog, such as an approval or an
  apply, waits on the run: `run:<catalog>#<id>` (Waiting on a run).
- A milestone is a dated point items gather to, a kind built on the
  shipped milestone:

  ```yaml
  kind: { name: Platform milestones, base: milestone }
  views: []
  ```

  Its `date` label is when it is due; its body says what must be true by
  then. An item of any kind, in any workspace, links `toward` it; `toward`
  at an item that is not a milestone is refused. It follows the roadmap
  lifecycle and ships when every item toward it has shipped. Its card and
  outline roll up what links toward it: counts by class, the items at
  risk, and `on track`, `at risk`, or `done`. An item is at risk when it
  is not done and it ends after the milestone's date, has no end, or
  waits on an item that ends after it. A milestone with no date is at
  risk, and so is one whose forecast's 85th percentile passes its date
  (see Forecasts).
- A kind's outline says which kinds take it as a part (`part of: PLAN`),
  so a planner in one program climbs to the roadmap above it.
- A page names an item with `[[item:PLAN-3]]`; readers who may see the item
  see its live state there. A bare `PLAN-3` in a page, an item's body or
  note, a record, a status edition, a deck, or a box's words links to the
  item for each reader who may see it, and stays plain for anyone else.
