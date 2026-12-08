---
record: VAN-2019
id: adr:01M8SHBNYEW2NV45EBAG66S4CG
url: https://hub.example.com/w/vantage/decisions/VAN-2019
title: An org admin views the hub as another person, read-only, in the browser, and the audit log names the admin
status: accepted
category: 2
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
  at: 2026-12-01T19:29:59.241Z
related:
  - VAN-2017
  - VAN-3081
  - VAN-2014
  - VAN-3024
governs:
  - vantage/vantage box auth
  - vantage/vantage box pages
---

## Context

The admin Access page (VAN-2017) works out what one person reaches: their workspaces, the layers where they rule, their tokens and delegations. It is a table. It does not show what that person actually sees: which spaces their sidebar lists, what their Inbox and My work hold, which records and items open for them, and which buttons they get. Tuning grants, teams, levels, and ruling policies needs that picture. Today the only way to get it is to ask the person for a screenshot.

Orrery, another member of the suite, solved the same need with "view as": an admin picks a person and the whole hub answers as that person, read-only, with the admin still named in its logs. An admin who knows one should know the other.

## Decision

- **An org admin may view the hub as any other enabled person.** From the person's row on Access, their own admin page, or the switcher in the banner, the admin picks a person. From then on every browser request is answered as that person: the same principal the sign-in would make for them, with their own admin and org reader roles, their teams, and their grants. What the pages show is what the hub's own checks give them, because those checks run unchanged.
- **It is the browser's only.** The view is a sealed cookie bound to the admin's own sign-in (session, front door, or the local developer). A token, an agent, and the MCP door never view as anyone; a cookie whose admin is not the caller, or who is no longer an admin, is ignored and cleared.
- **It only reads.** Every request that would change something is refused while viewing, so nothing is ever written in the person's name. The reads that travel as a POST (a preview, a check) pass. A presence beat is dropped, so nobody sees the person in a document they never opened. Browser telemetry is kept in the admin's name.
- **The admin always sees it, and leaves in one act.** Every page carries a banner: who they view as, a switcher to pick someone else, and Exit. Exit and switching act as the admin.
- **It is recorded.** Starting or switching a view writes an audit entry in the admin's name with the person viewed. Every request log line and span names the real admin beside the person.
- **A pending person may be viewed.** A person the hub knows only by an address (VAN-3024) shows what they would reach the day they first sign in, as far as the hub knows it now.

### What this means for the code

- `packages/hub/src/auth/view-as.ts`: the cookie, the swap after authentication, and the read-only door.
- `packages/hub/src/auth/principal.ts`: `viewAs` on the principal, naming the real admin.
- `packages/hub/src/web/`: start, switch, and exit routes; the banner in the frame; View as on Access and a person's page.
- Guide and spec.
- Work: the VANR item linked to this record.

### Answers to the platform's questions

1. **Who uses it?** Org admins, in the browser, while setting up access.
2. **What is already here?** The principal is made in one place per request, and every check reads it; the swap reuses that, so no check changes.
3. **Who acts, and with what authority?** Only an org admin, signed in as themselves. The person viewed authorizes nothing and is told nothing.
4. **What bounds a mistake?** The view writes nothing, a banner on every page says it is on, and the audit log names who looked as whom.

## Consequences

### Benefits

- An admin checks a grant, a team, a level, or a ruling policy by looking at the hub through the person's eyes, not by reasoning over tables.
- No check gains a special case: the swap happens before any of them, so the view is exactly what the person gets.
- Nothing is written in another person's name, and the audit log shows every look.

### Costs

- An admin sees everything the person sees, including their own Inbox and notifications. That is the point, and it is why only admins may, and why every start is recorded.
- A page that writes as it reads would be refused while viewing. Today none does; a new one must keep its writes on POST.

## Alternatives considered

### A header the browser sends, as Orrery does

Orrery's web app is one script that adds a header to every call. Vantage's pages are drawn on the server and linked by plain anchors and forms, so a header would have to be added to every link. A sealed cookie bound to the admin rides every request the same way.

### Letting the admin act as the person

It would put changes, comments, and rulings in the person's name that they never made, and break the audit log's promise of who did what. Seeing is enough to tune access; a change is made as the admin, after Exit.

### A richer Access page instead

A table of reach already exists (VAN-2017). It cannot show a sidebar, an Inbox, a hidden button, or a page that answers 404, and every new kind of access would need a new column. The swap shows all of them for free.
