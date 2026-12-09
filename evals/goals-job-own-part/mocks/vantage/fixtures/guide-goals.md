### Goals

A team keeps its goals for a year in a kind built on the shipped `goal`
(VAN-3085), and so does a person, in their personal workspace:

```yaml
kind: { name: Platform goals, base: goal }
views: []
```

**Three shapes** (VAN-3108). Where a goal lives decides who reads it and
what it rolls up into; its owner decides whose review it counts for.

- **Department goal**: in a team workspace's goal kind, owned by the
  department head, linked `part-of` a parent goal with a `share`. A
  manager's department goals are also their review goals.
- **Personal goal**: in a goal kind in the person's own personal
  workspace. It has no parent and never rolls up. A development goal
  goes here, never into a department's kind.
- **Contributor goal**: a personal goal linked `part-of` a department
  goal, which it rolls up into by its link's share.

**Who reads them.** A personal workspace is its owner's alone, with one
exception: a person's manager (the catalog's person to manager link)
reads the goals in it, and nothing else there: not the journal, the
pages, or any other item. The manager reads only: a note, a measure, a
move, an edit, a link, a watch, or an attestation from them is refused.
A reader of a parent goal sees each child's key, title, state, share,
and progress, even a child they may not open; its body, notes, measures,
and files stay with the child's own readers.

- A goal is not work: it takes no lane and no forecast. Its labels:
  `year`, or a period with `start` and `end`; `weight`, its owner's
  review weight, in percent (0 to 100); `category`, a review system's
  category; `baseline`,
  `target`, and `unit`; `due`, or a `quarter` (Q1 to Q4) whose last day
  in its `year` is its due date; `measure`, `manual` or `source`;
  `reads`, the fact a source measure reads; `current`, the value it
  stands at; `own`, on a goal with children, its owner's own work's
  share beside them (0 to 100); and `attested`, the points its owner
  vouches for. Its owner is a person or a team, like any item's.
- Its lifecycle: `draft`, `active`, `achieved`, `missed`, and `dropped`.
  A move to achieved, missed, or dropped carries a note.
- A goal's progress has two parts (VAN-3105). **Attributed** is what the
  record supports. **Attested** is what its owner adds on top. The total
  is the two added, held at the target, so a goal at 65% attributed with
  15 points attested stands at 80%, and new work moves it past that.
- Only a measure sets `current`; a patch of `labels.current` is refused.
  Measure with a note that says why it moved, naming the evidence:

  ```json
  {"actions": [{"item": "GOAL-3", "measure": 42, "note": "Two teams moved over."}]}
  ```

  Over HTTP it is `POST /items/GOAL-3/measure` with `{"value": 42,
  "note": "..."}`. `vantage_read GOAL-3#measure` lists the measures,
  newest first, each with who set it or the source it came from, and why;
  `GET /items/GOAL-3/measure` answers the same rows.
- **Only the goal's owner attests, by their own hand.** An attestation is
  points of the way to the target (-100 to 100; a negative takes some
  back) and a note naming the work it covers: `POST /items/GOAL-3/attest`
  with `{"points": 15, "note": "The two vendors closed by phone."}`, or
  the Attest field on the goal's page. Only an attestation sets
  `attested`; a patch of it is refused. **An agent or a job never
  attests**: a call made by an agent, a routine or delegation run, an
  app, or an automation token is refused, and so is anyone who does not
  own the goal. An agent measures instead, with the evidence in its note.
  A job that measures from evidence (a person's journal, meetings,
  decisions) reads the goal's attestations first (`GOAL-3#measure`) and
  never counts again the work one names; work none names adds to the
  attributed part.
- A source measure names a counted fact of a connector in its own
  workspace: `measure: source` and `reads: catalog:svc-orders#open_incidents`,
  the entity as a bound box names it, then `#` and the fact. A fact that
  is a number, or a list, which counts as its length, is read after each
  run of the connector, and when `reads` is set; a value that changed is
  a measure by the hub that names where it came from. A manual measure
  on such a goal is refused.
- A goal links up to a goal in any workspace you may read, with
  `parent: DEPT-4` in its text or a `part-of` link: a person's goal to a
  department goal, a lead's to their head's. Any goal kind may be a part
  of any goal kind; a goal under one of its own children is refused.
- A goal may serve several goals, each with its share of that parent,
  0 to 100 (VAN-3104). Link each parent with a `share`; a new parent is
  added beside the ones the goal has, and linking a parent again with
  another share changes it:
  `{"item": "TEAM-4", "link": {"rel": "part-of", "target": "DEPT-2", "share": 25}}`.
  Its first parent is its place in the tree (`parent`, and where the
  goals view nests it). **Share alone rolls a goal up** (VAN-3108): a
  parent counts each child at its link's share; with no share on any
  child, each counts the same. A child's `weight` never enters a rollup.
  The shares under one parent are the siblings that should sum to 100.
  The card names each parent with its share. Work keeps one parent, and
  a share anywhere but a goal's link up to a goal is refused.
- **`weight` is the owner's review weight.** One owner's goals for one
  year, across every workspace, dropped ones left out, should sum to
  100. The card says when they do not, with the total. To change how
  much a goal counts toward its parent, set its link's `share`, never
  its `weight`.
- Work links `toward` a goal, as it does a milestone:
  `{"item": "PLAN-12", "link": {"rel": "toward", "target": "GOAL-3"}}`.
  `vantage_read GOAL-3#toward` lists what works toward it.
- The card's `goal:` line is worked out on each read: the total, then
  each part, `80% (65% attributed by measure, 15% attested)`. On a goal
  with no children, the attributed part is the measure's share of the
  way from baseline to target, or with no measure the share of the
  items toward it that are done. **A manager's goals are their
  department's goals**: on a parent, the owner's own work counts as one
  more child, at the goal's `own` share (the same as each child when no
  shares are set), measured by the goal's own measure, or the work
  toward it; so a measure on a goal with children sets only that part,
  and the rollup never stops at it. A parent nobody owns and nothing
  measures directly is its children alone. A parent rolls up each part
  on its own: each child's attributed part toward its attributed part,
  each child's attested part toward its attested part, at its link's
  share; its owner's attestations go on top of the whole. A child or the
  owner's work nothing measures yet adds nothing and keeps its share;
  once any share is set, one with none counts for nothing. The line
  names the measure, the attestations, the owner's own work beside the
  children, the items toward it, and says so when the shares under one
  parent (its owner's `own` share among them) or the owner's review
  weights for the year do not sum to 100. Weights that sum to 100 never
  warn. Goals with no weight are one fact, said once where the sum is:
  `2 goals have no weight` in the header of a person's goals, `1 goal
  under GOAL-3 has no weight` on GOAL-3's line. A list of goals says
  each sum once, never again on every goal's line. A share or a weight
  that misses is never refused.
- `vantage_read GOAL-3#measure` opens with both parts now and their
  history (attributed + attested at each change in the goal's tree, on
  today's tree and shares), then lists each measure and attestation,
  newest first, with who made it and the work it names.
- `vantage_outline GOAL#2027` lists one kind's goals for a year: those
  whose `year` is 2027 or whose period reaches into it.
  `vantage_outline <workspace>#goals:2027` reads every goal of the
  workspace for that year, whatever its kind, nested under their
  first parents, each with its state, weight, owner, the goals it is
  part of with their shares, and its progress (`<workspace>#goals` is this year).
  It names the other years to read: each year the workspace holds goals
  in, and this year and next.
  People read the same at `/w/<workspace>/goals?year=2027`, the space's
  Goals line in the Spaces panel, and its Room shows the year's goals
  with their progress; over HTTP, `GET /workspaces/<workspace>/goals?year=2027`.
- **My goals.** On a personal workspace the same view is its owner's
  goals for the year, in every workspace (VAN-3108), in two groups:
  Department (goals in team workspaces) and Personal (goals in their own
  personal workspace). Each row has its review weight and its progress;
  the view sums the weights and says when they miss 100, names the
  months of the reviews, and folds dropped goals away
  (`?dropped=1` shows them). It is the personal workspace's Goals page,
  its Spaces panel line, and its Room; the answer's `person` block over
  HTTP, and `~#goals:2027` in the text space. A manager reads each
  direct report's at the report's personal workspace
  (`/w/<report>/goals`, `<report>#goals:2027`), read only, and their own
  page lists their reports. A goal the reader may not open is counted.
- **A goal kind's `goals:` block** tailors three things, each with a
  default when absent:

  ```yaml
  kind:
    name: Department goals
    base: goal
    goals:
      categories: [Growth, Delivery, People]   # any category when absent
      contributors: true                       # personal goals may link part-of; true when absent
      reviews: { mid: 6, end: 12 }             # review months; 6 and 12 when absent
  ```

  A goal whose `category` is not in the list is flagged on its card,
  never refused. `contributors: false` refuses a personal goal's
  `part-of` link to the kind's goals. The My goals page and the goals
  job read `reviews`. Only a kind built on `goal` takes the block.
- **A goal in the wrong kind** (a personal goal kept in a department's
  kind, or a copy an import made) moves by being made again in the right
  kind, linked as it was. Then the old one is dropped and discarded with
  `to` naming the new (guide#discarding-an-item), so the My goals page,
  the rollups, and the counts show it once. A copy that children still
  link `part-of` is refused until they link the new goal.
- `base: goal` in a query finds every goal you may read, whatever its
  kind: `vantage_outline {"address": "?base: goal owner: me
  label: year=2026"}` for a person's, `?base: goal workspace: <slug>
  label: year=2026` for a workspace's (guide#queries). Every view draws a
  goal as one bar in two shades, attributed then attested: its page, the
  goals view, and the Room. A goal's page also charts both parts over
  time, lists its owner's attestations with the work each names, offers
  a field to measure it and, to its owner alone, a field to attest, and
  shows its children and its owner's own work by share, and what works
  toward it.
- A note may name where it came from: `{"item": "GOAL-3", "note":
  "...", "from": "https://..."}` (over HTTP, `from` beside `text`). The
  notes show the newest note from each place; the history keeps them
  all.
- A journal day kept in the hub notes each goal it names by key, as the
  person who wrote the day: the lines that name the goal, and a link to
  the day. A save that leaves those lines as they were notes nothing; one
  that changes them notes again, and the goal shows the newest. A goal
  the writer may not note is passed over. This is how a year of progress
  stands behind a goal at review time: read `GOAL-3#notes` and
  `GOAL-3#measure`.

**Keeping a person's goals.** An assistant keeps them with these calls
alone, as the person it acts for. Each `vantage_item` call goes through
`vantage_tool` (`{"tool": "vantage_item", "arguments": {"actions": [...]}}`).

| Job | Call |
|---|---|
| Find their goals | `vantage_outline {"address": "~#goals:2026"}`, every goal they own in every workspace; or `?base: goal owner: me label: year=2026` (another person: `owner: ada@example.com`) |
| The goals above one | `vantage_read {"addresses": ["GOAL-3"]}`: its card's `parents` is the chain to the top, across workspaces, each with its link |
| A workspace's year | `vantage_outline {"address": "<workspace>#goals:2026"}` |
| Agree a draft | `{"item": "GOAL-3", "move": "active"}` |
| Measure | `{"item": "GOAL-3", "measure": 42, "note": "Two teams moved over."}` |
| Note from a place | `{"item": "GOAL-3", "note": "Agreed at the one to one.", "from": "https://..."}` |
| Attach evidence | `{"item": "GOAL-3", "attach": {"name": "deploys.csv", "data": "<base64>", "contentType": "text/csv"}}`; on a machine with a disk, `{"file": "/path/deploys.csv"}` in place of name and data. A link is a note with `from` |
| Link work to it | `{"item": "PLAN-12", "link": {"rel": "toward", "target": "GOAL-3"}}` |
| Write the review | `vantage_read {"addresses": ["GOAL-3#measure", "GOAL-3#notes", "GOAL-3#toward", "GOAL-3#files"]}`, then save the review as a note on the goal |
| Close the year | `{"item": "GOAL-3", "move": "achieved", "note": "..."}`, or `missed` or `dropped`, each with its note; a draft only drops |
| Start next year | `vantage_write` to the kind's list, a draft under its parent: |

```markdown
---
title: Deploy on demand
owner: ada@example.com
labels:
  year: 2027
  weight: 40
  baseline: 6
  target: 10
  unit: deploys a week
parent: DEPT-9
---

Why this goal, and how it will be measured.
```

A new goal starts in `draft`; `parent:` is the `part-of` link, to a goal
in any workspace you may read. A department goal goes to its team's
kind; a personal goal to the kind in the person's own workspace, with
no `parent:` unless it contributes to a department goal. `weight` is the
person's review weight; a share of the parent goes on the link.
