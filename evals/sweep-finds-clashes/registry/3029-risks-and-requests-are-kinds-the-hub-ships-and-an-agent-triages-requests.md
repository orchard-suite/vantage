---
record: VAN-3029
id: adr:01M8GAFPGYRF5VWM6AE7CHN3PX
url: https://hub.example.com/w/vantage/decisions/VAN-3029
title: Risks and requests are kinds the hub ships, and an agent triages requests
status: accepted
category: 3
decided: 2026-11-28
updated: 2026-11-27
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T05:36:40.987Z
related:
  - VAN-3015
  - VAN-3025
  - VAN-3024
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-2027
  - VAN-3103
  - VAN-3134
---

## Context

A program manager keeps a list of risks and a front door for requests. Neither has a home: a risk written as a work item has no likelihood or impact, and a request filed straight into a team's work skips triage.

## Decision

- **The hub ships `risk`.** Labels: likelihood and impact (1 to 5), exposure worked out from both, a trigger date, and a mitigation in the body. It links `threatens` to items and milestones. Its lifecycle: open, mitigating, accepted, closed, realized. A realized risk links to the item or incident it became. The program read sorts risks by exposure.
- **The hub ships `request`.** Anyone who can see a scope files one, from the hub, from a module, or through the event desk. Its lifecycle: new, triaged, accepted, declined, duplicate. Triage names its scope, its owner, its size, and duplicates, and links the work it became with `came-from`.
- **An agent under a standing delegation triages.** It classifies, finds duplicates, routes to a scope, sizes, and asks the asker when it is unclear. Accepting a request into a roadmap follows the delegation's policy.
- **A kind may build on either,** like any shipped kind (VAN-3025).

## Consequences

- A program's front door and its risk list live beside its work.

## Alternatives considered

### Labels on a work item

A risk is not work, and its lifecycle is not a work item's.
