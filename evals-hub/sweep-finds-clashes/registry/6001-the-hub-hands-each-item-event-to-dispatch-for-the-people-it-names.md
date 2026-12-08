---
record: VAN-6001
id: adr:01M8G2GTSC744F9Y1PF21B1JHN
url: https://hub.example.com/w/vantage/decisions/VAN-6001
title: The hub hands each item event to Dispatch for the people it names
status: accepted
category: 6
decided: 2026-11-27
updated: 2026-11-30
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T03:17:29.510Z
related:
  - VAN-3010
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-6003
---

## Context

A workspace hands Dispatch its drift, reviews, failed publications, and mentions, and Dispatch delivers them by email, Teams, groups, and chains. Nothing about items reaches anyone. A person learns they own an item, that an agent asked them a question, or that work is overdue only by opening the board. A tracker people rely on tells them.

## Decision

- **Item events become notifications,** through the same path as the others: stored on the workspace, then sent to Dispatch as one event. The hub never delivers a notice itself (VAN-3010).
- **The kinds:** assigned to you, delegated to your agents, a move that waits for you (a review, an approval, a role), a question asked of you, a question answered, a mention in a note, due soon, overdue, a run whose claim lapsed before it finished, and a move the hub made on the item's proof when it landed or reopened.
- **Each goes to the people the item names for it:** the owner, the holders, the asker, the people a waiting move names, the watchers, and the person mentioned. A move the hub made on proof goes to the owner, the holders, and the watchers. Never the person who made the event, and never an agent: an agent's events go to its person only when that person did not cause them.
- **A person watches an item** to hear about it without holding it. A watch is an event like a hold.
- **Due soon and overdue are found once a day** in the estate's time zone, and on any change to `due`. Each is sent once per item and date.
- **A person picks what they hear** on the Account page, per kind of notification. A workspace's own settings still choose its kinds and routes.
- **A kind may start off.** Every kind starts on except drift, which each person turns on for themselves: drift is already on the diagram, and on by default it mailed every reader. Drift goes to each reader who turned it on, alone, and only when a document's disagreements with its sources change (VANR-118).

## Consequences

- An estate with Dispatch tells people about their work in Teams or email with no new service.
- A hub with no Dispatch keeps the list on each workspace and each person's page.

## Alternatives considered

### Dispatch reads the change feed and works out who to tell

Who an item names is the hub's knowledge. Dispatch would have to copy the hub's rules about owners, roles, and watchers, and they would drift.
