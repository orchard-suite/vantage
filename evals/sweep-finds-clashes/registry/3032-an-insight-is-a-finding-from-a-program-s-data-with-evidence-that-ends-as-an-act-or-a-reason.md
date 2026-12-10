---
record: VAN-3032
id: adr:01M8GAFV5QNYARRST6CBWSVE2S
url: https://hub.example.com/w/vantage/decisions/VAN-3032
title: An insight is a finding from a program's data, with evidence, that ends as an act or a reason
status: accepted
category: 3
decided: 2026-11-28
updated: 2026-12-02
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T05:36:45.749Z
related:
  - VAN-3088
  - VAN-3030
  - VAN-6001
  - VAN-3024
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-3088
---

## Context

The data shows things nobody asked about: a chain held by another team's ticket for weeks, an agent's runs failing on the same item, spend rising on one program, a milestone whose forecast passed its date. They are found by chance today.

## Decision

- **The hub finds insights** with detectors over its own data: flow, waits, forecasts, runs, spend, standards, and the catalog's health where a connector reads it. An agent may file one too.
- **An insight has evidence** (the facts and their addresses), a scope, an owner (the scope's steward), and a severity. A person's own load is never one; it is a fact shown to them and their manager (VAN-3088).
- **It ends in an act:** it becomes an item, a risk, a proposal, or a decision, linked with `came-from`, or it is dismissed with a reason. A finding a person dismissed is not raised again, for the same detector and subject, until its facts change. A finding about how things are set up (a steward that names nobody) ends itself: once it no longer holds, the hub dismisses it with that reason, and raises it again if it comes back.
- **New insights go to the event desk** for their owner, and the program read lists the open ones.

## Consequences

- What the data shows reaches the person who answers for it, and nothing is raised twice.

## Alternatives considered

### Dashboards

A chart waits for someone to look, and records nothing about what was done.
