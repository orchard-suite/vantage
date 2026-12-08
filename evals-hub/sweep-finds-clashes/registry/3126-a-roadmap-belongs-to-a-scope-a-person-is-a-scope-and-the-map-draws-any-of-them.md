---
record: VAN-3126
id: adr:01M96VAC0Z81E0XQQB6DXD8EY1
url: https://hub.example.com/w/vantage/decisions/VAN-3126
title: A roadmap belongs to a scope, a person is a scope, and the Map draws any of them
status: accepted
category: 3
decided: 2026-12-06
updated: 2026-12-07
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-06T23:34:09.686Z
related:
  - VAN-3053
  - VAN-3086
  - VAN-3108
  - VAN-3036
  - VAN-0002
  - VAN-5002
amends:
  - VAN-3068
  - VAN-3125
  - VAN-5017
governs:
  - vantage/vantage box item-read
  - vantage/vantage box pages
  - vantage/vantage box viewer
---

## Context

A roadmap today belongs to a kind of work in one space. It sits under Boards in the Spaces panel, beside requests and insights. A query roadmap can cross kinds (VAN-3068), but it draws at most 400 items from at most 50 kinds.

People do not work in one program. A person commonly contributes to many programs at once; one reader contributes to more than 70. A team lead carries the work of every program the team serves. Nobody can see that whole plan today. The program view exists; the person view and the team view do not.

The data is mostly there. Each roadmap item already carries the agent at work on it, whether it waits on a person, what it waits on, its forecast, when it ended and how sure that is, and the milestone it works toward. A person's goals already gather across spaces (VAN-3108). Steering already orders work across programs (VAN-3086). Dependency lines, many milestones, a tray, and a navigator are decided (VAN-3053) but not built.

The Desk is where a person works their queue down (VAN-5017). Nothing is where they understand it.

## Decision

- **A roadmap belongs to a scope.** A program, a team, a department, or a person. One read answers the roadmap of a scope, and it obeys reach: a reader never sees an item they could not open, and a personal space's items stay its owner's (VAN-3108).
- **A person is a scope.** Their roadmap has two modes:
  - **Mine:** what they own or hold, what they asked for, their follow-ups and tasks, their agents' claims, the approvals that wait on them, and their goals.
  - **Everything:** every program in every space they belong to, blended into one plan.
- **A team space has the same two modes.** Its Mine reads as **Ours**: all the work that serves the space, at every level, under its scope (else the space alone). Its members' work elsewhere, in their own spaces or other programs, is theirs, never the space's. Its Everything is the plan under its scope, top outcomes first. A person's Mine follows the person; Ours and Everything follow places.
- **A lane is a program.** An item falls in the nearest `program` scope at or above its own scope (else its workspace's), else the program its workspace serves, else its workspace. Each lane counts the open work of any kind it holds, so a lane with work and no outcome shows as a gap. Finished work stays 90 days behind today.
- **Agents read it as text** at `<workspace>#map` and `<workspace>#map:everything`, with `:<lane>` to open one, never through a tool of its own (VAN-5002).
- **Everything zooms by meaning, not by count.** Far out, one lane per program with its outcomes as bars and only the lines that cross programs. Closer, a program opens to its outcomes and their parts. Close, an outcome opens as its path (VAN-3125). The far view draws outcomes, not every item, so the 400-item and 50-kind limits bind only an opened program.
- **The Map is its own surface.** It takes a place on the rail beside the Desk: the Desk is the queue a person works down, the Map is the plan they understand. In a space's panel, **Roadmap** is its own line above Boards and opens the Map at that space's scope. Roadmap kinds leave Boards.
- **Layers on one timeline.** Dependency lines (VAN-3053), milestones, Today, agents at work, approvals that wait on the reader, done history behind Today with its grade, and gaps. Each layer toggles. An agent at work is a still mark, never a looping animation.
- **Gaps are a layer.** An outcome with no parts; open work with no date and no forecast; a wait on something nobody holds; a milestone whose path passes its date; a decision that owes work no roadmap holds; a quiet program (VAN-3086); a goal no work moves. The ones the hub already knows as facts (stale, quiet, blocked, awaits proof) read from those facts.
- **An agent reads the same rows.** The scope roadmap is an answer with a size limit that names the call that reads more (VAN-0002), never a picture.

VAN-3068 stands for a space's roadmap existing with no document; it changes in that the roadmap is its scope's Map, not its Work tab. VAN-3125 stands for the outcome timeline and path; it changes in that a roadmap kind is no longer a board. VAN-5017 stands for the Desk and the panel; the rail gains the Map.

### What this means for the code

- `packages/hub/src/tracking/roadmap-view.ts`: a scope roadmap read, for a person, a team, or a program, answering outcomes first and parts on request.
- `packages/viewer/src/roadmap/`: Mine and Everything, the zoom by meaning, and the layers, on the one timeline.
- `packages/app/src/frame/`: the Map on the rail, and the Roadmap line in the panel.
- `packages/layout/src/roadmap/` and `packages/render/`: the export draws the same.
- Work: the VANR outcome this record links, with VANR-75 first.

## Consequences

### Benefits

- A person sees their whole plan across every program in one place.
- A team lead sees what the team carries and where it slips.
- The roadmap stops competing with request and insight boards for a spot.
- One read and one surface serve a program, a team, and a person, so a new level needs no new view.
- Gaps make missing planning visible before it turns into a missed date.

### Costs

- The rail gains an entry.
- The scope read must stay fast across many programs: it needs a rollup to outcomes, not a scan of every item.
- Roadmap kinds leave Boards, which moves a habit people have.
- The gaps layer adds reads that do not exist yet.

## Alternatives considered

### Keep the roadmap a board and add saved views

Add Mine and Everything as saved queries on the roadmap board. Rejected: it keeps the 400-item and 50-kind caps, keeps the roadmap in second place among boards, and gives a person no home for a plan that spans spaces.

### A personal roadmap kind that copies items in

A kind in the personal space whose items mirror the person's work. Rejected: copies drift, and the plan already lives in the items; a read of a scope draws it live.

### A bigger cap

Raise the 400 and 50 limits. Rejected: thousands of bars on one calendar cannot be read, and the read gets slow. Zoom by meaning answers the reader's question at each distance.
