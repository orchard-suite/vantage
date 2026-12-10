---
record: VAN-3119
id: adr:01M91FDGZVKWXQVDTVB5EHWQ27
url: https://hub.example.com/w/vantage/decisions/VAN-3119
title: An install's budget is an amount over a rolling window, and the runtime reads it back
status: accepted
category: 3
decided: 2026-12-04
updated: 2026-12-04
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-04T21:29:58.005Z
related:
  - VAN-3106
  - VAN-3054
amends:
  - VAN-3082
---

## Context

An install's budget was dollars a month, in the estate's calendar month (VAN-3082). The hub held back a fire past it. The runtime that runs a job has its own cap: each agent template carries a window, an amount over a rolling period such as 30 dollars per 7 days. The two caps never met. The install read-back (`GET /api/v1/installs/{id}`) did not answer the budget at all, so the runtime could not see it.

An admin who wants one install to catch up on a long backlog, once, had no way to lift that install's window. The only lever was the template, which every install of it shares.

## Decision

- **An install's budget is an amount over a rolling window.** `budget` is `{"amount": <US dollars>, "per": "<n>d" | "<n>h"}`, or null for none of its own. `per` is whole days or hours, at most 90 days. The window ends now and reaches back `per`: the same shape as the runtime's template window.
- **The calendar month is gone from install budgets.** A migration turns every budget of `n` dollars a month, on the rows, the install events, and the job rules, into `{"amount": n, "per": "30d"}`. The API takes only the new shape. The organization's cap stays a calendar month.
- **The read-back answers it.** `GET /api/v1/installs/{id}` answers `budget` beside `model`, so the runtime enforces the same window the hub holds fires to. Where the install has a budget, the runtime uses its window in place of the template's; its cap on one run stays the template's.
- **Who sets it is unchanged.** A workspace's owner or an admin sets it with `PATCH /api/v1/installs/{id}`; a rule sets it for the installs it makes.
- **The hub holds a fire past it.** A fire holds back when the install's runs spent its amount within its window, as the catalog's run entries say.

### What this means for the code

- `packages/hub/src/jobs`: one budget module with the shape and its window; the fire's hold, the read-back, the view, and the text form use it.
- A migration rewrites the budget column to the new shape, and the stored events and rule settings with it.
- The jobs page sets an amount and a window; the catalog push carries the amount and the window.

## Consequences

### Benefits

- An admin lifts or lowers one install's window from the hub, without touching the template.
- The hub and the runtime hold the same number over the same span, so a fire the hub sends is one the runtime will run.
- One idea of a window across the suite's job budgets.

### Costs

- Existing monthly budgets become rolling 30-day windows. Near a month's turn, a budget that would have reset now waits for old spend to roll off.
- A client that sends a bare number as `budget` is refused until it sends the new shape.
- Stored events are rewritten once by the migration.

## Alternatives considered

### Keep the calendar month beside windows (`per: month`)

Rejected: the runtime does not know the estate's time zone, so it could not hold the same month the hub holds. Two ideas of a window would live on.

### Take a bare number as dollars a month, beside the new shape

Rejected: two input shapes for one setting, forever, for clients that are all in the suite and change with it.

### Reuse the hub's agent budgets (VAN-3054), with day, week, and month spans

Rejected: calendar spans in the estate's zone, which the runtime cannot hold; and those budgets are on hub agents and routines, not installs.

### A separate window field on the install beside the monthly budget

Rejected: two caps on one install that say nearly the same thing.
