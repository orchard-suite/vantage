---
record: VAN-2029
id: adr:01M97F75AC1FKNKSNQR2YCG2J4
url: https://hub.example.com/w/vantage/decisions/VAN-2029
title: Only admins, and the people an admin lets, make team spaces, and New project starts inside a space the person writes
status: accepted
category: 2
decided: 2026-12-04
updated: 2026-12-06
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-07T05:21:56.039Z
related:
  - VAN-2015
  - VAN-2017
  - VAN-3046
  - VAN-3077
governs:
  - vantage/vantage box auth
  - vantage/vantage box pages
---

## Context

A hub can keep team workspaces to admins and the people an admin names (`TEAM_WORKSPACES=granted`). New project still offered everyone "A new space", and the Desk's New project opened on it. A person who may not make spaces was offered an act the hub then refused, or, on a hub left at `everyone`, made a new team space for every small project.

Each team space carries an audience, a scope, a classification level, and a work kind (VAN-2015). A space made by accident spreads work over places nobody owns, and an admin must later archive it (VAN-3077). Most new work belongs in a space that already exists.

## Decision

- **Team spaces are made by admins, and by the people an admin lets.** A hub that wants this runs `TEAM_WORKSPACES=granted`. Everyone keeps their own personal space.
- **New project offers a new space only to someone who may make one.** For anyone else, New project, from the Desk or anywhere, starts the project inside a space the person already writes, their own space by default.
- **A project call with no space is refused** for a person who may not make spaces, and the refusal names the spaces they may write instead.
- **The setting is read in one place**, the check every door calls, so the page, the tools, and the API agree.

### What this means for the code

- New project and the Desk's New project read the setting before they offer "A new space".
- The project call refuses a missing space for a person the hub does not let make team spaces.
- Work: VANR-308 (shipped).

## Consequences

### Benefits

- Nobody is offered an act the hub will refuse.
- Spaces stay few, each with an owner, an audience, and a level someone chose.
- A new project lands where its people already work.

### Costs

- A person who needs a new team space must ask an admin.
- An admin keeps the list of people who may make spaces.

## Alternatives considered

### Let everyone make team spaces

The default. It spreads work over spaces nobody owns, each with an audience and a level picked in a hurry, and leaves admins to archive them later.

### Keep offering a new space and refuse it on submit

The person fills in the form and then fails. The page should offer only what the person may do.

### Make every new project its own space

A project is usually a part of a program's work, not a program. A space per project splits the work and its roadmap.
