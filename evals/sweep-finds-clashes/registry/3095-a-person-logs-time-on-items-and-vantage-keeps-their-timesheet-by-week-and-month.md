---
record: VAN-3095
id: adr:01M8VK8S6XD92468AT2X8QZKJG
url: https://hub.example.com/w/vantage/decisions/VAN-3095
title: A person logs time on items, and Vantage keeps their timesheet by week and month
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
  at: 2026-12-02T14:41:50.295Z
related:
  - VAN-3006
  - VAN-3024
  - VAN-3060
  - VAN-3094
  - VAN-3096
  - VAN-3097
---

## Context

Vantage replaces trackers that keep time on work, the way Targetprocess lets a person enter time on each item and sums it into a timesheet. Organizations also keep an official time system where people report hours each week against charge lines: a project, a task under it, and a code, with hours for each day. A week is expected to reach a set number of hours each workday. People fill that sheet from memory today.

An item's event log is its truth (VAN-3006), and an item has one owner who answers for it (VAN-3024). Agents do work too, but their cost is their runs, not hours.

## Decision

- **Time is an event on an item.** A person logs time on an item: a day, hours, and an optional note. It lands in the item's event log and in the daily counts.
- **Vantage suggests, the person confirms.** While a person holds an item in an active state, Vantage keeps the time as a suggestion. Nothing counts until the person confirms or changes it. Agents log no time.
- **Time off an item has a category.** Meetings, administration, and leave log to categories the organization defines, against a program or none.
- **A charge line comes from the program.** A program names the charge lines of the organization's time system it uses for each period, since those change, for example once a year. An item's time goes to its program's charge line for that day. Where more than one task fits, the person picks one and Vantage remembers the pick.
- **The timesheet is the time system's own shape.** A person's week has one row per charge line (project, task, code, as the time system names them), hours for each day, and totals. A month view and totals by program sit beside it. Planned time read from the time system shows next to logged time.
- **A short day shows.** The organization sets the expected hours for a workday. A person's own capacity may set it lower (VAN-3097). A day under it is marked short.
- **It helps a person fill in the time system.** Sending it there is VAN-3096. Who reads it besides the person is VAN-3094.

### What this means for the code

- `packages/hub/src/tracking`: a time event type and its fold (VAN-3006), suggestions from active holds, categories, and charge lines on a program.
- The timesheet page, its text form, and its tools.
- Work: VANR-208.

## Consequences

### Benefits

- People fill in the official time system from a sheet that is already filled in.
- Time joins the work it was spent on, so analytics read real hours.
- No double entry once submission is turned on.

### Costs

- Programs must name their charge lines, and keep them current each period.
- A suggestion can be wrong. The person must look before confirming.

## Alternatives considered

### Read time only from the time system

The hours would arrive without the work they were spent on, and people would still fill the sheet from memory.

### Timers people start and stop

People forget them. Holding an item already says when someone is working on it.
