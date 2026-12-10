---
record: VAN-6004
id: adr:01M8VXD81XAS9KMSAWWQZDDQWE
url: https://hub.example.com/w/vantage/decisions/VAN-6004
title: An organization may let its notices reach only the people it names, while it rolls the hub out
status: accepted
category: 6
decided: 2026-12-02
updated: 2026-12-02
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-02T17:39:02.315Z
related:
  - VAN-6001
  - VAN-6003
  - VAN-3024
  - VAN-3090
amends:
  - VAN-6003
governs:
  - vantage/vantage box notify
---

## Context

An estate mirrored its Jira projects into Vantage and gave each mirrored item to the person Jira names (VAN-3090). Most of those people have not signed in, and a pending person is never told anything (VAN-3024). A few have signed in, and from then on the hub tells them what their mirrored items do: a due date that comes up, an item that runs late. The estate is not ready for that. Its people have not been told Vantage exists, and a notice about work they still do in Jira would confuse them. Each person picks their own channels (VAN-6003), and an admin cannot change another person's picks, so the hub had no way to hold every notice back while it rolls out.

## Decision

- **An organization may name who its notices reach.** An admin sets a list of people by address. While the list is set, a notice to anyone not on it is not stored, not shown in their inbox, and not sent; the log says it was held back. A person on the list hears what their own channels say, as before.
- **A workspace's own list obeys it too.** A workspace notice goes only to the people of its `to` list who are on the organization's list. A group or a chain in Dispatch can reach anyone, so it is left out, and a workspace whose list leaves no one sends nothing, rather than falling back to Dispatch's own routing.
- **No list means everyone.** Clearing the list returns the hub to each person's own channels. Nothing held back while the list stood is sent later.
- **The admin API holds it:** `GET` and `PUT /api/v1/admin/notices` with `{ "only": ["person@example.com"] }`, and `{ "only": null }` to clear it.

## Consequences

### Benefits

- An estate turns the hub on for its people when it is ready, not when their first item comes due.
- One rule, checked in the two places every notice leaves the hub, covers every kind of notice.

### Costs

- A person held back misses what happened while the list stood; their items still show it.
- An admin must remember to widen the list as people come on.

## Alternatives considered

### Turn off email for the whole hub

It stops the admins' own email too, and the inbox still fills for everyone.

### Set each person's channels to off

An admin cannot change another person's picks, and a person who signs in later starts on the defaults.

### Hold the notices and send them when the list widens

A pile of old notices on a person's first day reads as noise, and their items already say what happened.
