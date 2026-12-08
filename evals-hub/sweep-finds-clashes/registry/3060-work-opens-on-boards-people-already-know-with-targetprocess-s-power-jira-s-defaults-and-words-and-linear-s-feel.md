---
record: VAN-3060
id: adr:01M8M4D6W4XDB4G5G58N3EYF0S
url: https://hub.example.com/w/vantage/decisions/VAN-3060
title: Work opens on boards people already know, with Targetprocess's power, Jira's defaults and words, and Linear's feel
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T17:07:25.697Z
related:
  - VAN-3044
  - VAN-3043
  - VAN-3009
  - VAN-3036
  - VAN-3042
  - VAN-3024
amended_by:
  - VAN-3071
---

## Context

Vantage has to replace Jira and YouTrack for the people who own the work, not only for the agents that do it. Most of the people moving over know Jira. The owner prefers Targetprocess, and Linear leads on work shared with agents. The industry review already decided the board's model: a board is a saved view whose columns and lanes come from any field, a drag is the change its cell stands for, a plus adds in place, and a kind sets limits on work in flight (VAN-3043). It did not decide what a person sees on day one, or the words.

Today the Work tab's board groups only by horizon, so a shipped item stays in now for good. A kind's states already carry a class (not started, in progress, done, parked), which is what Jira calls a status category and YouTrack a resolved state.

## Decision

One board model, three sources, each where it is strongest.

- **Power from Targetprocess**, as VAN-3043 says: any field on either axis, drag as the cell's change, add in place, limits.
- **Defaults and words from Jira.** Vantage ships its familiar views as saved views (VAN-3043), never as special code:
  - A kind built on work-item opens on a board whose columns are its states, grouped To Do, In Progress, and Done by their class. Its Done column is a query (VAN-3042) for items that finished this week; a team changes the query to change the window. The list always shows the whole history.
  - A kind built on roadmap-item opens on its horizons, as VAN-3036 draws them, because proof moves its states (VAN-3009).
  - Every kind has a Backlog view: a ranked list of what is not yet committed. Backlog is a horizon after later, on the shipped kinds. The agent queue never offers it.
  - The shipped kinds carry a `priority` label with Jira's choices: highest, high, medium, low, lowest.
  - Sprints come only where a team wants them (VAN-3044).
- **Feel and agents from Linear.** Keyboard first, with a command bar. Pages answer fast. A person owns an item and delegates it to an agent (VAN-3024). Work that arrives waits in a triage inbox. A card shows the agent working it now.
- **A person shapes the workflow in the browser.** A form adds and removes states, sets each state's class, and draws the moves. It saves the kind's document, so the lifecycle stays data (VAN-3015), and it refuses a change that would strand items.
- **Vantage's own strengths stay on every board**: status from proof, the forecast and the critical path, and decisions and diagrams beside the work.

### What this means for the code

- `packages/hub/kinds`: `priority` and the `backlog` horizon on the shipped kinds.
- `packages/viewer/src/roadmap/` and `packages/hub/src/web/`: the default saved views per base kind, the Backlog view, add and edit in place, the command bar, and the lifecycle form.
- Work: VANR-51 builds the defaults as the first saved views of VANR-62's model, never as a second board.

## Consequences

### Benefits

- A person from Jira finds their board, their backlog, their words, and a Done column that clears itself.
- Every default is a view a team can change, so a team that wants Targetprocess's freedom has it.
- The board is built once.

### Costs

- VANR-51 waits on the saved view model of VANR-61 and VANR-62, or builds that model first.
- Two words for one idea: Jira's To Do, In Progress, and Done name the state classes on screen, while the text form keeps not-started, in-progress, and done.

## Alternatives considered

### Copy Jira's look and behaviour

Familiar on day one, but it brings Jira's fixed boards and its weak agent story, and drops what Vantage does better.

### Targetprocess alone

The most power, but a blank board asks every team to design its own before it can start. Jira-style defaults give a working board with no setup.

### A second board for work kinds beside the roadmap surface

Faster to ship, but it builds the board twice and the two drift apart.
