---
name: roadmap
description: "Plan a roadmap in Vantage at your level and those around it: epics, sizes, order, parts. Use to plan or order work, check its health (--review), map this conversation's work (here), or say what must finish before an item (path)."
argument-hint: "[here | path <item> | --review | --chart <item>] [type or program]"
---

# Roadmap

A roadmap is items of a type built on the hub's roadmap item, in a
space. Read `guide#roadmaps` and `guide#working-with-items` once per
session: they hold the text form, the labels, and the links. Vantage is
the ledger. There is no local copy to sync and no tracker to write.

Five modes, never mixed in one pass:

- **Plan** (`/roadmap`, the default): shape what the roadmap should say,
  show it, and write it once the person says yes.
- **Chart** (`/roadmap --chart <item>`): map an epic too big for one
  session before anyone plans its parts (step 9). It also answers a
  card whose `for the next run:` note says to plan the item.
- **Review** (`/roadmap --review`): read only. Report what is unhealthy and
  write nothing.
- **Here** (`/roadmap here`): the roadmap of the work this conversation
  touched, with what blocks it and what it blocks: the hub's flow
  picture, shown in the reply and live at its link (step 10). Run it at
  any moment, as often as you like.
- **Path** (`/roadmap path <item>`): read only. Every step that must
  finish before one item is done, across programs, in order, with its
  lanes (step 11). Use it whenever someone asks what stands before an
  item, how to get it done, or when it lands.

An agent that runs a program for its owner under a standing delegation,
started by an event, keeps its plan true with the `vantage-program`
skill instead: it replans by proposal from `program/<scope>#since`.

## 1. Read the estate's rules

Read the file named by `VANTAGE_ROADMAP_CONFIG`, else
`~/.config/vantage/roadmap.md`. Where it has a rule, it wins over this
skill: how work is owned, which levels exist, the sizing calibration, who
delivers and how much they can carry, and dates nothing may start before.
A fictional example ships beside this skill as `roadmap.example.md`. With
no file, use this skill alone.

## 2. Find where you stand

1. `sh "${CLAUDE_PLUGIN_ROOT}/scripts/pointer.sh"` names the hub, the
   space, and what `vantage.yaml` holds. `roadmap:` is this
   repository's roadmap type, `work:` its work type.
1. **Read what is in flight before you shape anything** (VAN-5023). The
   session hook names each claimed item of those types and the records it
   follows; with no hook line, `vantage_outline "?type: <KIND> state: open
   -holder: none"`. Read the Decision of every record a claimed item
   follows. A plan that touches the same ground builds on that direction,
   or names where it departs and asks the run that holds it.
2. `vantage_outline <KIND>` lists the type: its labels, its items, the
   types it takes as parts (`parts may be`), and the types that take it as
   a part (`part of`). That is the ladder:
   - **Up**: each type in `part of` is the roadmap above. Outline it, and
     read its type document's `description`: it states who may add an
     item there and from what (a decision record, a portfolio review).
     Follow that rule.
   - **Down**: each type in `parts may be` is a level below, often in
     another program's space.
3. An argument names a type or a program: start there instead. In a
   repository that only holds a suite's or a platform's documents, the
   pointer's `roadmap:` is the top of the ladder.
4. No `roadmap:` and no argument: say what is missing and offer to make
   the type (step 6). Never guess a type from a repository's name.

A level you cannot see (no grant to its space) is normal. Say which,
and plan around it.

## 3. Read before you plan

- Read the level you plan at as rows: `vantage_outline KIND` and
  `KIND#now`, `KIND#next`, `KIND#later`. Read an item's card only when you
  will change it or need its parts.
- Read the level above for the items this program is a part of, or should
  be, and the level below for the parts of the items you will touch.
- Read the conversation and anything the person gave you (notes, a
  strategy, a stale list). Never ask again for what is already there.
- Search before you make anything: `vantage_find` the epic's key words
  `in:` the type. Running the skill twice must never make an item twice.
- When the work repeats a plan that ran before (a store install, an
  onboarding, a month-end close), start from it instead of shaping anew:
  one `vantage_item` action, `{"item": "PLAN-4", "stamp": {"start":
  "2026-03-02"}}`, with the anchor date the person gave
  (`guide#working-with-items`). Then shape only what differs. Mark a plan
  that should be reused `starter: true` when the person asks.

## 4. Shape the plan

Each step is a proposal the person can change, never a silent choice.

1. **Place each item at its level, in its owner's type.** A suite or
   platform item says what the suite owes and who owes it. A program item
   says what the program delivers. Work items are what an agent picks up.
   Apply the estate's ownership rules first when it has them.
2. **Give every item an epic.** The body says what done looks like, in
   words a person outside the team could check: what they see, count, or
   can now do. When an item has none, ask until it does, or cut it: What
   does done look like? Who notices when it lands? What breaks if it
   never does? Write it as a `## Done when` list: on an agentic work
   type, approval into ready needs one, a `size`, and everything the
   item waits on answered (VAN-0007). Write the whole item as
   `guide#writing-an-item` says, read once a session, with its title as
   `guide#writing-a-title` says (a newcomer reads it once and knows what
   is true when it is done): an opening that
   says what changes and for whom, why, then Done when in plain lines
   with each exact check nested under its line. Each line is one its
   builder can prove by working, never by waiting for days or for people
   (`guide#prove-it-now`).
3. **Argue against the plan.** Reread it as a contrarian. Merge near
   duplicates. Cut scope the epic does not need. Name an item larger
   than its epic. Flag one that boils the ocean. An item is
   something the person would name on a roadmap (VAN-3186): fold a
   leftover Done when line, a check to run later, a thing someone
   noticed, or a small fix back into the item it belongs to, as a line
   or a note. A roadmap of many small items is a list of chores the
   person must sort.
4. **Size the leaves.** A size is a band of agent time on the agent path
   (VAN-3174): `XS` under 5 minutes, `S` 5 to 15, `M` 15 to 45, `L` 45
   minutes to 2 hours, `XL` 2 to 6 hours, without waits. Read
   `<WORKKIND>#sizes` first: what each size took here, and how many of
   its items landed in their band. Estimate each leaf from those times,
   never from a guess, in agent minutes,
   and send the number as its size (`size: 40`); the hub sets the band.
   Quote agent clock time, never human days or weeks (VAN-3124). Work
   people do by hand is sized by its owner, never on these bands. A
   parent's size is its parts', so a parent with parts carries none.
5. **Split work over six hours.** It is no size, and the hub refuses
   it. Propose its parts, in the type below, as rows of the table you
   show, each with its estimate. Propose them even while its epic is
   still a question: a draft the person corrects shows what the size
   means. Two exceptions: it already has parts in another program's
   type, or the level is a register of whole commitments by its own
   rule.
6. **Order it.** A `waits-on` link says an item cannot start before
   another. The horizon says when, and the hub works it out from plans
   (`guide#plans`): work in a running plan is `now`, in a draft plan
   `next`, and in no plan `later`; an epic is as near as its nearest
   open work. Nobody types it. Work comes nearer only in a plan, which
   a person names, and only a person runs one. A new item lands in the
   backlog; one filed for a cost seen in use takes `priority: high`
   (ORC-0072). Inside `now` and `next`,
   put the items in the order they should be worked with `place`
   (`{"item": "PLAN-4", "place": "first"}`, then `{"after": "PLAN-4"}` for
   each one after it); every list, board, and outline shows that order.
   What is next is the hub's lineup: read it at
   `program/<scope>#next` (`guide#the-one-order`), never work it out.
   A place never contradicts a `waits-on`. Detail follows the horizon:
   `now` gets parts down to work items, `next` gets parts where they are
   settled, `later` stays one item.
7. **Dates only from people.** `promised` is set only when someone
   promised it. `start` and `end` are the plan, set only from what a
   person said or from the hours an owner states (`hours` at `steering`,
   `guide#steering-a-department`), laid along the order and the
   `waits-on` links. Never
   invent one, and never fill dates to make a timeline look whole. Set
   them on the leaves: a parent's span is worked out from its parts. When
   the estate's rules name a date nothing may start before, nothing in the
   plan may start earlier, and that date is a floor, never a value to copy
   onto everything. The roadmap type's outline says how each owner that
   stated hours stands (`hours in now:`): say which one is over, and
   never add it up yourself. With no such line, say that capacity was
   not checked, and set no `start` or
   `end` a person did not give.
8. **Phases are milestones.** Where a set of items must land together by
   a date, propose a milestone: its `date`, and a body saying what must be
   true by then. Link each item `toward` it, from any type or program. Its
   card says on track or at risk, and which items put it at risk; its
   forecast says when it will land (`PLANM-2#forecast`, with the critical
   path and each item's slack). Never copy a forecast into `start` or
   `end`: it is the hub's reading, not a plan. A
   milestone's date comes from a person, like every date. A program with
   no milestone type gets one in its space (step 6).
9. **Tie it to the picture and the record.** Link the decision an item
   came from (`decision`), the boxes it `adds`, `changes`, or `retires`,
   and its proof once work exists. A suite item becomes `part-of` nothing;
   a program item is `part-of` the suite item it serves.
10. **Point the work at its goal.** Where the space keeps goals (a
   type built on `goal`, `guide#goals`), link each epic `toward` the
   goal it serves, so the goal shows what works toward it. Read the year
   with `vantage_outline GOAL#2027`. A goal sits under its parent goal in
   another space with `part-of`. A goal that serves several parents
   links each with its `share` of that parent; the shares under one
   parent should sum to 100. Measure a goal only with the `measure`
   action and a note that names the evidence; never patch `current`.
   A goal's progress has two parts (VAN-3105): attributed, from the
   record, and attested, points its owner vouches for. **Never attest:**
   only the goal's owner attests, by hand, and the hub refuses an agent
   or a job. Read `GOAL-3#measure` first and never measure again work an
   attestation names. On a goal with children, a measure sets only its
   owner's own part, beside the children.

## 5. Show it, then write it

Show the whole change as one table before writing anything:

| Item | Level | Change | Plan | Place | Start to end | Size | Waits on | Part of | Toward |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |

A cell with nothing to say holds `none`, never a dash.

Then the items that still need an answer from the person, and why: only
a ruling against a record, a choice between two answers that are each the
best, or a fact only they hold (VAN-3186). Where an item goes, which
epic it serves, and who owns it are your picks, shown in the table.
Write only after the person says yes, and only what they agreed to. In a conversation your person opened, their word to build a feature is their word to file its item, and you file it (guide#what-work-needs-an-item); file, promote, or split any other work item only when they tell you to. When you work by yourself (a run that was handed its work, a building job, a background run, a delegation), the hub refuses it, so write a note on the item you serve, raise a Start card on it for work it cannot go on without that another job owes (guide#start-cards), or write one proposal (VAN-3201).

- A new item: `vantage_write` to the type's list (`shop/work/plan`), with `title` (one
  plain sentence, at most 100 characters: the first line of the body, said short,
  `guide#writing-a-title`),
  `labels`, `parent` (the item it is part of), and the epic as its
  body. Set every label the type declares and every tag its space keeps
  that fits, by its hint (`<type>#labels`). Name a parent only when the
  item is a piece of that parent's change, so finishing it moves the
  parent toward done. A concern that cuts across work (performance,
  security, cost) is a tag (`tags: [performance]`, guide#tags), never a
  label or a parent kept open to file work under. Many items at once, where `vantage_checkout` is among your tools: check out the list
  and write files under `work/<space>/<kind>/`, then `vantage_sync`.
- A change: `vantage_patch` the title, a label, or the body.
- A change of shape, in one act each (`guide#working-with-items`): a
  criterion that is really work becomes a part (`promote`), a part with
  no work of its own goes back to its parent's Done when (`demote`), an
  item too big splits into pieces that keep the links you pick
  (`split`), and near duplicates merge (`merge`). Never remake an item
  by hand and drop the old one: that loses its history and its links.
  A new body above approved parts makes each part stale. Mark each in
  the header, `touches: { SW-12: holds }` when it still holds, or
  `reshape` to send it back to be shaped. Read each part first.
- Links, holders, a place, and a drop: `vantage_item` actions, many in
  one call (`waits-on`, `part-of`, `toward`, `decision`, `proof`, `adds`,
  and `place`).
- Never set a state proof moves. A roadmap item starts and ships by its
  proof, but a commit never says the work is finished: the one that
  finishes it says `Fixes <key>`, or its builder reports it done, and
  then a release ships it. With no machine proof, report it done with a
  note naming what proves it: it is done on that word, graded attested
  (VAN-3079), and `#unproven` lists it while proof it names has not
  certified it.
- Never drop, remove, or reword an item the person did not name in this
  conversation. A divergence you found is reported, not fixed.

## 6. A program with no roadmap type

Make one in the program's space (a program with no space gets one
first, `vantage_workspaces`): a document with a `kind` block, `base:
roadmap-item`, and the label `size` (the base brings `promised`, `start`, and
`end`; the horizon is worked out from plans). Add its work type to `parts` when it has one; a program with no work
type makes one on `base: agentic-work` (VAN-3071), and names it by its
address as `work:` in `vantage.yaml`. Both take the space's code: a type
has no prefix of its own (VAN-3144). A
work type already in use on `work-item` moves onto the base in one save
with a `kind.restate` map from its old states (`guide#kinds-and-items`);
that move is its owner's, never yours unasked. Add the new type's
address to the `parts` of the type above it, so the ladder holds both ways. Write
`roadmap:` into the repository's `vantage.yaml`, by its address.

A program that needs a milestone and has no milestone type gets one in
its space the same way: a document with a `kind` block, `base:
milestone`, and a prefix that is the program's registry prefix plus `M`.

## 7. Review

`/roadmap --review` reads the ladder from where you stand and reports, as
one table per level. Start each level from its program read,
`vantage_outline program/<scope>` (`guide#running-a-program`): it holds
the milestones at risk, the critical path, the waits, overdue and aging
work, and open insights below, and names the read for each part.

- items with no epic, or an epic no one outside could check;
- `now` items with no size;
- open items past one run (`program/<scope>#overruns`), and sizes whose
  items run past their band (`<WORKKIND>#sizes`, a `size-overrun`
  insight), each with the split or the resize that would fix it;
- a `waits-on` that loops, or points at something dropped or shipped late;
- a `now` item waiting on a `later` one, or placed before an item it
  waits on;
- a milestone at risk, with the items that put it there, and one whose
  forecast's 85th percentile passes its date, with its critical path
  (`<KIND>#critical-path`);
- items no proof has moved in a long time while `now`;
- on the work type below: its `#backlog` (approved, in no plan, with no
  go and no milestone), `#stale` (something its approval rests on moved since:
  its owner says it still holds with the `holds` action, or sends it
  back to be shaped),
  `#quiet` (no event in a long time), and `#blocked` items, each with
  the one change that would move it;
- each `now` epic's `#frontier`: what under it can be worked now,
  what waits and on what, and the parts not shaped yet; an epic
  whose frontier is empty and not done is stuck;
- `#orphan` items on each level: their commits all shipped, and
  nothing names whose turn it is, so nothing will move them; each needs
  its owner to report it done or write what is left as lines of its
  Done when; and `#closing`, how long released work took to close;
- open insights on the scope (`<insight kind>#open`), most severe first,
  and what each would change in the plan;
- items with no decision where the level's rule needs one;
- accepted decision records in the program's registry that owe work and
  that no item links (`decision`), newest first: the work a decision
  promised and nobody filed;
- items in `doing` that no one holds, and work in the repository's recent
  commits that names no item;
- program items that serve nothing above, and suite items with no parts in
  the program that owes them.

End with what you would change, as a plan the person can say yes to.
When you run the program under a delegation, that plan is a proposal:
see `vantage-program`.

## 8. Report

What changed, level by level: made, changed, linked, left alone, and what
still needs the person. Give the board's link, the `board:` line of the
type's outline. Say plainly
whether running the skill again would change anything.

## 9. Chart a foggy epic

An epic nobody can break into parts yet is charted first, never
built on a guess (VAN-0007). Its owner may hand it to you with Shape this
on its page; the card then says so for the next run.

1. Read the epic, its links, and `<ITEM>#frontier`.
2. **Name the destination.** Make sure the body says what done looks
   like, as a `## Done when` list. When it does not, write the draft
   and say so.
3. **Write what you can state.** Each question the design cannot answer
   yet goes into the body under `## Unknowns`, one line each: the
   question, and who must answer it. A space keeps no Unknowns list
   (VAN-3201): an unknown lives in the normal work or to-do of whoever
   answers it.
4. **Write the rest down.** What nobody can state as a question yet goes
   into the body under `## Not yet known`, in plain words.
5. **Build nothing, and file no parts** the unknowns would change. A part
   that is clear now, and stays clear whatever the answers, may be filed,
   and so may the task or work each unknown becomes, with the epic
   `waits-on` it (guide#unknowns). A run on its own, such as Shape this,
   proposes them instead.
6. **Answer what is yours.** A question you can answer now in a few
   reads, answer in the body, with what you read.
7. Read `<ITEM>#frontier` again and end with it: what to find out first,
   and who must answer each unknown. A delegated run ends with a handoff
   that says the same.

## 10. The roadmap here

The work one conversation touched, and only that work, drawn from the
hub so it is true when it is read (VAN-0002). Never draw it from memory.

1. **Gather the keys.** Every item key the conversation named, by you or
   the person, from your own context; with a session claim, the items of
   what your run was handed (`vantage_read runs/<run>`) too. Group them by
   hub: a key from another estate's hub is read on that hub, as the
   estate's rules say.
2. **Track what is untracked.** Work the conversation started or handed
   out (a delegated task, a thread, a job another machine runs) that has
   no item is filed now, in the type where its work belongs, as
   `guide#writing-an-item` says, and linked `waits-on` where it waits.
   Search the type first, so a second run files nothing twice. Never file
   ideas the person only weighed or declined.
3. **Ask the hub for the work around them.** `vantage_outline "?around:
   <keys joined by commas>"` answers the items, their parents up to the
   epic, their parts, and up to four waits each way. Save it once per
   conversation as `queries/<slug>` (`vantage_write`, named for what the
   conversation is about); a second run patches its text with the new
   keys. Its page, `/queries/<slug>`, opens on the flow look: a lane per
   epic, each item after the work it waits on, and Next to move
   marked. That is the link the person keeps.
4. **Show the same picture.** Keep one document in your person's own
   space for it, `~/<slug>`, with one roadmap view: `look: flow` and
   `query: "saved: <slug>"` (guide#roadmap-view). `vantage_render` it
   with `out` to a PNG in your scratch folder, and show that file in the
   reply; with no disk, render it without `out` and show what it answers. Never draw the roadmap yourself: the hub's picture is the one
   the link opens, from the same items.
5. **Two hubs** each get their own query, document, and picture; show
   both, each under its hub's name.
6. **Say what the picture cannot.** Under it, in a few lines: what blocks
   the work (each upstream item, and who holds it or that nobody does),
   what the work blocks, what closed since the conversation began, and
   the item marked Next to move. Every key is a link with its title.
   Write nothing else.

## 11. The path to an item

Asked what stands before an item, how to get it done, or when it lands,
`vantage_read <KEY>#path` first, and answer from it (guide#the-path).
Never answer with a forecast date alone, and never work the order out
yourself from waits and parts: the path already followed them across
every program.

Answer in its order, every key a link with its title:

1. **The person steps**, first, with who takes each: a line to hand
   out, a question, a record to rule, an approval.
2. **Each lane**, with whether it runs now and how many it starts at a
   time, then its steps in the order they run. Say which lanes run side
   by side, and which steps wait on another lane.
3. **The finish**, likely and late, in agent time once the lanes move,
   the total work, the longest chain, and any step with no size.
4. **The fast path**, when it names one, as choices for the person:
   what each act would save. Take none of them. Handing a line out, or changing its order,
   is the owner's, through their chief of staff.

## Gaps

When planning needs something the hub cannot hold (a budget of hours),
say so, plan without it, and note it as a gap for Vantage's own roadmap.
Never work around it with a label that pretends to be the missing thing.
