---
record: VAN-2022
id: adr:01M8ZEH3WBPQMWZNRN6PHHANJK
url: https://hub.example.com/w/vantage/decisions/VAN-2022
title: Restricted content is a label on any thing, turned on per workspace by an admin, unseen and held in its workspace
status: superseded
category: 2
decided: 2026-12-03
updated: 2026-12-03
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-04T02:35:58.211Z
related:
  - VAN-3106
  - VAN-2008
  - VAN-3049
  - VAN-0002
amends:
  - VAN-2012
  - VAN-2015
  - VAN-2018
governs:
  - vantage/vantage box auth
  - vantage/vantage box document-store
  - vantage/vantage box journal-store
  - vantage/vantage box text-space
superseded_by: VAN-2025
---

## Context

A leader's personal workspace holds a few things that must not travel: contract terms, personnel notes, career plans. The rest of the organization has nothing secret, and Vantage exists for transparency and sharing. So restricted content is rare, and it must be impossible to leak by accident, by a person or by an agent.

Three half-ideas covered this. A workspace level (VAN-2015) does nothing on a personal workspace. Sensitive marks (VAN-2012) were planned and never built, and showed a reader a "withheld" marker, which tells them something secret sits there. Bundles (VAN-3049) are the one planned way out. An agent that read restricted text and wrote a summary elsewhere would carry it out, and nothing stopped it.

## Decision

- **One label, on any thing.** A workspace, folder, document, page, or section can be labeled `restricted`. A thing inherits its container's label and can only be raised below it. The label replaces VAN-2012's sensitive marks.
- **Off unless an admin turns it on.** Restricted content is a setting an admin turns on per workspace, for the few people who need it. It is not advertised. Where it is off, no page, tool, or answer shows the concept at all.
- **Unseen by anyone without clearance.** A restricted thing is left out of every list, search, count, embed, feed, tree, outline, text verb, working copy, notice, and Ask answer for anyone not cleared. A page with a restricted section reads as if the section were not there. There is no "withheld" marker.
- **Cleared:** the workspace's owner, and agents acting as the owner: their sessions and the personal jobs installed for them (VAN-3106). Estate reach (admins, org readers) is VAN-2023's.
- **It never leaves its workspace.** No share, bundle, guest link, move or copy to an unlabeled place, export, publication, outbound connector, or index outside the hub (such as Microsoft 365 Copilot) carries it. The refusal names the act that would allow it.
- **Only the owner lowers a label.** Anyone who may write may raise one, agents included. Lowering it is the owner's own act, logged with who and why; an agent may lower one only when its person asks it to in a session. A background run never lowers one.
- **What comes from restricted stays restricted.** A run remembers the highest label it read. Each thing it writes carries at least that label: a section it writes into an unlabeled page is labeled restricted. The write is never refused, so no work is lost, and the owner may lower it.
- **One journal.** A personal journal keeps restricted passages in place as restricted sections. The owner and their agents read one continuous day.
- **One check decides it**, in the read path every door calls, below the tools and pages, so no prompt or tool can step around it.

### What this means for the code

- `packages/hub/src/authz.ts` and the text space: the label, its inheritance, and the clearance check on every read and every way out.
- `packages/model`: a section label in a page.
- The run's high-water mark: kept on the run, read by every write it makes.
- The journal store: restricted sections in a day.
- A workspace setting only an admin sees, and the guide's topic, shown only where it is on.
- Work: the VANR item this record links.

## Consequences

### Benefits

- Nothing restricted leaks by accident: every way out passes one check.
- People without the feature never see it, so Vantage stays a place to share.
- An agent's summary of restricted text stays restricted without the agent having to remember.

### Costs

- Every read and every way out pays for the check, and every new way out must call it.
- A run that reads one restricted passage labels all it writes, so the owner may lower labels by hand.

## Alternatives considered

### A second, restricted journal

The day splits in two, agents read two places, and the journal contract doubles. Rejected.

### Show a "withheld" marker to readers without clearance

It tells them something secret sits there and where. Rejected.

### Restricted on for everyone

Most people hold nothing secret, and the concept would cost them attention and invite over-labeling. Rejected.

### Refuse a write that carries restricted text into an unlabeled place

It throws away the agent's work. Labeling the write keeps it safe and keeps the work. Rejected.
