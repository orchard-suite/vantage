---
record: VAN-3043
id: adr:01M8KRFATCYSHCW62FK4NQS2R0
url: https://hub.example.com/w/vantage/decisions/VAN-3043
title: A team shapes its own board from any field, with the cards it asks for and limits on work in flight
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-11-29
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T13:38:52.358Z
related:
  - VAN-3036
  - VAN-3042
  - VAN-3015
  - VAN-3010
  - VAN-3009
amends:
  - VAN-3036
governs:
  - vantage/vantage box item-read
  - vantage/vantage box viewer
amended_by:
  - VAN-3101
---

## Context

A team that moves from Jira, YouTrack, Targetprocess, or Linear runs its day from a board it shaped: columns by state or any field, lanes by owner, parent, or a query, cards that show what matters to that team, and a limit on how much work is in a column. Vantage's lanes look takes its lanes from horizons only (VAN-3036). VANR-51 owes columns by state and adding in place, but not any axis, card fields, or limits.

The strategy run vantage-spm 2026-11-28_21-35 ranked this the second gap.

## Decision

- **A board is the lanes look of a roadmap view, shaped by the view.** The view names its items with a saved query or a query (VAN-3042), its columns by any field, and its lanes by any field or by a list of queries. Horizons stay the default.
- **A team's board is a saved view.** Each team keeps its own, opened by link, and many boards can show the same items.
- **Cards show what the view asks for.** The view names the fields a card shows. The card's state, proof age, and forecast stay available as fields.
- **A drag is the change its cell stands for.** Dropping a card in a column or lane sends the move, label, owner, or parent change that cell means, through the one gate. A cell that stands for no change a person may make refuses the drop. No drag ever types a status proof owns (VAN-3009).
- **Add in place.** A plus in any cell makes an item with that cell's values.
- **Limits on work in flight are a kind's setting**, per state or per a view's column. A column past its limit is marked on every board that shows it. A person's move still lands, so a person is never stopped by a board. The agent queue gives out no item that would pass a limit (VAN-3010), so agents never pile up work in flight.

### What this means for the code

- `packages/model`: the roadmap view's `columns`, `lanes`, `cards`, and `query` fields.
- `packages/hub/src/tracking/`: limits on a kind, read by the queue.
- `packages/viewer/src/roadmap/`: the lanes look from any axis, drag as the cell's change, add in place, and the over-limit mark.
- Work: VANR-62, waiting on VANR-51 and VANR-61.

## Consequences

### Benefits

- Each team keeps the board it is used to, and every board reads the same items.
- Limits slow agents before they pile up work, which matters more as agents do more of the work.
- One look serves a roadmap, a team board, and a personal board.

### Costs

- The lanes look grows from a fixed layout to a configured one, with more cases to test.
- A drag must explain its refusal when a cell means a change the person may not make.

## Alternatives considered

### A board as its own view kind

It would draw the same items as the lanes look a second time. VAN-3036 already chose one surface so drawings never drift apart.

### Hard limits for people too

A board that refuses a person's move gets worked around, usually by moving cards out of the tracker. A mark tells the team; the queue enforces it where it matters, on agents.

### Fixed columns by state only

That is what VANR-51 owes, and it is not enough for teams that lane by owner, parent, or service.
