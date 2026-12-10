---
record: VAN-3014
id: adr:01M847JDFXZ4WAMKWZNYWA1253
url: https://hub.example.com/w/vantage/decisions/VAN-3014
title: A Topic Document Keeps a Decision Log, and Only a Decision Changes It
status: accepted
category: 3
decided: 2026-11-22
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-23T12:54:51.070Z
related:
  - VAN-5004
  - VAN-3012
governs:
  - vantage/vantage box decisions
---

## Context

| | |
|---|---|
| **Decision Date** | 2026-11-22 |
| **Decision Maker** | ada@example.com |
| **Last Updated** | 2026-11-22 |
| **Decision Id** | 7f91b154-1cdb-429d-98dd-8f84dae27d7d |

Standards, access models, and concepts are settled in conversations. No
repository holds them, so the knowledge stayed in a chat. Agents that
capture everything would grow a document by a paragraph per chat.

## Decision

- A topic document sets `docs.kind` (standard or concept) and names no
  repository.
- It keeps a `decision-log` page: one entry per decision, with the date,
  what was decided, why, and when to undo it, citing a decision record
  where one exists.
- Every agent is told on connect: before you say how a system or standard
  works, find it in Vantage; when a decision changes it, patch the
  smallest part now wrong.
- Only a decision changes a topic document.

### Audience

Anyone writing the agent instructions or the guide on documents with no
repository.

### Purpose

Settles how knowledge that comes out of conversations, with no repository
to hold it, reaches a document and stays small.

### What this means for the code

- `packages/mcp/src/instructions.ts` carries the line, inside the
  instructions budget (`5004`).
- `guide#docs-that-stay-true` holds the convention.

### Verification

The agent-cost benchmark measures the instructions against their budget.

## Consequences

- An agent in any repository finds the standard it is about to explain.
- Over-capture is held off by a rule the agent reads, not by a check.
