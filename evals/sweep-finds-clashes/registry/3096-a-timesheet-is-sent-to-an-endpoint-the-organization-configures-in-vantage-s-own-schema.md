---
record: VAN-3096
id: adr:01M8VK8SH7M2RAHN1T3AV5KFGY
url: https://hub.example.com/w/vantage/decisions/VAN-3096
title: A timesheet is sent to an endpoint the organization configures, in Vantage's own schema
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
  at: 2026-12-02T14:41:50.625Z
related:
  - VAN-3021
---

## Context

Once Vantage keeps a person's timesheet, the person should not have to type it into the organization's time system again. Each organization's time system has its own API, approval flow, and rules, and an organization often wants its own service in between to check, map, and route what reaches it.

## Decision

- **Vantage sends to the organization's endpoint, never to a vendor's system.** When the organization turns it on, a person submits a week, and Vantage posts it to the endpoint the organization configures.
- **The schema is Vantage's, versioned.** A submission carries the person, the week, and each row: the charge line's keys as the time system names them, hours per day, and notes. The schema is published with Vantage, and a new version never breaks an old one.
- **The answer comes back.** The endpoint accepts or rejects a submission with a reason, and later reports approved or rejected. The timesheet shows each state.
- **Until it is turned on, nothing is sent.**

### What this means for the code

- `packages/hub`: the endpoint setting, the submit action, the schema, and the status events.
- Work: VANR-209.

## Consequences

### Benefits

- One time entry, in Vantage.
- Each organization keeps control of what reaches its time system.
- Vantage stays free of any one vendor's API.

### Costs

- The organization builds and runs the service behind the endpoint.
- A schema to keep stable across versions.

## Alternatives considered

### A connector that writes to each time system

Vantage would carry every vendor's write API and approval rules, and an organization could not put its own checks in between.
