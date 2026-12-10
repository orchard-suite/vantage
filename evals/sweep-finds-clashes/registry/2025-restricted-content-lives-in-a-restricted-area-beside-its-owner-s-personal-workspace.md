---
record: VAN-2025
id: adr:01M8ZGGY6TPFS78ENZK39XH7X2
url: https://hub.example.com/w/vantage/decisions/VAN-2025
title: Restricted content lives in a restricted area beside its owner's personal workspace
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
  at: 2026-12-04T03:10:49.555Z
related:
  - VAN-2023
  - VAN-2024
  - VAN-3106
  - VAN-2015
governs:
  - vantage/vantage box auth
  - vantage/vantage box document-store
  - vantage/vantage box journal-store
  - vantage/vantage box text-space
supersedes: VAN-2022
---

## Context

VAN-2022 put a restricted label on any thing, down to one section of a page. A map of the hub's ways out found about 45: pages, the API, the text verbs, search, the index feed, embeds, guest links, exports, publishing, history, and the journal. Pages are baked into stored bundles and search text, so a section label needs a filter in each of them and a second stored copy for each kind of reader. One missed door leaks, and every door added later must remember the filter.

The hub already has one check every door passes: whether the reader reaches the workspace. A workspace of level restricted (VAN-2015) is already left out for everyone not in it. The person who asked for restricted content asked for a mechanical block on sharing it, not a warning.

## Decision

- **A place, not a label.** Restricted content is what sits in a restricted area: a workspace of level restricted that belongs to one personal workspace and its owner. A page or a passage is restricted by being there. Making it open is moving it out.
- **A part of its person's space.** The area is a kind of workspace of its own, `area`: never a team space, under no scope. Its person sees it only inside their own space, named Restricted, with none of a team space's setup (records, work types, connectors, members). It stays its own workspace underneath so that the one check holds.
- **Off unless an admin turns it on**, per person, for the few who need it. It is not advertised. Where it is off, no page, tool, or answer shows the concept.
- **Unseen by anyone without clearance.** The area is left out of every list, search, count, embed, feed, tree, outline, text verb, working copy, and notice for anyone not cleared, because the workspace check every door calls leaves it out. There is no "withheld" marker.
- **Cleared:** its owner, and agents acting as the owner: their sessions and the personal jobs that act as them (VAN-3106). A job's agent acting as itself does not reach it. Estate reach (admins, org readers) is VAN-2023's.
- **It never leaves the area.** The area takes no grant, guest link, publication, export, bundle, outbound connector, or index outside the hub (such as Microsoft 365 Copilot). The refusal names the act that would allow it.
- **Only the owner moves things out**, in a session, logged with who and why. A background run never does. Anyone who may write there may move things in, agents included.
- **What comes from the area stays there.** A run that read the area writes only into the area, and into the restricted part of its person's journal, for the rest of the run. A write anywhere else is refused, and the refusal names the place to write it instead, so no work is lost. The mark fences where words land, never where a thing leaves from: a marked run still moves a document or a journal passage out of a lower workspace into a restricted one, because a move in puts nothing where more people read. The owner clears a run's mark in a session, logged with why.
- **One journal, two stores.** The area keeps its own days. On the hub's pages the owner reads each day as one: every passage that moved into the area shows where it was written, in a block marked Restricted, and the area's journal lists only the days it wrote. Anyone else reads the open part and nothing more, with no gap or mark. An agent reads the open day alone; it reads the restricted part only by naming the area, which marks its run.
- **A moved passage leaves the open day's history too.** The move cuts the passage from every earlier version of that day, so no version of the open journal still holds it.
- **Marked blocks.** A page in the area may mark the blocks that came from restricted material (`::: restricted`). The whole page is restricted by where it sits; the marks only say which parts to cut.
- **An open copy, never a move, declassifies a page.** Its owner, in a session, asks for an open copy: the hub writes the page without its marked blocks into their personal space as a draft they read before using it. The original stays in the area.
- **One check decides it:** the workspace check every door calls, below the tools and pages, so no prompt or tool can step around it.

### What this means for the code

- `packages/hub/src/authz.ts`: estate reach and a job's own agent leave restricted workspaces out (VAN-2023); the area takes no grant.
- A workspace column that ties an area to its personal workspace, and an admin's switch that makes or retires it.
- The workspace kind `area`, and the Spaces panel and the area's page, which show it inside its person's space.
- Each way out (guest links, publications, exports, bundles, connectors, the index feed) refuses a restricted workspace.
- Moves out of the area: the owner in a session only.
- The run's mark: kept on the run, read by every write it makes. A move reads it for the place a thing goes to, and not for the place it leaves (`packages/hub/src/areas/mark.ts`, `authz.ts`).
- The journal: the owner's page of a day sets each moved passage back in its place, marked; the move keeps where it sat and cuts it from the day's earlier versions.
- Pages: the `::: restricted` block, and the open copy of a page in the area.
- The Spaces panel: Journal is a line of a person's space and of their area, not under More.
- Work: VANR-258.

## Consequences

### Benefits

- Nothing restricted leaks by accident: the one check every door already passes keeps it in, and a door added later inherits it.
- No filter per door and no second stored copy of bundles or search text.
- People without the feature never see it, so Vantage stays a place to share.
- An agent cannot carry restricted text out, whatever its prompt says.

### Costs

- A passage moves into the area rather than staying in its page; the open page loses it, and a reader without clearance never learns it was there.
- A run that read the area cannot write elsewhere until its person clears it.
- The journal read joins two days for the owner.

## Alternatives considered

### A label on any thing, down to a section (VAN-2022 as written)

A filter in about 45 doors, a second stored copy of bundles and search text for each kind of reader, and a rule every future door must keep. One miss leaks.

### Label what a run writes after reading restricted, and never refuse

A label inside an open page needs the same per-door filter. A refusal that names the place keeps the work and lets nothing out.

### A second journal the owner reads apart

Agents and the owner would read two places; the owner reads one day, joined.
