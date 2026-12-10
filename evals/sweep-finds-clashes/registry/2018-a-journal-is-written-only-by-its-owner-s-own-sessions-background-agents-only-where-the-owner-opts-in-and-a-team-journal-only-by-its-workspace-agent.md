---
record: VAN-2018
id: adr:01M8RY0XE3XYP6QJNNYCNQ1FHE
url: https://hub.example.com/w/vantage/decisions/VAN-2018
title: A journal is written only by its owner's own sessions, background agents only where the owner opts in, and a team journal only by its workspace agent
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
  at: 2026-12-01T13:52:03.517Z
related:
  - VAN-2001
  - VAN-2009
  - VAN-2010
  - VAN-2014
  - VAN-3054
  - VAN-3082
governs:
  - vantage/vantage box auth
  - vantage/vantage box document-store
amended_by:
  - VAN-2022
  - VAN-2030
---

## Context

A journal is a person's own account of their day (VAN-3083). A personal workspace can hold more than its owner's interactive work: standing delegations (VAN-2010), routines (VAN-3054), and program agents run there in the background. If any of them may write the journal, the day fills with machine logs and stops being the person's account. A person also needs to know that only a session they started speaks for them.

VAN-2009 already tells callers apart: every token names its agent and the person it acts for, and a run under a delegation acts as the delegation, not as the person.

## Decision

- **A personal journal is written only by its owner, or by an agent acting as its owner in a session the owner started.** That is the person in the browser, an agent signed in through its own grant for that person (a coding agent through its bridge, an office chat assistant through the hub's sign-in, VAN-2001), and the hub's ask agent, which acts as the asker (VAN-3082).
- **Background agents are refused by default.** A run under a standing delegation or a routine, the workspace agent, and an automation token (VAN-2014) are refused a journal write, with a message that names the setting below.
- **The owner may let background agents write, per workspace.** The setting `journal: background writers` on the personal workspace is off by default. Turned on, runs under a delegation or routine in that workspace may write its journal, and each such version names the delegation or routine.
- **A team journal is written only by its workspace agent's journal job** (VAN-3082), when the team has turned the journal on. No person's agent writes it.
- **One check decides it**, at the journal store's write, for every path in: the API, MCP, the pages, and the import.

### What this means for the code

- `packages/hub/src/journal/`: the writer check, reading the caller's person, agent, and run kind from the token (VAN-2009).
- `packages/hub/src/web`: the setting on a personal workspace's settings page; the team switch.
- Work: VANR-162.

## Consequences

### Benefits

- A journal stays the person's own account.
- Every version names who wrote it, so an owner sees what a background writer did and rolls it back.

### Costs

- An agent the person runs headless under their own grant counts as their session; the hub cannot tell it from an interactive one.
- A person who wants a nightly agent to write their journal must turn the setting on first.

## Alternatives considered

### Let any agent acting in the workspace write

Rejected. Background runs would fill the journal, and a person could not trust what it says.

### Refuse background writers with no way to opt in

Rejected. Some people want a nightly agent to write their day; the setting lets them choose it.
