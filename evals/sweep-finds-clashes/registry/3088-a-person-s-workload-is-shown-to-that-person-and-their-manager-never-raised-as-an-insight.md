---
record: VAN-3088
id: adr:01M8SZ6R3271A15PX3A0MR2ZA9
url: https://hub.example.com/w/vantage/decisions/VAN-3088
title: A person's workload is shown to that person and their manager, never raised as an insight
status: accepted
category: 3
decided: 2026-12-01
updated: 2026-12-01
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-01T23:31:57.657Z
related:
  - VAN-3081
  - VAN-3021
  - VAN-3024
  - VAN-3038
amends:
  - VAN-3032
governs:
  - vantage/vantage box item-read
  - vantage/vantage box pages
amended_by:
  - VAN-3094
---

## Context

VAN-3032 named "an owner holding too much" as an insight, and every insight is raised to the steward of its scope. Once a Jira project was mirrored, every assignee with more than eight open items became an insight in the steward's inbox: 29 at once, each a work item that asks the steward to act on someone else's load.

That is wrong in two ways.

- **Who hears it.** A person's load is that person's business, and the business of whoever assigns their work. The steward of the area their items sit in neither assigns it nor can fix it. People already have plenty to do; an item that says someone has too much to do adds to the pile it complains about.
- **What it counts.** Pace was read only from moves made inside Vantage. A mirrored item finishes in Jira, so every mirrored assignee read as having "finished none" and held "weeks" of work without end.

Mirrored work is real work. While a team moves from Jira to Vantage, the items Vantage mirrors are the only place that shows them their whole load. Jira never tells them they are over; Vantage can.

Labor utilization comes later and will lean heavily on the same facts, so the load a person carries is kept as one fact that can grow, not as a detector's message.

## Decision

- **Load is a fact, never an insight.** No detector raises a finding about how much one person holds. A finding that was raised that way ends when its detector is retired, with a note that says why.
- **Load counts every open work item a person owns,** in workspaces that take writes and in mirrored ones alike.
- **Pace counts every item the person finished in the window, on the day it finished:** the day a move made it done, or for an imported or mirrored ticket, the day its tracker closed it (VAN-3038). The window is ninety days, or since the organization's oldest item if that is later.
- **Weeks of work** is open items over weekly pace. A person is over when they hold more than eight open items and more than eight weeks of work; a person who finished none in the window and holds more than eight is over too.
- **The person sees their own load** on My work and in `@me`: open items, how many are mirrored, weekly pace, weeks of work. It is a line to read, not an item to finish.
- **A steward looks when they want to.** Analytics for a workspace, a program, or the estate shows a Load table: each person who owns open work there, with the same numbers, counted only over the workspaces the reader may open (VAN-3081). Nothing is pushed to the steward.
- **The catalog carries it on the person.** Vantage pushes one `vantage_person` entity per person who owns open work, keyed by organization and email, with the same numbers (VAN-3021). It relates to the estate's `person` by email through a relation rule the estate imports, as the Entra pusher's users do. The estate's Orrery opens it only to that person and to the person they report to: the blueprint's access rule lets in no one by grant, and opens each entity to its owners in the roles `person` and `manager`, which the estate's person setting reaches with the paths `<-vantage_person:person` and `<-person:manager.<-vantage_person:person`.

## Consequences

### Benefits

- Stewards' inboxes hold only what they can act on.
- A person moving from Jira sees their whole load in Vantage the day their project is mirrored, with a pace their real history supports.
- A manager sees their reports' load in Orrery beside everything else the catalog knows about them, and no one else does.
- Utilization later builds on one fact that already holds open work, finished work, and pace per person.

### Costs

- Nobody is told when someone is over; the person and their manager must look. That is the point, but a team that wanted the nudge loses it.
- Each estate's Orrery needs three settings before a manager sees anything: the relation rule, the blueprint's access rule, and two `owns` paths on the person setting. Without them only admins see the entity.
- A manager who is not on the hub's Orrery `person` list, or a person with no `manager` relation, leaves that person's load visible to them and admins alone.

## Alternatives considered

### Keep the insight and raise it to the person

The person gets an inbox item about their own load. It still makes a work item out of having too much work, and adds to the pile it describes.

### Raise it to the person's manager

Vantage does not know who reports to whom; the catalog does. A manager would also get an inbox item per report, the same noise moved one level.

### Show load to everyone who can read the person in Orrery

Simplest to set up. A person's workload read by the whole organization invites comparison nobody asked for; the person and their manager are the ones who act on it.

### Count only native items until cutover

Honest about what Vantage measures, but blind exactly when it matters: during the move, the mirrored items are a person's real load, and Jira shows them nothing.
