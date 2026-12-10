---
record: VAN-2009
id: adr:01M8G2GT40CMRH44Z3VDEQKXH9
url: https://hub.example.com/w/vantage/decisions/VAN-2009
title: An agent acts as itself for a person, and a claim belongs to one run
status: accepted
category: 2
decided: 2026-11-27
updated: 2026-12-07
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T03:17:28.825Z
related:
  - VAN-2006
  - VAN-2001
  - VAN-2005
  - VAN-3010
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-3074
---

## Context

An agent signs in through the hub's OAuth grant (VAN-2001) and gets an ordinary personal token. The hub then sees the person, not the agent. VAN-2005 already says an agent acts under its own identity, but nothing builds that. Two things follow. Every event an agent makes reads as the person's own act, so nobody can tell what an agent did. And a claim belongs to a user, so two agent sessions working for the same person both pass the lock: the second claim sees its own user and renews the first. The lock VAN-3010 promises holds only between different people.

## Decision

- **An agent is its own principal, acting for one person.** The hub keeps an agent row: a name the person gives it (or the client's name), the machine or runtime it runs on, and the person it acts for. Each OAuth grant and each device-flow sign-in names its agent. A token from either carries both: the agent, and the person it acts for.
- **An agent can do what its person can, and no more.** Its reach is the person's reach. A person may narrow an agent to some workspaces or kinds. A person disconnects an agent on the Account page, which ends its tokens at once.
- **Every event records both.** The history reads "claude-code on laptop-1 for ada@example.com". A person's own act records no agent. The audit log does the same: every audit row names the caller's agent, its run, and a background run's kind, read from the caller itself and never from what one write chose to pass in, so a job's acts read as that job's.
- **A claim belongs to one run.** A run is one working session of one agent, with an id the agent or its bridge sends with each call in the `X-Vantage-Run` header. The hub's `/mcp` keeps no session state, yet it names each connection as it starts: its answer to `initialize` carries an `Mcp-Session-Id`, the header's run when the caller sent one, else a new id. A client sends that id back on every call, so a client that cannot name its own run still has one per connection. The run header wins; the connection's id is the run when no header names one, and it is never a job's run, since the hub named it. A claim names the run, the agent, and the person. A second run is refused while the first claim lives, even when both act for the same person. A call from the same run renews, as before.
- **The bridge sends its session as the run.** On a laptop the bridge names the run when its session starts, by the agent runtime's own session id when the runtime has one (so an estate's cost meter knows the run by the id it already counts, ORC-4010), else by a new id, and renews that run's claims while it lives. An agent with no bridge sends its own run id, or keeps the connection's. With neither, the agent is the run; with no agent either, the person is. A run that is the agent alone makes every session of that agent one run: one session's restricted-area mark (VAN-2023) then fences them all, which the connection's id prevents.
- **The lifecycle's moves judge the person, and a move can also refuse the agent.** A role names people and teams, as before. A move that says `people: true` is refused to an agent, so a person makes it themselves.

## Consequences

- Two agents for one person can no longer take the same item. That is the lock people expect.
- A board and a card can show who works an item now: which agent, for whom, until when.
- An agent's cost and time per run roll up to its person and its item.
- Grants made before this change carry no agent. Each becomes an agent named after its client on its next refresh. A device token made before this change names none until its machine signs in again.

## Alternatives considered

### Keep the person's identity and add a run header

It fixes the lock but leaves the history unable to say an agent acted, and leaves a person no way to see or end one agent.

### A separate service identity per agent

An agent with its own rights would drift from its person's, and nobody would answer for what it does. An agent always answers to a person.
