---
record: VAN-3131
id: adr:01M98C5PMEEVB4Y142NF0S0M19
url: https://hub.example.com/w/vantage/decisions/VAN-3131
title: A run works all it was handed, and its turn ends only where a person must act
status: accepted
category: 3
decided: 2026-12-07
updated: 2026-12-07
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-07T13:47:56.933Z
related:
  - VAN-0002
  - VAN-3129
  - VAN-5035
amends:
  - VAN-3074
---

## Context

A person hands an agent session a bundle of work: a "go" on a plan, a parent outcome with its parts, a list of items. VAN-3074 lets a run keep what it was handed, but nothing holds the run to it. On 2026-12-06 a session was told to build a four-part outcome. It shipped the first part, reported, and ended its turn. The rest sat untouched until the person went looking for it.

VAN-5035 already stops a turn once when the commits a session landed name an item with open Done when lines. That check covers the items a session touched. It never sees the pieces it was handed and did not start. VAN-3129 already works out whose turn each open item is.

## Decision

- **A run works its hand-out to the end.** It works every piece, one after another: claimed, built, landed, finished. Its turn ends only when nothing left is its own.
- **A hand-out names the whole job.** A parent brings its open parts, and an item brings the open items it waits on. A part or a wait that answers to another owner stays out: it is that owner's.
- **The hub says what is left**, at `GET /runs/<run>/left`, for the run's own person. Each open piece lands in one of three lists. `next` is the run's turn. `after` waits on other pieces of the same hand-out. `person` is a person's turn or another run's. Each says why, from the item's next turn (VAN-3129). A parent whose parts are still open is carried by them.
- **The plugin's Stop hook holds the turn open.** At every stop, not only the first, it reads what is left. While `next` holds a piece, it sends the session back with the next pieces, titled and linked.
- **The way out is a person's turn.** An agent that needs an answer, an approval, or a sign-in asks on the item where its kind can. Where the kind has no ask, it adds a `(person)` line to the item's Done when that names who must act. Either makes the turn a person's, and the hook lets the turn end.

### What this means for the code

- `packages/hub`: the next turn reads as a kind as well as a line, and `leftOf` and the `/runs/<run>/left` route.
- `packages/mcp` and `packages/cli`: the reason the turn goes on, and the `left` command.
- Plugin: the `left-check.sh` Stop hook, and the `vantage-work` skill's "Work all you were handed".
- Guide and spec: how a run works its hand-out.

## Consequences

### Benefits

- A person who hands out a plan gets the whole plan, without asking again.
- The rule holds in every session with the plugin, whatever the instructions say.
- A turn that stops on a person says which piece waits on whom.

### Costs

- A session cannot stop early on its own judgment. It must make the turn a person's on the record first.
- Each stop calls the hub once. A slow hub can delay the end of a turn by up to the hook's timeout.
- A hand-out that names too wide a parent holds the session to all of it. The person narrows it by naming parts.

## Alternatives considered

### Instructions alone

Rejected: the instructions already said to finish the work, and a session still stopped after one piece. A rule the harness enforces holds where words did not.

### Extend the landed check (VAN-5035)

Rejected: that check stops a turn once, by design, for items a session touched. A hand-out must hold at every stop and must cover pieces never touched.

### Store a queue of pieces on the run

Rejected: a queue goes stale as items move. The hub works out what is left from the items themselves, as it does for a turn (VAN-3129).
