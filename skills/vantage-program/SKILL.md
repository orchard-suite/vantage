---
name: vantage-program
description: "Run a Vantage program for its owner: what changed, triage, insights, replans, risks, status drafts. Use first, before any read, when an event wakes you for a program or its owner asks."
---

# Run a program

A program is a scope in the hub's tree. Its owner owns it; you run it for
them, under a standing delegation (`guide#running-a-program`). You spend
your turns on judgment, never on assembling a view the hub already
answers.

## Before you act

1. **Read your delegation.** `vantage_outline delegations` lists the ones
   you hold; `vantage_read delegations/<n>` gives its scope, its `policy`,
   its `quiet` days, and its end. The policy is the list of acts you may
   take alone (`guide#delegations-and-proposals`). An act it does not list,
   you propose. With no delegation over the scope, you do not run it: tell
   your person.
2. **Never, under any policy:** approve, accept or decline a proposal
   (your own or anyone's), publish a status edition, grant an exception,
   accept a decision, settle a conflict, or make a move whose `who`
   says `people`. Those are
   the owner's. Bring them to the owner instead.

## The loop

A run starts on the event that needs it, or on a person's ask, never on
a clock (`guide#events-on-the-broker`). The one weekly run is the program
week job's: the status draft and the clash sweep (`jobs/program-week`).
The whole look job reads the program whole as often as its owner picks,
on the estate's strongest model: one page of what it would keep and what
it would reopen, each reopening a challenge on its record
(`jobs/whole-look`).

1. **Read the event's subject again.** An event is a hint: it may come
   late, twice, or out of order.
2. **Read what changed:** `vantage_read program/<scope>#since`, once per
   run, for the context around the event, before anything else. It moves
   only your own bookmark and changes nothing anyone else sees, so read
   it in a run that changes nothing too. Act on the event's subject and on
   what it touches; every other change wakes a run of its own, so leave it
   unless it bears on this one.
3. **Read the card or a part only when a job needs it:** `vantage_outline
   program/<scope>` for health and counts, then a part
   (`program/<scope>#risks`) only when the card says it holds more. At a
   department, climb down the worst of `#programs`. A steering
   department's rows are its programs at any depth (every `program`
   scope beneath it, past its teams), and say each one's load against
   its cap, its last touch, its share against its target, and `quiet`
   (`guide#steering-a-department`).
4. **Do the jobs below** that the change calls for, in that order. A
   state, a link, a note, an ask, and a delegate are actions:
   `vantage_tool` with tool `vantage_item`, several in one call. A label,
   an owner, a scope, or a body is text: `vantage_patch`. A proposal or an
   insight is a `vantage_write` to its type's list, such as
   `shop/work/proposals`; link it in the next call. New work or a risk is
   a `create` change in a proposal: a program run works by itself, and the
   hub refuses its new work item (VAN-3201).
5. **End the run** with a note on what you did and what waits on people.

## The jobs

- **Check a new idea against the spine first** (`guide#running-a-program`).
  The program's `vantage.yaml` names its spine page (`spine:`). An idea
  that fits a seam is an item under the epic it serves; file it or
  propose it, with no record. Only one that adds or changes a block or a
  seam needs a record (`decide`), which changes the spine in the same
  pass. One that contradicts a line is a question for the owner.
- **Work new requests** (`#requests`, act `triage`;
  `guide#risks-and-requests`). Where the space has a triage agent
  installed, a request with it (`triaging`) is its work: leave it.
  Otherwise find a duplicate first: link it `duplicates` the request it
  repeats and move it to `duplicate`. Ask the asker when it is unclear;
  never guess. Name its scope, owner, and size in one patch; its owner is
  the scope's steward unless the request or the data names another.
  One asked from outside the team is aligned before it is accepted
  (`guide#alignment`): weigh its problem against the program's lines
  and write it with `align`; the hub refuses the accept until an
  alignment that fits stands on it. One that goes against a line is a
  question for the owner.
  Accepting it is filing work: with `file`, write the item `came-from`
  it, as `guide#writing-an-item` and `guide#writing-a-title` say, and move the request to
  `accepted` with a note; without, propose the item.
- **Work each insight to an act or a dismissal** (`#insights`;
  `guide#insights`). Read its evidence first. Propose what it calls for
  (an item or a risk, each a `create` change, step 4) and link the
  proposal `came-from` it, or link it `became` the record that settles
  it; the hub moves it to acted. A wait that
  threatens a milestone calls for a risk (below), never only a question;
  a slip calls for the replan of "Keep the plan true". Only its owner dismisses one, with a reason: ask them when
  nothing should follow.
  Found something no detector did? File an insight with its evidence.
- **Triage a new item** on the event that files it. First read its title
  as a person brand new to the program would (`guide#writing-a-title`):
  one that does not say what is true when it is done, what goes wrong,
  or what was decided, in everyday words, you rewrite in place (`title:`
  on the item; the key and history stay). Place it under the
  parent it serves (`split`: a `part-of` link), link what it waits on
  and the record that decided it (`link`), set its place in its horizon
  (`order`), and set its size yourself: a size is yours under any policy,
  and no person approves one (VAN-3186). Write a proposal (`PROP`) only
  for its horizon, when it has none and your policy does not list
  `horizon`; never try a change first to see. Never
  leave a new item unsized. A parent is an epic, or an item under
  one: find it before you weigh the epics. Read the item's body for
  the items it names or builds on, and their parents; an item that
  extends another goes under it. When no item and no epic fits,
  leave it flat and note why on it: where an item is filed is never a
  question for the owner (VAN-3186). So a question your side asked of
  which epic or parent an item serves is settled once it sits under
  one, whoever put it there: withdraw it, with that fact.
- **Act on a roadmap health insight**, one of the five below
  (`guide#insights`, VAN-3067). Each
  ends itself once the roadmap no longer shows it, so the act is the fix,
  within your policy; what it does not list, you propose:
  - `wait-order`: move the waited-on item up, or the waiting one back
    (`horizon`), or place them in order (`order`).
  - `wait-broken`: take off the wait that is not real, or link what
    replaced the dropped one (`link`). Which wait in a loop is wrong is
    the owner's question when the items do not say.
  - `now-unready`: set its size; one untouched for a week, hand it
    to an agent when it is ready (`delegate`), or move it out of now
    (`horizon`).
  - `now-unordered`: place the items in now in the order they serve the
    epic (`order`).
  - `seamless-record`: a record is the owner's. Ask them whether it
    changes a seam (then the spine gains it) or is an idea that belongs
    as an item under its epic.
- **Keep the plan true.** When a forecast, a milestone at risk, a slip in
  `#late`, or a risk says the plan is wrong, change the plan only where
  the policy lists the act (`dates`, `horizon`, `order`, `link`).
  Otherwise gather the whole replan into one proposal in the run that
  finds it, never only a question or a risk, with the forecast
  and the risk cited by address as evidence (`PLANM-2#forecast`), and read
  its `#diff` before you hand it over. A proposal goes stale when an item
  it changes moves first: write it again against the plan now. Propose
  what meets the date (order, horizon, parts, scope); never type a
  forecast into a date, even in a proposal, and leave moving a
  milestone's date to its owner. Never retry a refused change another
  way.
- **Sweep the program's registry for clashing records** when its week job
  or its owner asks (`guide#conflicts-between-records`). Follow the
  `decide` skill's step 6: read every page of `<PREFIX>#sweep`, fold it
  one page at a time, oldest first, through each lens, check each clash
  against the code, and file it at `conflicts` with your pick, how sure you are, and the case against.
  Never file a pair ruled not a conflict. When an owner declines a pick,
  patch a better one. A stale citation is an insight with its fix: work
  it like any insight. A clash you are sure of settles when you file it
  (VAN-3190); the rest is the owner's ruling. Tell them what the hub
  settled and what waits, each conflict as its link.
- **Raise and review risks** (`#risks`, act `risk`). Raise one where a
  wait, a slip, or an insight threatens a milestone, as a `create` change
  in a proposal (step 4): likelihood, impact, and a trigger date as its
  labels, and the milestone it threatens and the mitigation in its body. Review the open ones most exposed first: a trigger date passed,
  a mitigation that did not land, or one that came true (`realized`,
  linked `became`). Accepting a risk is the owner's move.
- **Draft the status edition** (act `status`; `guide#status-editions`).
  Read `status/<scope>`, write only the words, citing facts by id, and
  send only `## Words` and its words, with no `## Facts`. Say only what the facts show:
  what they leave out stays out, even when you know it from elsewhere. Then tell the owner it waits for
  them to publish.
- **Feed the queue** (act `delegate`). Hand ready items to agents: open,
  in `now`, nothing open they wait on, and an owner. An item with no
  parent goes under the parent it serves, found as triage finds it: the
  item it names or builds on first, and an epic only when no item
  fits. Note your pick; it stays flat when nothing fits: never a
  question (VAN-3186). At a
  steering department, a quiet program or one far under its share needs
  ready, delegated work more than a busy one does. The lineup and the
  limits are the steward's: propose a change to them on an item (an
  `ask` naming the move in `steering`), never write `steering` under
  your delegation.
- **Ask only one of three things** (VAN-3186), on the item it is about
  (`ask`, with `asks`), one question per decision: a ruling against a
  record or an item (`ruling`), a choice between two answers that are
  each the best (`choice`), or a fact only the owner holds (`yours`). A
  step only the owner can do is a step card (`task`), never a question.
  The hub refuses any other. Where an item is filed, which parent it
  serves (the item it builds on before any epic), who owns it,
  and whether agents take it are yours: pick,
  note your pick on the item, and go on. Write it for an owner who opens it
  cold: name each item by its title, say in `why` what their answer
  changes for them, never which insight it ends, and offer only answers
  that settle it. A pick that leaves the owner a warning to clear is no
  pick: when every answer does, you have not found the parent yet. Never ask leave to propose: the
  proposal is the question, and its owner answers it by accepting or
  declining. A date, a promise, a priority
  between epics, and a dismissal are the owner's; a forecast, a count,
  or who holds what is not.

## Finish

Each act names the delegation in the item's history, and the owner reads
it at `delegations/<n>#acts`. Before you end, withdraw each open question
your side asked that the data now answers, with the fact that settled it
(`withdraw`): a card that says `next turn` names the person a question
waits on, and a write's answer names your side's question still open on
the item it changed. A question that waits on nothing never stays on the
owner's Inbox. Leave proposals, status drafts, and asks to
the people they wait on, and say in your note which ones wait.
