---
record: VAN-3083
id: adr:01M8RY0TD3AEP86XY6WGC32NX2
url: https://hub.example.com/w/vantage/decisions/VAN-3083
title: A personal workspace keeps a journal of one page a day, every write a version its owner can roll back, and a team workspace may turn one on
status: accepted
category: 3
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
  at: 2026-12-01T13:52:00.396Z
related:
  - VAN-0002
  - VAN-0004
  - VAN-3041
  - VAN-3046
  - VAN-3066
  - VAN-3082
  - VAN-5002
governs:
  - vantage/vantage box document-store
  - vantage/vantage box pages
  - vantage/vantage box text-space
amended_by:
  - VAN-3110
  - VAN-3116
---

## Context

People and their agents keep a journal: one Markdown page per day that says what happened, what was decided, and why. Today it lives as files in a git folder, read and written by the journal plugin's tools. A folder on one machine reaches no other client: a chat assistant in an office suite cannot read it, the hub's own ask agent cannot correct it, and a person cannot browse it by date, see who changed a day, or roll a bad write back.

Vantage already holds each person's own workspace, versions every save (VAN-3066), and answers agents through one text space (VAN-5002). A journal is a natural kind of content there. The first person to move brings about 195 day pages, 5.7 MB in all; the largest page is 170 KB.

Questions this work answers:

- Who uses it: the person, in the browser, and the agent sessions acting as them (a coding agent, an office chat assistant, the hub's ask agent). Both doors read one store.
- What is here: the personal workspace, page versions, the text space, the ask agent (VAN-3082). The journal adds a form, not a store.
- Who acts: VAN-2018 says who may write.
- What bounds a mistake: every write is a version; rollback is one act.
- How it is proven: tests on the store and the tools, and the first import's counts.
- Healthy: the hub's existing write metrics, by kind.
- Cost: storage only; no model runs for it.
- Size: hundreds of days per person, pages up to 256 KB.
- Recorded: here.
- How it ends: export is the text form; a journal is pages any reader can take away.

## Decision

- **A personal workspace has a journal.** It is one page per day, addressed by date: `<workspace>/journal/2026-12-01`. A day with no page reads as empty. The journal is a kind of content with a text form (the day's Markdown, unchanged) and an outline (the days, with sizes), so the five verbs reach it with no new verb (VAN-5002).
- **Every write is a version.** Each day keeps its own history: who wrote it, through which agent, and when. A person sees a day's versions, compares two, and rolls back to any one; a rollback is itself a new version, so nothing is ever lost. This is what makes it safe for a client to write without asking each time.
- **A day's revision is the journal contract's revision**: the first 12 hex digits of the SHA-256 of its text, trimmed. A write names the revision it read; a write against a moved day saves nothing and answers the day as it stands (VAN-3066).
- **Vantage shows it as a journal.** The workspace's Journal opens on today, reads one day at a time, moves by day, and browses dates on a calendar that marks the days written. A person edits a day by hand, with the same versions and rollback. Later, the ask panel beside a day corrects or adds to it (VAN-3082).
- **Ops pages sit beside it.** The journal's companion pages (follow-ups, decisions, projects, people) are pages of the workspace's pages documents, at the paths the journal contract uses: a path's first folder names the document, and a page with no folder, or under `_system/`, lives in `ops` (JNL-3001), so the page tools reach them (VAN-5015).
- **A team workspace may turn on a journal.** It is off by default. Turned on, it is written by the workspace agent's journal job, a chief of staff that watches the workspace and writes its day (VAN-3082, VAN-2018). Nobody writes a team journal until that job ships.
- **A day page holds up to 256 KB.** Larger is refused with its size.

### What this means for the code

- `packages/hub/src/journal/`: the day store over page versions, the revision, rollback, and the date outline; the text space resolves `<workspace>/journal/<date>` there.
- `packages/hub/src/web`: the Journal tab of a personal workspace (day reader, date browser, hand editor, history and rollback), and the team workspace's switch.
- `docs/agent-guide.md`: a Journal topic.
- Work: VANR-158, with parts VANR-160 (the journal), VANR-164 (the ask panel), and VANR-165 (team journals).

## Consequences

### Benefits

- A journal reaches every client a person signs in with, not only the machine that holds a folder.
- Every write is a version, so a client may be trusted to write without asking each time.
- No new store and no new verb: a form over what the hub already keeps.

### Costs

- The hub now holds personal diaries, so a personal workspace's privacy matters more; it already reaches only its owner.
- A version per write grows storage; a busy day may take dozens of versions.
- Two stores serve one contract (the folder and the hub) until every estate moves.

## Alternatives considered

### Keep the journal in git and sync it to the hub

Rejected. Two copies drift, and a client that writes the hub would need a write path back to git. One store is simpler.

### A journal as an ordinary document with a page per day

Rejected as the whole answer. A document's version covers every page, so rolling back one day would roll back the others, and a year of days in one document grows every version. The journal keeps each day's history on its own, while reusing the page store under it.

### Team journals written by any member's agent

Rejected. A team journal needs one voice that watches the whole workspace; many agents writing one day produce a log, not an account.
