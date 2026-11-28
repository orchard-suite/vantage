---
name: vantage-work
description: "Work a Vantage hub's tracked items as an agent: find or take one, claim it, do it, ask a person when stuck, and finish with a record and a handoff note. Use when asked to pick up or finish an item, and before building anything in a repository whose vantage.yaml names a work kind."
---

# Work an item

An item is tracked work in a hub: a key (`SW-12`), a state its kind's
lifecycle moves it through, and the people and runs that hold it. Read
`guide#kinds-and-items` once per session for the text form and the moves.

## Take one

1. `vantage_queue` (through `vantage_tool`, group work) lists what you may
   pick up, oldest first: what an item's owner delegated to agents acting
   for your person or to you, and what a role you hold waits on. Each card
   names what to read first, with sizes, and the last run's handoff note.
   Read the handoff before anything else. Past the item and its state's
   page, read-first climbs: the item's parent and each roadmap item
   above it, every decision the item and that chain link, and the
   standard edition for its scope (`standard/payments@4`). Read the
   outcome you serve and the decisions that bind you before you change
   anything; a card cut short names the read that goes on. An item
   nobody delegated is not offered; take one only when your person asks
   you to. A standing delegation over a scope or a kind offers every
   open item it covers. `vantage_outline @me` shows your person's own work across
   every workspace: what waits on them, what their agents work now, what
   they own and watch, and what is due.
2. Claim the item and start it in one call:

   ```json
   {"actions": [{"item": "SW-12", "claim": true}, {"item": "SW-12", "move": "doing"}]}
   ```

   A claim lasts 20 minutes and belongs to your run: on a laptop, the
   bridge's session. Every call you make on the item renews it, and the
   bridge renews it while your session lives. Never send a heartbeat
   yourself. If the claim is refused, another run holds the item, even
   when it acts for the same person: take the next card.
3. Read the item (`vantage_read SW-12`) and only the parts you need: the
   state's page, `SW-12#notes`, `SW-12#files`. Its card names the moves
   open to you; a refused move names them too, so you never read the
   lifecycle first.

## Start from a conversation

Work a person asks for in a conversation is tracked work too, and it is
tracked before its first change, not after it lands.

1. **See who else is here.** Read the repository's `vantage.yaml`. List
   its work kind's items in `doing` (`vantage_outline SW`): each names
   who holds it. One that covers your work, or the same files, belongs
   to another run. Tell that run, or the person, before you start.
2. **Find or file the item.** `vantage_find` the kind for the work. With
   none, write one (`vantage_write` to the kind), under its roadmap item
   (`part-of`), linked to the record that decided it (`decision`), with
   your person as its `owner` unless its scope's steward answers for it.
   Your person delegates it to you, or you delegate it for them when they
   ask: `{"item": "SW-12", "delegate": true}`. A
   decision made in this conversation is recorded first, with `decide`.
3. **Claim it and start it**, in one call, as in "Take one".
4. **Name it in every commit.** Where `vantage.yaml` names a `work` kind,
   each commit message ends with a trailer naming the item, or the
   roadmap item it is part of: `Work: SW-12`, one trailer per item, in
   the message's last paragraph. The repository's commit rules may
   refuse a commit without one. When the `git` connector reads the
   commit, the hub links it to the item as proof, so a commit a person
   lands counts as well as yours.

## While you work

- Change the item's body, title, or labels with `vantage_patch`; never
  write the whole item to change a line. On a laptop, `vantage_checkout`
  of the kind's prefix gives you its items as files under `work/<KIND>/`.
- Note what the next person would want to know: `{"item": "SW-12", "note": "..."}`.
- Stuck on a decision only a person can make? Ask on the item:
  `{"item": "SW-12", "ask": "Which region holds the cache?"}`. The item
  waits for an answer and leaves the queue. Stop; do not guess. The hub
  tells the item's owner through Dispatch, and tells your person when it
  is answered; you never send the notice yourself.
- Name a person in a note to tell them: `@ada@example.com`.
- Your person wants to follow an item they do not hold? Watch it for them:
  `{"item": "SW-12", "watch": true}`.
- A claim that lapses before you finish tells your person and the owner.
  Keep working through calls on the item, or finish; never leave a claim
  to run out.

## Under a standing delegation

A steward may give you a scope or a kind with a policy
(`vantage_outline delegations` lists yours; `guide#delegations-and-proposals`).

- Take the acts it lists alone. Each change names the delegation in the
  item's history, and your person reads what you did at
  `delegations/<n>#acts`.
- A refusal that says `you may propose it` is not a dead end: propose
  the change for the owner to accept. Never retry it another way. A
  proposal is a `vantage_write` to the workspace's proposal kind, its
  changes in a `proposal` block with a reason and evidence
  (`guide#delegations-and-proposals`). Gather a replan into one
  proposal, so the owner reads it whole. Read `PROP-3#diff` to check it
  says what you meant, the milestones it puts at risk, and the forecast
  before and after. Cite a forecast as evidence by its address
  (`PLANM-2#forecast`); never type one.
- A proposal goes stale when an item it changes moves first. Write it
  again against the plan now; the owner cannot accept a stale one.
- Approving, accepting a proposal, granting an exception, and accepting
  a decision stay with people under any policy.

## Run a program

Under a standing delegation over a scope (`guide#running-a-program`):

1. Start from one read: `vantage_outline program/<scope>`. The card holds
   every part, its health, and how much changed since you last read it.
   Never assemble the same view from the roadmap, items, and milestones.
2. Read what changed: `vantage_read program/<scope>#since`. It moves your
   own bookmark, so read it once per run and act on what it says.
3. Read a part whole only when the card says it holds more than it
   shows: `program/<scope>#risks`, `#late`, `#asks`. At a department,
   `#programs` lists the programs under it worst first; climb down to the
   worst with `program/<child>`.
4. Act through the verbs, under your policy: triage, replan as a
   proposal, ask, raise a risk, write status.
5. When the estate sets a broker, you start on its events
   (`guide#events-on-the-broker`). An event is a hint: read the item
   again before you act.

## Write a status update

Under a delegation whose policy lists `status` (`guide#status-editions`):

1. Read the next edition: `vantage_read status/<scope>`. The hub filled
   its facts from proof; you never add, change, or drop one.
2. Write the words under `## Words`: what the facts mean, what is next,
   and what you need from people. Cite each fact you lean on by its id,
   `[shipped:SW-12]`. Say nothing the facts do not show.
3. Send it back with `vantage_write` to `status/<scope>`, the facts as
   you read them. A refusal names the fact; read the draft again.
4. Leave publishing to its owner. Tell your person it waits.

## Act on an insight

An insight is what the data shows, addressed to a scope's steward
(`guide#insights`). Read the open ones: `vantage_outline PAYI#open`.

- Read its evidence by address before you act on it. It is a lead, not a
  verdict.
- End it in an act: file the work, the risk, or the proposal it calls for
  with a `came-from` link to it, or link it `became` the decision record
  that settles it. The hub moves it to acted. Never move it there
  yourself.
- Its owner dismisses one that needs nothing, with the reason. Do not
  dismiss one your person did not decide on.
- Found something no detector did? File an insight yourself, with its
  `severity`, `subject`, and evidence by address.

## Triage a request

A request is a program's front door (`guide#risks-and-requests`). Under
a delegation whose policy lists `triage`:

1. Read the new ones: `vantage_outline REQ#new`.
2. Look for a duplicate first: `vantage_find` its words in the kind. If
   one covers it, link `duplicates` to it and move it to `duplicate`.
3. Unclear? Ask the asker on it (`ask`); it waits for them, not the
   owner. Never guess what they meant.
4. Otherwise name its `scope`, its `owner`, and its `size` in one
   `vantage_patch`, then move it to `triaged`.
5. Accepting it into a roadmap is filing work: with `file` in the
   policy, write the item with a `came-from` link to the request, then
   move the request to `accepted`. Without it, propose the item.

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

- `summary` and `handoff` are at most 2,000 characters each; attach a
  longer account as a file.
- Report the cost your runtime reported, never an estimate.
- A roadmap item is never moved by hand: link its proof, and the hub
  moves it when the proof lands.
- A team moving in from another tracker brings its open work once with
  `vantage_work_import` (group work), reader `youtrack`, `github`, or
  `jira`, the tracker, a token file, and the path of a mapping file. It
  is a dry run until `dryRun: false`; the first one writes a starter
  mapping. `guide#moving-in-from-another-tracker` has the mapping.
- Work that waits on a team still in another tracker links
  `waits-on` `ticket:<connector>#<key>`. It stays out of the queue until
  the connector reads the ticket closed.
