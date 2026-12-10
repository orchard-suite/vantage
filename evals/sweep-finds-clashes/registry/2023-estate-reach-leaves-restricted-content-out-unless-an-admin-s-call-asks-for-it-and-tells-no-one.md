---
record: VAN-2023
id: adr:01M8ZEH70T7K2N3YHRSRXNJHKN
url: https://hub.example.com/w/vantage/decisions/VAN-2023
title: Estate reach leaves restricted content out unless an admin's call asks for it, and tells no one
status: accepted
category: 2
decided: 2026-12-03
updated: 2026-12-03
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-04T02:36:01.427Z
related:
  - VAN-2019
  - VAN-2014
amends:
  - VAN-3081
governs:
  - vantage/vantage box auth
  - vantage/vantage box hub-mcp
  - vantage/vantage box rest-api
---

## Context

An org admin reaches every workspace, and an org reader reads every workspace (VAN-3081). A search across the hub already leaves other people's personal workspaces out, and naming one looks there (VAN-5008). But the doors that decide access by estate reach (opening a workspace by name, estate analytics, a token over the whole estate) open every workspace, so without a rule they would open everyone's restricted content (VAN-2022) too. Yet an organization must be able to look: HR or a manager may need to see an employee's restricted area, and alerting that employee would defeat the purpose.

## Decision

- **Ambient reach skips restricted content.** A read under estate reach (an org admin's or org reader's, by any door: the API, MCP, search, a token) leaves restricted content out, as it does for anyone without clearance.
- **An admin asks for it on purpose.** An admin's read that names restricted content explicitly (a flag on the call, or the admin console) returns it. An org reader has no such path.
- **The owner is not told.** The audit log keeps every such read, with the admin and what was read. No notice goes to the owner.
- **Admins keep their role in personal workspaces as today.** Only restricted content needs the explicit ask.

### What this means for the code

- `packages/hub/src/authz.ts` (`readsEstate`, `listWorkspaces`): estate reach excludes restricted unless the call asks.
- The read routes and MCP tools: one explicit flag an admin may send; refused for anyone else.
- The audit log entry.
- Work: the VANR item VAN-2022 links.

## Consequences

### Benefits

- An admin's agent never pulls restricted content into everyday answers by accident.
- The organization keeps a way to look when it must, on the record.

### Costs

- An admin who needs to look must ask for it each time.

## Alternatives considered

### Logged break-glass that tells the owner

Telling the owner defeats an HR or manager review. Rejected.

### No admin path at all

An organization must be able to review an employee's content. Rejected.

### Estate reach sees everything, as today

An admin's agent would return everyone's restricted content in ordinary queries. Rejected.
