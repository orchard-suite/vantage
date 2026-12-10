---
record: VAN-3026
id: adr:01M8G2GTZH1W236AWFZRZ8JY0D
url: https://hub.example.com/w/vantage/decisions/VAN-3026
title: A commit names its item, and the hub links it as proof from any forge
status: accepted
category: 3
decided: 2026-11-27
updated: 2026-11-29
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T03:17:29.706Z
related:
  - VAN-3009
  - VAN-3010
  - VAN-3013
  - VAN-2007
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-3037
  - VAN-3059
  - VAN-3098
  - VAN-3136
  - VAN-5035
---

## Context

A roadmap's status is read from proof (VAN-3009). An agent that lands work says so in its finish call, but a commit a person lands, or an agent that forgets, leaves nothing on the item. The git connector reads GitHub only, so an estate whose code lives on GitLab gives the hub no history at all. An agent picking up an item reads its card, its state's page, and its files, but not the roadmap item it serves or the decisions it must follow.

## Decision

- **A commit names its item** with a trailer, `Work: SW-12`, one per item. Any common form counts as well, in the commit, its branch, or its pull request ([[decision:VAN-3059]]). The git connector reads trailers from every commit it reads, and the hub links each commit to its item as proof, with the repository, the hash, and the time it landed. A key no item has is reported on the connector's run, never guessed. A commit says work landed: it puts an item, and a parent through its part, under way, and never ships it by itself.
- **The git connector reads GitLab too.** A forge is a setting: GitHub or GitLab, cloud or self-hosted, each with its own sign-in. GitLab signs in with a token held as the connector's secret (VAN-2002).
- **The queue's read-first climbs.** After the card and the state's page, it names the item's parent and each roadmap item above it, every decision the chain links, and the standard edition for the item's scope, each as an address with its size.

## Consequences

- Work shipped by any route counts toward the roadmap.
- An agent starts with the outcome it serves and the rules that bind it, and spends nothing to find them.

## Alternatives considered

### Only the finish call carries proof

It misses every commit a person lands and every run that ended badly.
