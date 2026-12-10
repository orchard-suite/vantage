---
record: VAN-2028
id: adr:01M928DWJXTVBC6FR3G4WS5JY4
url: https://hub.example.com/w/vantage/decisions/VAN-2028
title: An org admin's own edit keeps a connector's or publication's approval, and one that waits shows on every admin's Desk
status: accepted
category: 2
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
  at: 2026-12-05T04:47:04.275Z
related:
  - VAN-2013
  - VAN-2009
  - VAN-3059
  - VAN-4001
  - VAN-5017
  - VAN-5024
governs:
  - vantage/vantage box sources
---

## Context

A hub can require an admin's approval before a connector's pushes count (`CONNECTOR_APPROVAL`) or before a publication runs (`PUBLICATION_APPROVAL`). A change to a connector's kind, client, or settings, or to what a publication sends or where, took the approval back, whoever made it.

On a hub in daily use, an org admin added one repository to a git connector's settings through an agent. The edit took the approval back. The connector read nothing for about 13 hours, and work that had landed showed no proof. Nobody was told: a waiting connector showed only as a count on the Admin page, which nobody opens to find work.

The approval exists so that what comes in and what goes out passes an admin. An admin who edits a connector is the person who would approve it. Taking the approval back from them asks them to approve their own edit, and they rarely know they must.

## Decision

- **An org admin's own edit keeps the approval.** When the person who changes an approved connector or publication is an org admin, it stays approved. A pending one stays pending: only the approve act approves it. An agent acting for an admin acts with that admin's role (VAN-2009), so its edit keeps the approval too.
- **Any other edit takes it back**, as before: a change to a connector's kind, client, or settings, or to what a publication sends or where, by someone who is not an org admin.
- **Every edit is in the audit log**, with who made it and whether it took the approval back. An admin's edit that kept the approval says so.
- **A waiting connector or publication is a row on the Desk.** Every org admin sees it in the Approve lane (VAN-5017), with its workspace and who changed it last. The row approves it in place, and leaves the Desk once it is approved or stopped.
- **A stopped one stays stopped.** An admin's edit never starts a connector or publication an admin stopped.

In the code, the connector and publication saves keep the approval for an admin, and the Desk queue draws the waiting row. The work is on the roadmap item linked to this record.

## Consequences

### Benefits

- An admin's routine change never silently stops a feed.
- A change that does need an approval reaches the people who give it, where they already look.
- The gate still holds for everyone else: nothing new comes in or goes out without an admin.

### Costs

- An admin's edit is never looked at by a second admin. The audit log is the only trace.
- The Desk gains one more row form, and every admin sees every waiting connector, not only their own spaces'.

## Alternatives considered

### Keep taking the approval back on every edit, and only tell admins

Rejected. It keeps the outage for every admin edit and adds a round trip that asks a person to approve their own change.

### Keep the approval on a settings change, take it back only on a kind or client change

Rejected. A settings change is where what comes in changes: a new repository, a new query. A non-admin's edit there must still pass an admin.

### Let the author of the connector keep the approval

Rejected. The gate is there because authors are not trusted to choose what comes in on their own. VAN-2013 keeps the one who submitted work from approving it; an author keeping their own approval would undo that here.

### A notice by mail or chat instead of a Desk row

Rejected. The Desk is where an admin's waiting acts live (VAN-5017), and a row leaves on its own when the thing stops waiting. A notice goes stale and needs its own read state.
