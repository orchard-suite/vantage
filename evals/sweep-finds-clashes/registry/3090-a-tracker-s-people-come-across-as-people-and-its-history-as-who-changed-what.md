---
record: VAN-3090
id: adr:01M8VEGF61PKPW4FRTZSN3F69D
url: https://hub.example.com/w/vantage/decisions/VAN-3090
title: A tracker's people come across as people, and its history as who changed what
status: accepted
category: 3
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
  at: 2026-12-02T13:18:39.277Z
related:
  - VAN-3076
  - VAN-3024
  - VAN-3006
  - VAN-3007
  - VAN-3027
  - VAN-3078
amends:
  - VAN-3024
  - VAN-3076
governs:
  - vantage/vantage box connector-kinds
  - vantage/vantage box event-fold
  - vantage/vantage box item-read
  - vantage/vantage box item-write
  - vantage/vantage box pages
  - vantage/vantage box sources
---

## Context

A mirrored Jira ticket names the people who did its work: who reported it, who it is assigned to, who wrote each comment, and who changed each field and when. In a mirror today none of that shows. The owner reads Nobody, the asker reads nobody, and every timeline line reads "a person": the mirror itself, writing as its connector.

The mirror places a ticket's people only on accounts the hub already has, matched by email or by a line in the mapping. Most people in a Jira project have never signed in to the hub, and Jira hides most people's email from its API, so almost nobody matches. A person who does not match is dropped, name and all. The mirror also never sets the asker, and it reads the fields as they stand now, never Jira's change log, so the hub cannot say who changed what. The list of what the mapping could not place is rewritten by every run, so a run that read nothing new empties it.

VAN-3024 already has a person who is named before they sign in: a pending person, who owns what names them, and whose first sign-in by any of their addresses makes the row theirs.

## Decision

- **Every person a ticket names is a person in the hub.** The mirror and the import place a ticket person on the hub person the mapping or their email names, as before. One nobody holds becomes a pending person (VAN-3024), shown by the name the tracker gives them and known by their tracker account (`tracker:<site host>/<account id>`), and by their email when the tracker or the mapping gives one. The next ticket that names them finds the same person. A mapping line of `~` still leaves a person out, and a tracker's own system account is never a person.
- **A tracker person joins their account by email.** When the mapping maps a tracker account to an email, or the tracker starts to give one, the pending person learns that address. Their first sign-in by it makes the row theirs (VAN-3024). Where a signed-in person already holds the address, the ticket's people go to that person from the next read, and a full read moves every item.
- **The named person stays the owner.** An item's owner is always the person its tracker last named. When that person leaves, is removed, or no longer exists in the estate's directory, the item keeps them as its owner; nothing falls back to the steward or to anyone else, and nothing is left blank. A person who has left is reassigned by people, on purpose. The only way to keep a person off an item is a mapping line of `~`, which leaves the item with the owner it already has.
- **Owner, holders, asker, and comment authors carry the person.** The ticket's reporter is the item's asker, in the mirror as in the import, and a change of reporter is a change the mirror reads. A comment's note names its author as its writer, at the time the tracker gives.
- **The tracker's history comes across.** The reader reads each ticket's change log with its fields. Each history entry becomes one `tracked` event on the item, once, by its id in the tracker: who made it, when, and each field it changed, from and to, in the tracker's own words. A value longer than a line is named, not copied. A `tracked` event changes nothing about the item's state (VAN-3006); the `mirrored` event still carries what the item is.
- **The timeline tells what people did.** An entry made by a tracker's history or comment shows that person, at the tracker's time, and the timeline reads in the order things happened. The mirror's own writes show the tracker's name, never "a person". The opening entry says who opened the ticket and when. On an item whose tracker gives history, the timeline leaves out the mirror's own `mirrored` lines, because the history already says each change, with who and when; the log keeps them.
- **What the mapping could not place stays said.** A mirror keeps every value it could not place since its mapping last changed, each with the count from the last run that met it, and a new mapping starts the list again. The mirror's API answer includes its mapping, so an owner or an agent can read why.
- **Mirrors already made read every ticket once more,** so the items they hold gain their people and history.

### What this means for the code

- `packages/connectors/src/trackers/ticket.ts` and `trackers/jira.ts`: a ticket's `history`, read in bulk with its fields.
- `packages/hub/src/auth/people.ts`: a pending person from a tracker account.
- `packages/hub/src/tracking/tracker-people.ts`: one place that turns a ticket person into a hub person, for the mirror and the import.
- `packages/hub/src/sources/mirror.ts`: the asker, `tracked` events, the kept list of what it could not place.
- `packages/hub/src/tracking/state.ts`: the `tracked` event, and the asker on `mirrored`.
- `packages/hub/src/tracking/read.ts`: a connector that wrote as its own app is named, never "a person".
- `packages/hub/src/web/item-timeline.ts`: the people, the tracker's name, and the order.
- Work: the VANR item linked to this record.

## Consequences

### Benefits

- A person reading a mirrored item sees who asked, who owns it, who said what, and who changed what, as Jira shows it.
- Load, My work, and every list by owner count mirrored people the day their project mirrors, before they sign in.
- A person's first sign-in brings them everything they own, with no rewrite.
- At cutover the items keep their whole story, not only their last state.

### Costs

- The hub gains a pending person for each person a tracker names, most of whom may never sign in.
- Each ticket's history is one more read per page of tickets, and one event per history entry.
- A tracker person whose email nobody gives stays a second person until the mapping names their email.

## Alternatives considered

### Keep tracker people as text on each item

The name shows, but nobody owns the item: no load, no My work, no filter by owner, and nothing becomes theirs when they sign in.

### Seed every tracker person as an account before mirroring

VAN-3076 seeds members by hand, by email. Jira hides most emails, so seeding cannot find them, and a person a seed missed would still read as Nobody.

### Replay the tracker's history as ordinary events

It would rebuild the item's state twice, once from the history and once from the mirror, and the two could disagree. A `tracked` event says what the tracker reports without being a second truth.

### Hand an abandoned item back to the steward

The steward would quietly inherit every item whose owner left, which hides who did the work and buries the steward in items they never chose. The owner stays named until a person reassigns it.

### Show the mirror's changes and the history side by side

Each change would read twice, once by the person and once by the mirror.
