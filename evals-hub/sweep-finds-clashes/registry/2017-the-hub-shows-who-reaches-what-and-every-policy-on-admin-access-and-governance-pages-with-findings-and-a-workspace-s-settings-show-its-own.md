---
record: VAN-2017
id: adr:01M8QN65TM9R7X59BH8XSFY3SX
url: https://hub.example.com/w/vantage/decisions/VAN-2017
title: The hub shows who reaches what and every policy on admin Access and Governance pages, with findings, and a workspace's settings show its own
status: accepted
category: 2
decided: 2026-11-30
updated: 2026-11-30
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-01T01:58:24.333Z
related:
  - VAN-2015
  - VAN-2014
  - VAN-2010
  - VAN-3017
  - VAN-3018
  - VAN-3075
governs:
  - vantage/vantage box auth
  - vantage/vantage box pages
---

## Context

Who may do what in the hub is spread over workspace grants, teams from the identity provider, the scope tree and its stewards, delegations, automation tokens, the standard's settings, and now ruling policies (VAN-2016). Each has its own place to change it, and none shows the whole. An admin asked "who can accept a record in this program" or "what can this person reach" has to read several pages and work it out.

Orrery, another member of the suite, answers the same need for its catalog with two admin pages: Access, where people, roles, and tokens are managed, and Security, which works out who sees and runs what through the catalog's own access check, lists findings worth a look, and previews a change before it saves.

## Decision

- **Admin, Access.** People (admin, may make team workspaces, disabled, last sign-in), teams with their members and where each came from, every workspace's grants (role, to a person, a team, or the organization, set by hand or by the tree), automation tokens and their reach, delegations in force with the acts they allow, and deputies. A person lookup answers, for one person, every workspace they read or author, every layer where they rule, and every delegation and token they hold.
- **Admin, Governance.** The scope tree with each layer's ruling policy, each field marked with the layer it comes from and every lock; each workspace with its level, owner scope, rulers resolved to people, `needs`, `separate`, and `agents`; the standard's settings (steward gate, exceptions, clash); proposals waiting, oldest first; and recent policy changes with what they were before. An admin edits any layer here, with the preview of VAN-2016.
- **Findings.** The Governance page lists what is worth a look, each with its severity and a link to fix it: a workspace whose rulers resolve to nobody; a ruler or a deputy who is disabled; a team ruler with no members; agents allowed to rule in a restricted workspace; a single ruler with `separate` off, where a person accepts their own proposal; admin rulings for owners in the last 30 days; proposals waiting past their layer's `escalate_days`, or 30 days where none is set.
- **Nothing here decides access.** Both pages read the same functions the gate and the sign-in use, so what they show is what the hub does.
- **A workspace's settings, Authority.** Its owner sees the policy that applies to the workspace, each field with the layer it comes from, who rules its records now, and who reads and authors it, and edits the workspace's own layer.
- **Agents read the same.** The text address `governance` outlines the tree's policies and findings within the answer's size limit, and names the read for more. Ruling policy text stays at `policies` (VAN-2016).

### What this means for the code

- `packages/hub/src/governance/`: the model both pages and the text address read: reach per person, policies per layer, findings.
- `packages/hub/src/web/admin-access.ts`, `admin-governance.ts`, and the workspace settings' Authority tab.
- `packages/hub/src/text`: the `governance` address.
- Guide and spec.
- Work: VANR items linked to this record.

### Answers to the platform's questions

1. **Who uses it?** Admins and workspace owners on pages; agents through `governance` and `policies`.
2. **What is already here?** Every input exists; these pages only read them, and the policy editor writes VAN-2016's policies.
3. **Who acts, and with what authority?** Only admins open the admin pages; a workspace's Authority tab is its owner's.
4. **What bounds a mistake?** The pages decide nothing; an edit goes through VAN-2016's gate and preview.
5. **How does it get there?** Released with the hub.
6. **How is it proven?** Tests on the model and on each finding, and the pages looked at on the home hub.
7. **How will we know it is healthy?** Page timings in the hub's telemetry; findings count in `vantage.governance.findings` by kind.
8. **What does it cost?** One read of the tree and the grants per page load.
9. **How big must it get?** Hundreds of workspaces and people; the page groups and the text answer pages.
10. **Where is it recorded?** This record and the Sign-in and Pages boxes.
11. **How does it end?** The pages are views; removing them leaves every setting in place.

## Consequences

### Benefits

- One place answers who can read, write, and rule anywhere in the hub, and why.
- A risky setting shows up as a finding before it matters.
- An owner configures their workspace without an admin.

### Costs

- Two more admin pages to keep true as new kinds of access arrive. Each new kind must add its row here in the same change.

## Alternatives considered

### One page for all of it

Managing access and reviewing posture are different jobs. Orrery split them for the same reason, and an admin who knows one knows the other.

### Leave it to the text addresses alone

Agents would be served and people would not. A person configuring a program needs the page.
