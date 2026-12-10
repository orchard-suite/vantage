---
record: VAN-3081
id: adr:01M8QNKRR5T6R4B1PS2S0X8E72
url: https://hub.example.com/w/vantage/decisions/VAN-3081
title: Runs and analytics read at three zooms, scoped to what the reader may open, and leave for reports as Orrery datasets
status: accepted
category: 3
decided: 2026-11-30
updated: 2026-12-03
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-01T02:05:49.695Z
related:
  - VAN-0002
  - VAN-3032
  - VAN-3074
  - VAN-2014
  - ORC-0053
amended_by:
  - VAN-2023
  - VAN-3094
---

## Context

VAN-3074 made runs readable, but only one scope at a time: a workspace or a program, with everyone's runs mixed together. A person who works across many workspaces cannot see their own runs in one place. Nobody can see how Vantage is used across the whole estate.

Jira, Confluence, and Linear each have built-in analytics. People who move to Vantage will expect to see how work flows without leaving it.

Reports are already decided. ORC-0053 says reports stay Orrery's, and Vantage keeps no reports of its own. Orrery already reads numbers kept outside its catalog as published datasets. A dataset is one summarised table that a runner reads and prints as JSON. Its access is set in Orrery.

The hub already finds insights over its own data (VAN-3032): runs, flow, waits, and forecasts. Analytics and insights would read the same facts.

Today the hub knows two kinds of reach: an org admin reaches every workspace, and anyone else reaches the workspaces they are a member of. No role reads everything without also being able to change it.

## Decision

- **Runs read at three zooms, with one switch for whose.** A workspace or program (VAN-3074), every workspace the reader may open, and the whole estate. Each zoom shows either the reader's own runs or everyone's. Everyone's means only runs on items the reader may open. The text forms are `runs/<scope>`, `runs/~` for every workspace the reader may open, and `runs/estate` for the whole estate. Each takes `#mine`. The Runs tab draws them with one scope picker and one Mine or Everyone switch, not one page per zoom.
- **The estate zoom is for org admins and org readers.** An org reader is a new org role. It opens every workspace as a viewer and changes nothing. The role only adds read access: it never lowers or removes a role the person already holds in a workspace.
- **One set of counted facts feeds three readers.** These are runs and their items, time to ship, releases, work that came back, and how long asks and approvals waited, each by day, person, agent, and scope. The three readers are the analytics view, the insight detectors, and the datasets. None of them counts on its own.
- **Analytics is the same view at every zoom.** A person sees the same charts an admin sees, counted only over what they may open. It has a text form first, `analytics/<scope>`, with a size limit and the call that reads more (VAN-0002), and the viewer draws that answer.
- **Vantage keeps no reports.** It publishes its facts as summarised tables for Orrery datasets, each table under the size one tool call carries. They are read with a token at the reader's reach (VAN-2014). An `estate` token reach reads them across the estate: it is viewer only, only an org admin or org reader makes one, and it stops working when its maker loses that role. Saved reports, schedules, and sending stay in Orrery (ORC-0053).

### What this means for the code

- `packages/hub`: the org reader role in authorization; `runs/~`, `runs/estate`, and `#mine`; the scope picker and the Mine or Everyone switch on the Runs tab; the facts layer, with the insight detectors moved onto it; `analytics/<scope>` and its view; the dataset tables in the API.
- Guide: reading runs and analytics at each zoom, and wiring the datasets into Orrery.
- The estate's Orrery defines the Vantage datasets with a runner.
- Work: VANR-145 is the outcome, with its parts listed on it.

## Consequences

### Benefits

- A person sees all of their own agent work in one place, and steps out to their teams and the estate.
- Admins and readers see how Vantage is used across the estate, with the same charts everyone else gets.
- Numbers agree everywhere, because the analytics view, the insights, and Orrery read one set of facts.
- Nobody rebuilds a report builder. Custom reports are Orrery's, on Vantage's data.

### Costs

- A new org role touches authorization, which every read passes through.
- Counting must stay fast at the estate zoom. The facts are kept counted, not counted again on every read.
- The datasets are a contract with Orrery. A column change needs a note to the estate's Orrery wiring.

## Alternatives considered

### Build reports in Vantage

This would break ORC-0053 and give reports two owners. People who want saved reports and schedules already have them in Orrery.

### Send only datasets to Orrery and keep no analytics in Vantage

People would have to leave Vantage to see how their own work flows. Jira and Linear users would see a gap, and agents would lose the bounded text read.

### Give admins richer analytics than people

That would mean two views to build and keep in step. Scoping one view to what the reader may open gives everyone the same tool, and keeps access in one place.

### Let admins stand in for readers

An admin can change everything. Someone who only needs to read the estate's numbers should not hold that power.
