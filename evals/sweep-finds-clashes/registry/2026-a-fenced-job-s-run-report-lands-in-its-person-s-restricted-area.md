---
record: VAN-2026
id: adr:01M91B7AT0GB2X6PWPHB88TP7K
url: https://hub.example.com/w/vantage/decisions/VAN-2026
title: A fenced job's run report lands in its person's restricted area
status: accepted
category: 2
decided: 2026-12-04
updated: 2026-12-04
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-04T20:16:40.764Z
related:
  - VAN-2025
  - VAN-5022
  - GRF-5014
amends:
  - VAN-2024
---

## Context

A fenced job (`fence: own`) reads what its person keeps in their restricted area. Its runtime sent the run's summary and review list to the catalog, where everyone who reads runs saw them. The runtime now keeps none of those words (GRF-5014). The words still have to reach the person. Before this, they reached the area only when the job's own instructions told its agent to write a report there, so a job that forgot lost them.

## Decision

- **The runtime hands a fenced run's report to the hub that fired it** when the run ends: its summary, what it left, what it asks its person to review, and the files it left. It calls as the run's person, with the run's headers, as the run's own tool calls do.
- **The hub keeps the report as a page in the person's restricted area**, one per run, under a folder named for the job. It writes it only for a run it fired from a fenced install, for that install's person.
- **The Desk links each run to its report.** The catalog gets the page's link and counts, never its words.
- **Nothing in the report leaves the area**, by VAN-2025's rule, like anything else there.

## Consequences

### Benefits

- Every fenced job's report reaches its person, whatever its instructions say.
- The words that must not leave are kept where the fence already holds them.

### Costs

- One more hub route and one more runtime call at a run's end.
- A person's area gains a page for every run; the folder keeps them together.

## Alternatives considered

### Leave the report to each job's instructions

Rejected: a promise in a prompt, and a job that forgets loses its words.

### Keep the words in the runtime and show them there

Rejected: the runtime's readers are its operators, which is the reach the area forbids.
