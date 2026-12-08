---
record: VAN-5027
id: adr:01M9276KVNN8NQYHX6ZHHQWWJ0
url: https://hub.example.com/w/vantage/decisions/VAN-5027
title: Sprout keeps each person's conversations, private to them, and a change links to the one that made it
status: accepted
category: 5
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
  at: 2026-12-05T04:25:37.388Z
related:
  - VAN-5025
  - VAN-5019
  - VAN-2011
  - VAN-3065
  - VAN-5002
amends:
  - ORC-0063
  - VAN-5021
governs:
  - vantage/vantage box pages
amended_by:
  - VAN-5029
---

## Context

ORC-0063 gave each person one conversation a day with Sprout, thrown away when the day ends (points 8 and 9). It reasoned that the hub is not a chat product: the things hold the truth, and the journal keeps the day.

Sprout is meant to be a premium assistant for every person on a hub, with a chat as good as T3 Code's. People doing real work with it need what every such assistant gives: a fresh start when the subject changes, a way back to last week's planning, and two jobs running at once. One conversation a day gives none of these. Work that spans days starts cold each morning, and nobody can see why a change was made once its day is over.

## Decision

1. **A person has as many conversations as they start.** "New conversation" starts one at any time. The dock opens the most recent; Sprout's own page lists them all, newest first, grouped by day.
2. **Conversations run side by side.** One that is working keeps working while the person talks in another. Each shows its state in the list: working, waiting on the person, done, or failed.
3. **A conversation is the person's own.** Nobody else reads it, admins included, and the person deletes one, or all, at any time. An admin sets how long a hub keeps them; past that, they are deleted.
4. **A change links to the conversation that made it.** The version a Sprout change saves names it, and the person who asked follows the link back. This restores VAN-5021's link from a version to its thread, for the asker only.
5. **What lasts is still written on the thing.** A comment is a comment, a note to a run is a note on its item (VAN-3065), and the journal keeps the day. A conversation is how a person got there, never the record of what was decided.
6. **A conversation reads in parts as text** to its owner and their own agents (VAN-5002), so an agent outside the hub can pick one up.

This replaces ORC-0063 points 8 and 9. Everything else ORC-0063 says holds.

### What this means for the code

- `packages/hub`: conversations as a person's own kind of content, each tied to its Claude Code session; the retention an admin sets; the version's link.
- The web app (VAN-5026): the list, new conversation, and states, in the dock and on Sprout's page.
- Work: VANR-52 and ORCR-197.

## Consequences

### Benefits

- A person starts fresh when the subject changes, and picks up last week's work where it stopped.
- Long work in one conversation does not block a quick question in another.
- "Why did this change?" has an answer, for the person who asked.

### Costs

- The hub stores what Sprout read for a person, mail and business text included, until it is deleted. It must be private, deletable, and bounded by the admin's retention.
- More Claude Code sessions to keep, and each must be reachable from every copy of the hub.
- A list of conversations is more interface than one rolling one.

## Alternatives considered

### Keep one conversation a day, thrown away

As ORC-0063 said. Rejected: no fresh start, no way back, no two jobs at once.

### One a day, plus start fresh, thrown away at night

Rejected: work that spans days still starts cold each morning, and a change still cannot say why.

### Conversations shared with the workspace

Rejected: a conversation holds what Sprout read with one person's access, so sharing it would show others what they may not read.
