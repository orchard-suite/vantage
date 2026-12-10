---
record: VAN-3097
id: adr:01M8VK8ST2T00PR3MD9SJQT1S4
url: https://hub.example.com/w/vantage/decisions/VAN-3097
title: Labor numbers come from the organization's time system through a read connector, and Vantage works out utilization beside the work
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
  at: 2026-12-02T14:41:50.908Z
related:
  - VAN-3030
  - VAN-3050
  - VAN-3081
  - VAN-3052
  - VAN-3058
  - ORC-4012
---

## Context

Labor utilization and developer metrics join hours to work: how many hours each person charged, to which program, against their capacity, next to what they delivered. Organizations build this as a warehouse that copies the time system and the tracker side by side and joins them. Vantage already holds the work, every change to it, agent runs, and mirrored trackers (VAN-3052), and turns them into daily counts (VAN-3081). The hours, the charge lines, each person's working calendar, and planned time live in the organization's time system.

## Decision

- **A read connector brings the time system in.** It reads time entries, charge lines (projects and tasks), employees, working calendars, and planned time. It is read only, and each run replaces whole periods. NetSuite is the first. It is a connector like any other (`packages/connectors`).
- **Labor cost leaves as a program total only.** The connector also reads each project's monthly labor cost as the time system computes it, never a rate or a person's cost, and Vantage publishes labor cost by program and month to the catalog for Tally (ORC-4012).
- **Hours join the daily counts.** Hours by person, charge line, program, and day sit with the rest of the counts, and every number is worked out when it is read.
- **Capacity comes from the source.** A person's working hours come from the time system's calendar where it has one, and otherwise from the organization's expected hours. Velocity is never typed in: it is read from measured flow (VAN-3030). A team may still state a planning capacity (VAN-3050).
- **Utilization is hours over capacity,** by person, program, scope, week, and month, beside the work delivered in the same window.
- **People and programs match through the catalog.** A person matches by work email. When a catalog is connected, it carries each person's time system id and each program's charge lines, and Vantage reads them there.

### What this means for the code

- `packages/connectors`: the time system connector interface and the NetSuite connector, with fixture tests.
- `packages/hub`: the hours counts, capacity, and the utilization views and text forms.
- Work: VANR-210.

## Consequences

### Benefits

- One place joins hours to work, with no separate warehouse.
- Numbers are worked out when read, so a rule change needs no reload.
- Access to numbers about people follows the analytics grant.

### Costs

- Vantage holds labor hours, which raises what it must protect.
- Each time system needs a connector.

## Alternatives considered

### A separate warehouse that joins the two

It copies the work out of Vantage, needs its own access rules, and is a second system to run for a small amount of data.

### The catalog as the store

The catalog publishes summaries and current state. It does not keep one row per time entry.
