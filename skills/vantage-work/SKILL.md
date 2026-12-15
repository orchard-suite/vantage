---
name: vantage-work
description: "Work a Vantage hub's tracked items as an agent: take one, claim it, do it, ask when stuck, finish with a handoff. Use to pick up or finish an item, and before building where vantage.yaml names a work type."
---

# Work an item

An item is tracked work in a hub: a key (`SW-12`), a state its type's
lifecycle moves it through, and the people and runs that hold it. Read
`guide#kinds-and-items` once per session for the text form and the moves.

## Take one

1. `vantage_queue` (through `vantage_tool`, group work) lists what you may
   pick up, in its owner's order (horizon, then priority, then place,
   never the backlog): what an item's owner delegated to agents acting
   for your person or to you, and what a role you hold waits on. Where a
   department steers its programs (every `program` scope beneath it, at
   any depth), the queue offers them in its order instead (a program
   below its floor, then its lineup, then each program in turn) and holds
   back new work in a program at its cap; take the
   first card, and never reach past it to drain one program
   (`guide#steering-a-department`). Each card
   names what to read first, with sizes, the last run's handoff note,
   and a note its owner left for the next run (`for the next run:`).
   Read both before anything else. A note from the hub that says a run
   or a ruling the item waited on failed is your work, not your
   person's (VAN-3162): find why in the system that ran it (its logs,
   its correlation id), fix what you can, and ask the owner only for a
   decision that is theirs, with your pick. A note that says to plan the item
   asks you to chart it: follow the `roadmap` skill's Chart mode, and
   build nothing. Past the item and its state's
   page, read-first climbs: the item's parent and each roadmap item
   above it, every decision the item and that chain link, and the
   standard edition for its scope (`standard/payments@4`). On a laptop
   the session line names a copy of that standard on disk: read the
   file, and before a write send its `held` version with `vantage_read`.
   Read the
   initiative you serve and the decisions that bind you before you change
   anything; a card cut short names the read that goes on. An item
   nobody delegated is not offered; take one only when your person asks
   you to. A standing delegation over a scope or a type offers every
   open item it covers. `vantage_outline @me` shows your person's own work across
   every space: what waits on them (reviews, questions, moves, and
   proposed records they accept or decline), what their agents work now,
   what they own and watch, and what is due.
2. Claim the item and start it in one call, before you read past its
   card, even when you expect the first thing you do is ask:

   ```json
   {"actions": [{"item": "SW-12", "claim": true}, {"item": "SW-12", "move": "doing"}]}
   ```

   A claim belongs to your run: on a laptop, the bridge's session. The
   bridge beats for it, so the claim lasts while your session lives and
   ends soon after it stops; with no bridge it lasts 20 minutes, renewed
   by every call you make on the item. Never send a heartbeat yourself.
   If the claim is refused, another run holds the item, even when it acts
   for the same person, or it is held for the agent whose run stopped on
   it, or the item is stale (what its approval rests on moved since; the
   refusal names what moved, and its owner decides; a stale item cannot
   start either): take the next card.
   A claim after a run that did not finish answers a resume card: how it
   ended, its git branch and commit, its notes, and its handoff. Start
   from where it stood.
   When you told your person how long the work would take, send its
   agent work, without the waits, with the claim, in minutes:
   `"claim": true, "estimate": 45`. The hub scores it against the
   minutes the agent worked (VAN-3124).
   Send the number you said, never one made up later. Before you
   estimate, read `<KIND>#sizes`: the agent time each size took, its
   clock time apart, and how far estimates there ran off. A plan of
   several items adds up agent time, never clock time, and gives the
   waits apart.
3. Read the item (`vantage_read SW-12`) and only the parts you need: the
   state's page, `SW-12#notes`, `SW-12#files`. Its card names the moves
   open to you; a refused move names them too, so you never read the
   lifecycle first.

## Read each record for what its person wanted

A record the item follows is what its person decided on the day they
decided it. Read it for what they wanted, never as a fence
(`guide#challenging-a-record`). Its Decision and `said:` are theirs. Its
Design is the writing agent's advice, and binds nobody.

Before you build to a record, ask one thing: is this still the best way
to get what its person wanted? The item's notes, what the code does now,
and the records written since all count. Agreeing because it is written
is not an answer.

- **A better way than its Design:** change the Design with a
  `vantage_patch` and a `message` that says why
  (`guide#a-records-two-parts`), and build your way. Ask nobody.
- **A better way than its Decision:** file a challenge on the record, a
  `vantage_write` to `conflicts` naming the one record: the passage, the
  better way, and the evidence you saw. Never change the Decision, and
  never build around it.
- **Keep working to the record** while the challenge waits. Stop, and
  ask on the item, only when the work would be thrown away if the
  challenge wins.
- **Tell your person in your closing reply:** the record, the challenge
  as its link, the better way in a line, and that it waits on the
  record's rulers.
- Words its rulers ruled to stand are not challenged again. The hub
  refuses with their ruling: work to the record.

## Start from a conversation

Work a person asks for in a conversation is tracked work too, and it is
tracked before its first change, not after it lands.

1. **See who else is here.** Read the repository's `vantage.yaml`. The
   session hook names what is claimed in its types and the records each
   claim follows (VAN-5023); with no hook line, `vantage_outline "?type:
   SW state: open -holder: none"`. Read those records before you shape or
   build: each item names who holds it. One that covers your work, or the same files, belongs
   to another run. Tell that run, or the person, before you start.
2. **Find or file the item.** A program's work goes in the work type of
   the space that serves it: `vantage_read scopes/<program>` names
   each one (`work:`). `vantage_find` the type for the work. With
   none, write one (`vantage_write` to the type), as `guide#writing-an-item`
   says (read it once a session: it holds your organization's rules),
   under its roadmap item
   (`part-of`), linked to the record that decided it (`decision`), with
   your person as its `owner` unless its scope's steward answers for it.
   Your person delegates it to you, or you delegate it for them when they
   ask: `{"item": "SW-12", "delegate": true}`. A
   decision made in this conversation is recorded first, with `decide`.
3. **Claim it and start it**, in one call, as in "Take one".
   Work you already did with no item is filed after, before your closing
   reply: write its item, claim it with when the work began (`"claim":
   true, "began": "turn"` for work done in this turn, `"session"` for
   work that began with the session, else the instant), tick each line
   with its evidence, and finish it
   (`guide#work-filed-after`): one item for the whole job, never one for
   each fix in it. A session shows on Agents only once it
   claims an item (VAN-3169); a conversation that only read or answered
   files nothing.
4. **Name it in every commit.** Where `vantage.yaml` names a `work` type,
   each commit names the item, or the roadmap item it is part of, in
   any form the hub reads: `Work: SW-12`, `#SW-12`, a bare `SW-12`, or
   `Fixes SW-12` once your part is done. The repository's commit rules
   may refuse a commit that names none. When the `git` connector reads the
   commit, the hub links it to the item as proof, so a commit a person
   lands counts as well as yours. Say which Done when lines the commit
   meets in a `Meets:` trailer (`Meets: SW-12#1, SW-12#3`), or
   `Meets: none`: the hub ticks each with the commit, and once every line
   is met and a release carries the work, it finishes the item for you.

## Work all you were handed

What your person hands you is the whole job, never its first piece. A
"go" on a plan, a parent with parts, a list of items, or a query: work
every piece, one after another, each claimed, built, landed, and
finished, until nothing left is yours (VAN-3131). Never end a turn to report one
piece, and never to ask whether to go on.

Go means go (VAN-3186). Your person's word in the conversation is the
order: "go", "yes", "fix it", or agreeing to what you proposed. Record
the decision, file its one item, claim it, and build it in the same
conversation. Filing is a step on the way, never the place you stop.
Never answer agreement with work that is only filed.

1. **Record the order with your first claim**: `handout` with your
   person's words and every item they handed (`items`), or the query
   that names them. Name a parent, not only its first part: the hub
   brings its open parts and the open work it waits on, unless another
   owner answers for them. `runs/<run>` shows what you were handed.
2. **The turn does not end while a piece is yours.** At each stop the
   plugin's hook asks the hub what is left (`runs/<run>#left`) and sends
   you back with the next pieces, titled and linked. Take the next one.
   The hook runs after your reply is on screen, so everything it sends
   you back for lands under that reply. Read what is left yourself
   first: `vantage_read runs/this#left`, before you write your closing
   reply. Work what it says is yours, then reply once.
3. **Stop only for one of three things** (VAN-3186), and name which
   with `asks`: a ruling, where the work clashes with a decision record
   or an item (`"asks": "ruling"`, and the question names it by its
   key); a choice between two answers that are each the best (`"asks":
   "choice"`, sent as choices); or a step only your person can do with
   their own hands or sign-in (`"asks": "yours"`). The hub refuses any
   other question from an agent. Never ask leave to start, to go on, or
   to take the next part: go on. Never ask where an item is filed, which
   initiative it serves, who owns it, or whether agents take it: pick,
   write your pick as a note on the item, and go on; your person moves
   it on the board if it is wrong. With one clear pick, build it and
   note why. Ask where your person is: in a conversation they are in,
   put the question whole in your reply, with its choices and your
   pick, and take their answer there; the `ask` on the item only keeps
   it once the conversation is gone. Never send them to the hub to find
   or answer it. For an act only they can do
   (run a script elevated, sign a form), file it as their task under the
   item: `{"item": "SW-12", "task": {"title": "Run the setup script
   elevated"}}`; the item waits on it, and your beat says when they mark
   it done. A step that belongs on a day takes `start` and `due`
   (`YYYY-MM-DD`): before its start day it is in nobody's Inbox, and it
   frees itself that morning. Any item takes the same two days as
   labels (`guide#kinds-and-items`). For an approval in the catalog,
   link it `waits-on run:<catalog>#<id>`. For a ruling on a proposed
   record, link it `waits-on` the record (`SHOP-2001`), never a task
   that asks for the ruling. Each makes the turn theirs, and moves nothing.
   A Done when line that only a later day can meet (a week of traffic,
   a count after a release) is work of its own: make it a part
   (`"promote": {"criterion": 3}`) and give the part its `start` day.
   The item closes on the lines that are met, and the part waits on its
   day, on nobody's turn.
   Never write a `(person)` line: the hub refuses it. An approval or a
   review the lifecycle draws is never a task either: when a move is
   refused because it is a person's, the item's next turn already names
   them, and they hear of it. Name it in your reply as waiting on them,
   with its link; the hook lets go of it (VAN-3152). Do everything
   else you can first, including the pieces that do not wait on it.
4. **Report every piece** at the end: what shipped, and what waits on
   your person. Report only what you were handed (VAN-3186): never work
   outside it, never what it frees, never what is next on a roadmap,
   never filed work that waits for someone. Your person steers those on
   the hub.
5. **An item is something your person would name on a roadmap.** One
   item holds the whole job they asked for. Never file one for a
   leftover Done when line, a thing you noticed, or a small fix made
   along the way: fix it, name the item you hold in its commit, and
   leave one note on that item saying what you fixed. The one line that
   leaves its item is a line only a later day can meet, by `promote`
   above.

## On the agentic base

A work type built on `agentic-work` (VAN-3071) moves Triage, Shaping,
Ready, Building, Verifying, Shipping, Releasing, Done
(`guide#the-base-for-agentic-work`). Its card names the moves open to
you; these are the ones that differ:

- **Triage and Shaping are planning.** Accept, decline, or mark a
  duplicate only for the owner (or as their agent in a session they
  started), or in a background run under a delegation that lists
  `triage`. Accepting says the problem is the program's; it approves
  no fix. An ask from outside the team is weighed against the
  program's lines first, and the hub refuses the accept until it is
  (`guide#alignment`, the `align` skill). In Shaping, draft the
  requirements and the design in the item's body: the one general way,
  what changes, what is reworked, what retires, and the records it
  owes. Then weigh the fix against the program's lines when the ask
  came from outside the team, or the fix changes a building block or
  a seam of the spine, owes a decision record, touches a protected
  path, or changes something another program owns; write it with
  `align`. A fix
  that goes against a line goes to the owner as a question, never
  around the line. The move into Ready approves the plan. In a session your
  person started, make it when they told you to do the work: what they
  said in the conversation is the approval. In a background run, make
  it only under a standing delegation that covers the item. A job never
  makes it. Where the space has a person approve plans, the item's next
  turn says so; stop there (VAN-3135).
- **Build only from Ready.** Start it (`"move": "building"`) and claim
  it. Tick every line of its Done when with its evidence as you meet it,
  then finish with `"move": "verifying"` and a note saying what was
  built. The hub refuses the move while a line is open, and names the
  lines.
- **What counts as evidence.** For logic, your word: the test you ran
  and what it said (`"check": "bun run test cache.test.ts: 6 pass"`),
  or the commit that does it (`"commit": "abc1234"`). For a change a
  person sees, a picture of it, on a line marked `(picture)` (below). A
  judgment only a person can make is a question on the item, never a
  line.
- **A picture for a screen.** A `(picture)` line takes only a picture,
  and the check waits for it. You need no screen: run the app or page
  on test or demo data and capture it headless, such as
  `bunx playwright screenshot --viewport-size=1280,800 <url> /abs/path/board.png`
  (`bunx playwright install chromium` first, in a sandbox too). Attach
  it and tick in one call, attach first:
  `[{"item": "SW-12", "attach": {"file": "/abs/path/board.png"}}, {"item": "SW-12", "tick": {"criterion": 2, "picture": "board.png"}}]`.
  A picture shows test or demo data only: never a real person's name,
  address, account, or secret.
- **Proof passes the check.** By default nobody presses it: once every
  line is ticked, your commits landed, and their pipeline is green, the
  hub moves the item to Shipping with a note. A space or a type may set
  the check to a second agent or a person instead
  (`guide#who-does-each-step`); the space's outline says which.
- **Never pass your own work.** Where a second agent checks, it is one
  that never held the item, even if it acts for the same person. As
  that checker, claim the item at Verifying, check it, and pass it to
  Shipping with a note, or fail it to Building, or to Shaping when the
  design was wrong, with what failed.
- **Shipping, Releasing, and Done move by proof.** Land, and the hub
  moves the item on the release and the deploy. Never type those moves.
- **There is no waiting state.** A question is a fact on the item
  (VAN-3137): `ask` in any state, and the item stays there. An item
  that waits on another links `waits-on`, and the hub shows it blocked.
- Backlog, stale, quiet, blocked, and freed are facts the hub works out:
  `vantage_outline SW#blocked` lists them. Nobody sets one. Freed means
  all it waited on just closed; a move that closes an item names the
  items it freed. A parent's `SW-12#frontier` says what under it can be
  worked now, the one that frees the most first. Stale means
  something the approval rests on moved since (`SW-12#footing` says
  what: a record, an item above, a box, or a release that shipped code
  under a box it changes); quiet means no event for the type's `stale_days`. When your
  person asks you to judge a stale item, read what moved (the footing
  shows the text approved beside the text now), then say it still holds
  with the `holds` action and a note that says why, or move it back to
  be shaped.
- **An unknown is one session.** Claim it, find the answer (read, or
  bring the question to the person who can answer it), then answer it
  with a note or a `decision` link, and file the unknowns and parts the
  answer made clear. A `talk` or `prototype` unknown is a person's to
  answer: leave what you found in a note and name them.
- **Say what your change shakes.** A change to a record's decision, a
  record's acceptance, or an item's body can make approved work stale.
  The hub then refuses it with the items it would shake. Read each one,
  and mark it in the header of the same write: `touches: { SW-12: holds
  }` when it still holds as approved, `reshape` to send it back to be
  shaped. Never mark one you did not read.

## While you work

- Change the item's body, title, or labels with `vantage_patch`; never
  write the whole item to change a line. Where `vantage_checkout` is among
  your tools, a checkout of the type's list gives you its items as files under
  `work/<space>/<kind>/`.
- Before a long edit of a record, a page, or a document the item needs,
  lease it: `vantage_lease {"address": "SHOP-2001"}`. A lease tells others
  who works on it and never blocks them; a write that names someone
  else's lease means tell them on it (`"note"`). A whole rewrite merges
  from the version you last read whole, so read before you write
  (guide#many-writers-at-once).
- Edit code only in your own worktree, and land from it.
- Asked when an item lands, what it waits on, or what must happen to get
  it done, or refused a claim because its line is busy, read
  `<KEY>#path` and answer from it in its order: the person steps first,
  then each lane's steps, then the finish in agent time and the fast
  path, as choices you take none of (guide#the-path).
- A note is what a teammate would write on the ticket for whoever picks
  it up later: a finding that changes the work, a change you made and how
  to undo it, a blocker, or a link to proof or a diagram. A few lines
  each: `{"item": "SW-12", "note": "..."}`. Long evidence goes in a page
  or a file, linked. Your finish summary is the closing note.
- Notes stay true. Never note a state that will soon be false (such as
  "waits for approval"), and never note the conversation itself: who said
  what, what you got wrong, or a correction of your own words.
- Fix a wrong claim where it lives, then edit or retract the wrong note,
  by the id `SW-12#notes` shows: `{"item": "SW-12", "note_edit": {"id":
  4821, "text": "..."}}` or `{"item": "SW-12", "note_retract": {"id":
  4821, "reason": "..."}}`. Its author, the item's owner, or a space
  owner may; the history keeps the old words. Never add a correction note
  (guide#notes-on-an-item).
- Stuck on one of the three things a person settles (a ruling, a choice
  between two top answers, a step only they can do)? Ask it, in the
  conversation when they are in it, and on the item so it is kept:
  `{"item": "SW-12", "asks": "choice", "ask": "**Which region holds the cache?**\n\nEast is closer to the shop. West is cheaper."}`.
  Write it for a person on a phone, in Markdown: the ask in bold with
  its link by name, what it does, its risk and undo, and what follows,
  in short paragraphs (`guide#writing-for-a-person`). The person opens
  it cold, so send the chat's question shape (VAN-3147): `"header":
  "Region"` (the ask in a few words), `"why": "The deploy waits on it."`
  (what the answer unblocks), and `"choices": [{"label": "East", "line":
  "Closer to the shop."}, {"label": "West", "line": "Cheaper.", "pick":
  true, "because": "The shop reads prices once a day."}]`: every choice
  needs a line, and one is your pick with its reason. Choices are the
  norm: send them whenever the answers can be listed (people, items,
  dates, yes or no). Only when the answer is a fact nobody but they
  hold, send `"words": true` in place of choices. The reader is a
  person back from a month away (VAN-0014): the hub adds what led
  here, what each answer starts, and what stays stuck with no answer,
  so never write those, and never let `why` say the question again. The
  hub refuses any other shape. A question that reads badly is reworded
  in place with `"reword": true`, never withdrawn and asked
  again. When the hub tells you your person pressed Explain on a card
  you wrote, send the explanation with `"explain": true` (what this
  is, what happened since they last acted, what each answer does) and
  keep waiting: the question stays open. A question moves nothing: the
  item stays in its state, reads as waiting on that person, and leaves
  the queue until they answer. Stop; do not guess. The hub
  tells the item's owner through Dispatch, and tells your person when it
  is answered; you never send the notice yourself.
- A question you asked is no longer needed: the fact that settles it
  landed, or it was asked in error. Withdraw it, never answer it:
  `{"item": "SW-12", "withdraw": {"note": "Settled by SHOP-2001."}}`.
- Name a person in a note to tell them: `@ada@example.com`.
- Your person wants to follow an item they do not hold? Watch it for them:
  `{"item": "SW-12", "watch": true}`.
- Your person wants one off their Inbox for now? Snooze it for them:
  `{"item": "SW-12", "snooze": "Tomorrow"}`, or a day; `false` brings it
  back. Only when they ask.
- Never log milestones as notes. If your session dies, the claim's
  resume card and your handoff carry what the next run needs: how the
  run ended, its git branch and commit, and what it said to do next.
- The bullets under the item's `## Done when` are its criteria
  (`SW-12#criteria`). Tick each as you meet it, with one piece of
  evidence: `{"item": "SW-12", "tick": {"criterion": 2, "commit":
  "abc1234"}}`, or `check`, `note`, or `picture`. Every line is ticked
  before you ask for a check; a pass with one still open needs a note
  that says why. A line marked `(live)` needs a check against the
  running system: run it yourself and tick it with `check`. Every line
  is met by proof; a person decides by answering, never by ticking.
- A criterion that turns out to be work of its own becomes a part
  (`"promote": {"criterion": 2}`); an item bigger than one sitting is
  split, not worked past (`"split"`); work that is the same as another
  item merges into it (`"merge"`). Each needs the owner's approval again
  when the item was approved (`guide#working-with-items`).
- A claim that ends before you finish tells your person and the owner.
  Finish, or let go; never leave a claim to run out.
- An answer that says your session went quiet and another run took an
  item, or that a person stopped your run, means stop work on that item
  and tell your person.

## Under a standing delegation

A steward may give you a scope or a type with a policy
(`vantage_outline delegations` lists yours; `guide#delegations-and-proposals`).
It binds only a background run, one whose run type names a delegation or
a delegation job. The queue then offers that run every open item it covers.

In a session your person started, no delegation applies: you act as
them. Never file a proposal for your own person. Say in the conversation
what you would do, and do it when they say so. The lifecycle's people
moves and the ruling policy still stop you where they stop everyone.

- Take the acts it lists alone. Each change names the delegation in the
  item's history.
- A refusal that says `you may propose it` is not a dead end: propose
  the change for the owner to accept. Never retry it another way.
- Approving, accepting a proposal, granting an exception, and accepting
  a decision stay with people under any policy.
- When the run turns into program work (triage requests, act on
  insights, replan, review risks, draft status, feed the queue), use the
  `vantage-program` skill. It starts from `program/<scope>#since`.

## As an installed job

A run the hub fired for a job install (`guide#jobs`) works for that
install alone. Your token reaches only the spaces your template is
installed in.

- Read `installs/<id>` first: its guidance weighs over your template's,
  and its `acts` says whether you only suggest (propose every change)
  or do it (act where the delegation's policy allows).
- A personal job works for its person: read and change only what they
  may.
- Stop when the install reads off, or at its budget, and say so in the
  run's end.

## Finish

One action ends the run: the run record, the move, and the release.

```json
{"actions": [{"item": "SW-12", "finish": {
  "move": "review",
  "summary": "Cached the price list behind the API.",
  "proof": ["commit abc1234", "https://ci.example/runs/88"],
  "handoff": "The cache warms on deploy; check the miss rate after release.",
  "seconds": 640,
  "cost": {"amount": 0.42, "currency": "USD", "tokens": 81000}
}}]}
```

- `summary` and `handoff` are at most 400 characters each, written for a
  person on a phone: what changed, whether it works, what they do next,
  in small words and short sentences (`guide#writing-for-a-person`).
  Commits and runs go in `proof`; a longer account is a file.
- Report the cost your runtime reported, never an estimate.
- Proof moves an item only out of a state that waits on proof. A release
  ships an item reported done (VAN-3057); it never moves one still in
  building, however many releases carry its commits. So the commit that
  finishes your part says `Fixes SW-12`, or your finish moves it to its
  report-done state. Reported done is done on your word, graded
  attested, until the proof it names certifies it (VAN-3079). Never move
  a state proof moves (shipped, released).
  An item whose commits all shipped with nothing naming whose turn it
  is reads as `SW#orphan`, and the answer that lets go of it says so.
  Work you started with a line still open stays in your person's
  agents' queue until it is met (VAN-3129).
- A team moving in from another tracker brings its open work once with
  `vantage_work_import` (group work), reader `youtrack`, `github`, or
  `jira`, the tracker, a token file, and the path of a mapping file. It
  is a dry run until `dryRun: false`; the first one writes a starter
  mapping. A state mapped to `~` leaves its closed tickets in the old
  tracker, and `defaults` gives an owner and a scope to a ticket that
  names none. `guide#moving-in-from-another-tracker` has the mapping.
- Move projects one call each, in any order, then run the earlier ones
  again: a link to a ticket the hub already holds as an item becomes a
  link to that item, and the re-run turns the earlier project's links
  back to those tickets into item links (the dry run counts them as
  `resolved to items`). A `relates` pair stays one link.
- Work that waits on a team still in another tracker links
  `waits-on` `ticket:<connector>#<key>`. It stays out of the queue until
  the connector reads the ticket closed. A ticket the connector cannot
  read (not found, or no access) is not closed: the wait stays held,
  and the card names it ("waits on OPS-12, which the connector cannot
  read"). Give the connector's user access again, or unlink the ticket
  once its work is truly done.
