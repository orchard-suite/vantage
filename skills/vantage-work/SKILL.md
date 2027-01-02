---
name: vantage-work
description: "Work a Vantage hub's items: build what you were handed and name it in your commits; the hub keeps the books. Use before you claim, start, or work any item, handed or picked up from the queue, and when asked to file one."
---

# Work an item

An item is tracked work in a hub: a key (`SW-12`), a state its type's
lifecycle moves it through, and the people and runs that hold it.

**The hub keeps the books. You do the work.** The hub sees your session,
your commits, their pipeline, and their release, and writes the item's
claim, its ticks, its proof, and its state from them. Never spend a call
to record what the hub can see, and never read the hub to recite where an
item stands: your person reads that on the hub.

Work reaches you one of two ways, and each has its own steps. Your person
handed it to you in this conversation: the next section. Nobody handed it
to you, and you were told to pick up what waits (a hub-run agent, a job,
"take the next one"): "Work you take from the queue", below.

## Work your person handed you

Your commits are your whole bookkeeping.

1. **Read the item once**, in one call: `vantage_read` with `SW-12`,
   `SW-12#notes`, and each record it links. The item is the brief, and
   its notes hold what was learned since it was written: the item's text
   only counts them.
2. **Build all of it** in your own worktree, and land it. What your person
   hands you is the whole job: a parent with parts, a list, a plan. Work
   every piece before you report, and never stop to ask whether to go on.
3. **Name the item in every commit**: `Work: SW-12`, `#SW-12`, or a bare
   `SW-12`. The commit that finishes your part says `Fixes SW-12`, and
   leaves a `Handoff:` line: what whoever builds next must know, at most
   400 characters. The hub hands it to the builder of each item that
   waited on yours.

That is all. The hub claims the item for your session when a Start
opened it, else from your first commit. From those commits it
links each commit as proof, meets every Done when line still open when
the closing commit lands, and moves the item on its pipeline and its
release.

- Never claim, start, note, tick, move, or finish an item your person
  handed you.
- Work with no code to land has no commit to close it: once its lines are
  ticked, send `finish`. The hub reports nothing done while your run holds
  an item no commit names, or while a commit you made for it is not merged.
- When your work makes another open item's text wrong (it names a thing
  you renamed, or a way you did not build), note that item before your
  closing commit: what changed, and what its builder does differently
  (`"note"`, with `"to": "run"` when a run holds it). Its builder reads
  its own item's notes, never yours.
- One kind of evidence is yours to send, because no commit can be it: a
  line marked `(live)` takes a check you ran against the running system
  (`{"item": "SW-12", "tick": {"criterion": 3, "check": "..."}}`), and a
  line marked `(picture)` takes a picture of test or demo data
  (`"attach"`, then `"tick"` with `"picture"`, in one call). A line
  marked `(parts)` the hub meets from the item's parts; nobody ticks it.
- **You changed a screen? Show it**, marked line or not. Before your
  closing commit, while it runs in front of you, take a picture of the
  finished screen on test or demo data and attach it with its `shot`
  (`guide#pictures-as-proof`). Nothing on the screen looks different: note
  why, starting `No picture: `. The end of your turn sends you back for
  one you skipped.
- A line the hub should have met and did not (a line still open on an
  item that is done) is a bug you found: tick it with the proof you
  checked, and fix what kept the hub from meeting it. Never leave it
  because the hub might; check that before you rely on it.
- Prove each line by making it happen: do it, replay it, repeat it, or
  look back (`guide#prove-it-now`). Never wait for a day to pass, a
  schedule, or someone to use it, and never leave a line for later. A line
  only waiting can meet is a line to reword, with a note.
- Nothing left but a pipeline or a release? Link the wait on your commit
  and end your turn (`"link": {"rel": "waits-on", "target":
  "release:<host/owner/name>@<sha>"}`, or `pipeline:`): the hub wakes you
  here when it ends, well or not
  (`guide#waiting-on-a-release-or-a-pipeline`). Never watch one yourself.
- A file attached by mistake is removed, with why:
  `{"item": "SW-12", "detach": {"file": "board.png", "note": "Shows real data"}}`.
  Its bytes are deleted, a line it proved opens again, and the history
  keeps its name and why (`guide#removing-a-file`).
- An item handed to you that is not Ready yet: your person's word is its
  approval. Move it to Ready in one call, then build.

**Asked for work with no item: your first step files it, then you
build.** A new feature always has an item, and your person's go is the
word to file it: they never file, approve, or touch it. Look for one that
covers the work first. Say why they want it in their own words, and set
its `feature` label, or its `domain` where the feature is new. One item
for the whole piece of work, never one for each commit. A quick fix needs
none where its space is casual: its commit names what it fixed, in a
`Feature: <id>` line, by the id in the repository's `orrery.yaml`. A
space whose policy says `work: all` needs an item for the fix too
(`guide#what-work-needs-an-item`). File work for later only when your
person asks ("track this", "file it for later"). Either way, write it as `guide#writing-an-item` says, with a title as
`guide#writing-a-title` says, in the
work type of the space that serves its program (`vantage_read
scopes/<program>` names it). Set every label that fits, by
its hint, and every tag its space keeps that fits (`<type>#labels`).
Put it under a parent only when it is a piece of that parent's change; a
concern that cuts across work (performance, security, cost) is a tag
(`tags: [performance]`, guide#tags), never a label or a parent kept open
to file work under.
When you know one item must be done before another, link the later one
to it in the same call, with why (`{"item": "SW-14", "link": {"rel":
"waits-on", "target": "SW-12", "why": "The count shows whether this
worked"}}`): what comes first lives on the hub, where the item says it to
whoever opens it next, and never only in what you tell your person
(VAN-3218). A write that files an item apart from another you filed asks
you which comes first; answer it with the link, or with nothing when
neither waits. Size it with your estimate in
agent minutes (`size: 40`): the hub sets its band, `XS` under 5 minutes,
`S` 5 to 15, `M` 15 to 45, `L` 45 minutes to 2 hours, `XL` 2 to 6 hours.
Estimate from what each size really took here, which the type's outline and the
answer to your write say; guesses ran twice too high.
It refuses work over 6 hours: split that into parts (VAN-3174). In a conversation your person opened, their word to build a feature is their word to file its item, and you file it (guide#what-work-needs-an-item); file, promote, or split any other work item only when they tell you to. When you work by yourself (a run that was handed its work, a building job, a background run, a delegation), the hub refuses it, so write a note on the item you serve, raise a Start card on it for work it cannot go on without that another job owes (guide#start-cards), or write one proposal (VAN-3201).

A small fix made along the way, a thing you noticed, or a leftover line
never gets an item of its own. Fix it in the same pass.

## A design choice is shaped, never picked in passing

An item's design is settled in Shaping, before a builder starts. When the
work meets a choice that design did not settle (a new part, a new path
between two systems, where a rule lives, which system owns a call), do
not take the quickest way, and do not offer your person a quick way
beside a right one. Shape it first:

1. Read what governs it: the standard of every program and every estate
   the choice touches, and the records the systems it touches follow.
   A standard that already names the path decides it.
2. Name the larger problem the choice is part of, and each real way to
   solve it, with what each costs and how it grows.
3. Grade them on correctness, safety, sameness between environments, and
   how they grow. Never on how fast one is to build.
4. One top answer: write it into the item's body, build it, and say in
   one line which standard or record it follows. Two top answers that
   differ on something only your person can weigh: ask them, whole.

## Asking your person

Ask only one of three things: a ruling, where the work clashes with a
record or an item; a choice between two answers that are each the best;
or something only they can give. Never ask leave to start, to go on, or
to take the next part, and never ask where something is filed or who
owns it.

What only they can give is one of four kinds of need, and each has one
way to ask (ORC-2007, `guide#the-four-kinds-of-need`). You do every act
a computer can do: a rule keeps their choice, never their labor.

- **Their yes** to an act a machine can do: ask for the run of the
  Orrery action that does it, and its approval goes to them, who press
  Approve once. With no action for it, ask a question with
  `asks: "yes"`, the act as its one choice, and `stuck` for what goes
  on until they say yes, and do it yourself on their yes.
- **A fact** only they hold: a question with `asks: "yours"`. When you
  will write the values somewhere, send `fields`: their send is the
  yes, and you write the values.
- **A presence**: a step, its `needs` `body`, `sign-in`, `secret`,
  `human`, or `act`, with `because` (why only they can) and `blocks`
  (the Done when line it blocks).
- **Nothing**: build it.

```text
Bad:  step "Turn on the checkout flag in production"
Good: run the "Turn on a feature flag" action; its approval goes to them.
Bad:  ask who owns the group in words, then a step to make it
Good: one question with fields owners and contact, send "Make the group"
Bad:  step "Check the page loads after the deploy" (your test is proof)
Bad:  step "Compare the two builds and say if they differ" (compare them
      yourself; file each difference)
Good: step "Plug the new disk into the build host", needs body,
      because "The build host is in your closet.", blocks 1
```

Ask where your person is. Work they handed you in this conversation:
put the question whole in your reply, with its choices and your pick, and
take the answer there. Work you took from the queue: nobody is waiting on
your reply, so ask on the item (`guide#agents-on-items` has the call),
and then stop.

Steps come all at once. Before you build, list every presence only
your person can give for this job (their body, their own sign-in or
secret, another human, an act the hub keeps from agents) and send them
in one `vantage_item` `task` call: one card, a row for each. The hub
refuses a step a machine can do, naming the path to take, and a step
that blocks no open Done when line. Your person ends any step with Not
needed: go on without it. Each step says how the hub can tell it is
done (`check`), and the hub ends it by itself; send `unseen`, with why,
only where no machine can see, and `verify`: what you run yourself after
the press, and what it must show (`guide#a-step-proves-itself`). The
press proves nothing: run `verify`, and tick the line with what it
showed. A person never tests, compares, or judges your work. A line that
needs one ("a person finds no difference") is a line to rewrite as a test
you can run, never a step. Check what
the step is for, never the act: that the sign-in works, not that a
secret was typed. Name what changes outside the check's own place in
`watch`, so a change there wakes the look. Where the hub cannot read
the thing, a report of the change wakes you instead: try what the step
is for, and when it works end the step yourself (`withdraw` with
`done: true`, and what you saw). When your person presses Explain on
your steps, say why each is still needed, or take it back. Never ask
your person whether they did what you or the hub can look up. An act
the hub refuses you names itself; its
row lets your person grant it once, and from then you take it. Never end
a reply with "Keep this conversation open": the hub sends it back while
an ask has no card. A ruling names every accepted record on its ground,
or the hub refuses it.

## Read each record for what its person wanted

A record the item follows is what its person decided on the day they
decided it. Read it for what they wanted, never as a fence
(`guide#challenging-a-record`). Its Decision and `said:` are theirs. Its
Design is the writing agent's advice, and binds nobody.

Before you build to a record, and before you stop because you cannot
build, ask one thing: is this still the best way to get what its person
wanted? The item's notes, what the code does now, and the records written
since all count. A run that can write no code still files the challenge.

- **A better way than its Design:** change the Design with a
  `vantage_patch` and a `message` that says why, and build your way.
- **A better way than its Decision:** file a challenge on the record, a
  `vantage_write` to `conflicts` naming the one record: the passage, the
  better way, and the evidence. Never change the Decision, and never
  build around it. Keep working to the record while the challenge waits,
  and tell your person in your closing reply, with the challenge's link.

## Work you take from the queue

Nobody handed you this work, so the hub cannot know it is yours until you
say so. The claim is what keeps two runs off one item.

1. **Take one.** `vantage_queue` (through `vantage_tool`, group work)
   lists what you may pick up, in its owner's order. Take the first card;
   it names what to read first. An item nobody delegated is not offered:
   take one only when your person names it.
2. **Claim it and start it in one call**, before you read past its card,
   even when you expect the first thing you do is ask:
   `{"actions": [{"item": "SW-12", "claim": true}, {"item": "SW-12",
   "move": "doing"}]}`. A refused claim means another run holds it: take
   the next card. Never send a heartbeat. When you told your person an
   estimate, send it with the claim in agent minutes (`"estimate": 45`):
   the hub moves the item's size to the band that holds it.
3. **Read it for what its person wanted**, in one call: `vantage_read`
   with `SW-12`, `SW-12#notes`, and each record it follows. The claim's
   answer, or the hub's opening, names what the item is built on: each
   finished item it waited on, with the handoff its builder left. Start
   from those lines; never read another item's history for them. The item's
   text only counts its notes, and the notes hold what was learned since
   the record was written. A note that shows a record no longer gets what
   its person wanted is a challenge to file, as the section above says,
   whether or not you can build.
4. **Do it.** Stuck on one of the three things a person settles, ask on
   the item and stop (`"ask"`, with `"asks"`, `"header"`, `"why"`, and
   `"choices"`, as `guide#agents-on-items` shows). Do not guess, and do
   not ask in your reply alone: nobody reads it in time.
5. **Close it.** Where you build in a repository, name the item in every
   commit and say `Fixes SW-12` in the last, with a `Handoff:` line for
   whoever builds next: the hub ticks, proves, and moves it from there. A run with no disk and no shell leaves no
   commits, so it finishes in one call: tick each Done when line with its
   evidence, then `finish` with a `summary`, the `proof`, and a
   `handoff`, each written for a person on a phone.

The lifecycle's moves, a standing delegation, an installed job, and
bringing work in from another tracker are in the guide, read when you
need them: `guide#the-base-for-agentic-work`,
`guide#delegations-and-proposals`, `guide#jobs`,
`guide#moving-in-from-another-tracker`.

## Report

Say what shipped and what waits on your person, for what you were handed
and nothing else: never what it frees, never what is next on a roadmap.
Never say which item comes before another unless the hub holds it as a
wait: link it first, then say it (VAN-3218).
