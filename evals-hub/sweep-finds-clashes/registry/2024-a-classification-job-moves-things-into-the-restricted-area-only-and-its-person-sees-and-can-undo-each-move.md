---
record: VAN-2024
id: adr:01M8ZEHA0R3FXFVH4P3MMV53R6
url: https://hub.example.com/w/vantage/decisions/VAN-2024
title: A classification job moves things into the restricted area only, and its person sees and can undo each move
status: accepted
category: 2
decided: 2026-12-03
updated: 2026-12-04
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-04T02:36:04.497Z
related:
  - VAN-3004
  - VAN-2025
  - VAN-2022
  - VAN-3106
  - VAN-2018
  - VAN-2012
governs:
  - vantage/vantage box document-store
  - vantage/vantage box journal-store
amended_by:
  - VAN-2026
---

## Context

People write fast, in journals and pages, and will put restricted things in open places. A person who has restricted content (VAN-2025) needs something that finds those passages and moves them into their restricted area (VAN-2025), without being able to leak or move anything out itself.

## Decision

- **The classification job ("Secret Service") is a job template** (VAN-3106), installed by an admin for the people who have restricted content turned on.
- **It runs each night** over what changed in its person's workspace: the journal and pages. It moves pages and passages into its person's restricted area (VAN-2025) where they match the workspace's sensitive patterns or its own judgment.
- **It only moves things in.** It never moves anything out of the area, shares, or writes anywhere outside its person's workspace and area. The hub enforces this on its runs, not its prompt.
- **It may write its person's journal** to move passages into the day's restricted part, as a background writer its install names (amends nothing in VAN-2018: the install turns on its writer setting).
- **Each move it makes is an act its person sees** on the Desk with Undo and Dismiss (VAN-5022). Undo moves the thing back as the person's own act.
- **It reports to its person** when a run ends: what it moved and why, as a restricted deliverable.
- **It writes the restricted reports.** Asked for a status report, it reads the area and writes the report as a page in the area, marking each block that came from restricted material (VAN-2025). An ordinary status job reads only open content and never the area.
- **Its analysis of restricted content stays restricted** by VAN-2025's rule.

### What this means for the code

- A job template in Graft's catalog, with its instructions and a fence on its runs: move things in only.
- Work: the VANR item VAN-2022 links.

## Consequences

### Benefits

- Restricted content ends up restricted even when its writer forgets.
- A wrong move costs one click to undo, and the undo rate says whether the job needs tuning.

### Costs

- A nightly model run per person who has it, metered to them.

## Alternatives considered

### Move passages to a separate restricted journal

VAN-2022 keeps one journal. Rejected.

### Move only by patterns, no model

Patterns miss most personnel and career content. Kept as one input. Rejected as the only one.
