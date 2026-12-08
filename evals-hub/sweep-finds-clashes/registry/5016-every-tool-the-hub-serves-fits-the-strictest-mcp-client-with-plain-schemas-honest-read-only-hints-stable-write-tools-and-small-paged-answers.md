---
record: VAN-5016
id: adr:01M8RY19AMKKMZDH3BNH945J8D
url: https://hub.example.com/w/vantage/decisions/VAN-5016
title: Every tool the hub serves fits the strictest MCP client, with plain schemas, honest read-only hints, stable write tools, and small paged answers
status: accepted
category: 5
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
  at: 2026-12-01T13:52:15.693Z
position:
  line: Every tool the hub's MCP endpoint serves passes the client schema check, marks only reads read-only, and changes a write tool's definition only on purpose.
  binding: must
  binds:
    - systems
related:
  - VAN-0002
  - VAN-2001
  - VAN-5002
  - VAN-5004
  - VAN-5015
governs:
  - vantage/vantage box hub-mcp
---

## Context

An office chat assistant connects to the hub's MCP endpoint as the person (VAN-2001). It shows a tool marked `readOnlyHint: true` without asking. It asks before a write tool runs, once, and the person may choose Always allow for that one tool; the approval resets when the tool's definition changes. Its schema reader is narrower than the protocol: it fails on a `type` that lists several types, on `$ref`, and on a numeric `exclusiveMinimum`. Its chat fails a large answer with Expired.

## Decision

- **Plain schemas.** No tool input uses a multi-type `type`, a `$ref`, or a numeric `exclusiveMinimum`; an optional value is left out, never typed as null. A test reads every tool the endpoint lists and fails on any of these.
- **Honest hints.** A tool that only reads says `readOnlyHint: true`. A tool that writes never does.
- **Stable write tools.** A write tool's name, description, and schema are pinned by a fingerprint test; a change fails it until its author updates the pin on purpose and says in the release that approvals reset. The journal keeps exactly one journal write tool, `write_journal`.
- **Every write is a version the person can roll back**, so Always allow is safe to give.
- **Small, paged answers.** Every read answers inside the size limit of VAN-5002, names the call for the next page, and a list over dates takes a date range.

### What this means for the code

- `packages/hub/src/mcp/client-schema.test.ts`: the schema check over every listed tool.
- `packages/hub/src/mcp/write-tools.pin.json` and its test.
- Work: VANR-161.

## Consequences

### Benefits

- One endpoint works for every client, with no per-client tool list.
- A person approves a write tool once and keeps that approval across releases.

### Costs

- Schemas lose some precision (no union types, no `$ref`), so the description carries what the type cannot.
- A deliberate change to a write tool costs every person one more approval.

## Alternatives considered

### A separate endpoint shaped for that one client

Rejected. Two tool lists drift, and the next client would need a third.

### Mark write tools read-only to avoid the prompt

Rejected. It lies to the person, and a write without consent is not safe.
