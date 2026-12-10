---
record: VAN-3080
id: adr:01M8QKJM6V6GPFKG6Q66RA89ES
url: https://hub.example.com/w/vantage/decisions/VAN-3080
title: A Run Is Live While Its Bridge Beats, and a Dead Run Hands Its Work On
status: accepted
category: 3
decided: 2026-11-30
updated: 2026-11-30
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-12-01T01:34:55.343Z
related:
  - VAN-3010
  - VAN-2009
  - VAN-3074
  - VAN-3006
  - VAN-3064
  - VAN-3036
  - VAN-5001
inherits:
  - line: VAN-0005
    stance: builds
    edition: program:vantage@9
governs:
  - vantage/vantage box item-read
---

## Context

A claim is a lock with a timer (VAN-3010). It lasts 20 minutes, and the bridge renews it every five. The hub learns a run died only when the timer runs out, so a crashed agent or a closed laptop holds its item for 15 to 20 minutes. A clean exit is no faster: the bridge stops renewing and never lets go.

A claim belongs to one run (VAN-2009). So a person's own new session on the same machine is refused their own item until the old claim runs out.

The 20 minutes does two jobs with one timer: it says whether the session is alive, and how long a model may think between calls. The bridge already covers the second job, so for a bridged run the timer only has to answer the first, and that is cheap to answer often.

A run that dies leaves little behind. A handoff is written only at finish, so the next run starts from whatever notes exist. The lapse is not an event either: history never says the run stopped, and the notice comes from a sweep.

People see none of this live. The inbox, the item page, and a person's own work are drawn once, and the run they show is only "until" a clock time.

The runs table exists (VAN-3074): one row per run, kept by each event it makes. It is the home for liveness.

This builds to the program standard's link line (VAN-0005): every run, item, and notice it shows is a link.

## Decision

A run's life is a fact the hub keeps, not a timer it waits on.

- **A bridged run beats.** The bridge sends one beat for its whole session every 15 seconds. The beat keeps the run's `seen` time, and renews its half-spent claims as a call on the item does today. A claim a beating run holds is live while its beats arrive.
- **Silence is loss.** A beating run unheard for 45 seconds is lost. A hub pass every 15 seconds ends each lost run's claims with a `released` event that says how: `lost`. A claim past its end, from a run that never beat, ends the same way, as `lapsed`. History says every way a claim ended: `finished`, `released`, `exited`, `lost`, `lapsed`, or `stopped`.
- **A clean exit lets go at once.** When its session ends, the bridge ends the run, and its claims end as `exited`.
- **A lost run that comes back resumes.** A laptop that wakes beats again. Each claim it lost that nobody took is its own again, and history says so. A claim another run took stays theirs, and the woken run is told who holds it.
- **A claim fences.** While a run's claim is live, another agent run's changes to the item are refused and name the holder. A note and a watch still land, since the item is where others talk to the run that works it (VAN-3066). A person may still stop it. VAN-3064 locks people out too when its flow work lands.
- **The same agent resumes first.** For two minutes after a run is lost, lapses, or exits, the item is held for the same agent: the queue offers it to that agent alone, and a claim from another is refused with the time it frees. A person's next session on the same laptop takes over as soon as the old run exited or was lost.
- **A run leaves its place.** The bridge sends the session's git facts with its beat: the repository, the branch, the commit, and how many files are uncommitted. A claim is answered with a resume card when the run before it did not finish: how it ended, its machine and git facts, its last notes, and its handoff. The guide and the claim's answer tell an agent to leave a one-line note at each milestone.
- **A person stops a run.** The item page offers Stop this run to the person the claim is for and to the item's authors. The claim ends as `stopped`, by whom, and the run's next change to the item is refused; it may still leave a note of where it stopped. A stop holds nothing for the stopped agent.
- **Pages are live.** The inbox, a person's own work, and the item page listen on the hub's live channel (VAN-3036). A person's channel hears when an item they own, hold, claim, or watch moves, and when a run of theirs is lost or ends. A page reads again on that signal and never on a beat. A row says what is true: working now, or stopped and held for its agent to resume.
- **A notice comes when it happens.** The pass that ends a lost or lapsed run sends the notice that a run stopped before it finished, in the same step. An exit that left work open sends it too.
- **A run with no bridge keeps the timer.** The hub's `/mcp` keeps no session (VAN-2009), so an agent that talks to it directly never beats. Its claim lasts 20 minutes past its last call on the item, and its row says so.

### Audience

Anyone building the bridge, the hub's tracking, or its pages, and anyone running agents against a hub.

### Purpose

Settles how fast the hub learns a run died, what happens to its claims and its place in the work, and how a person sees it.

### What this means for the code

- `packages/hub`: the runs table keeps `seen`, whether it beats, how and when it ended, and its git facts. A beat route and an end route for the bridge. The pass that ends lost and lapsed claims and sends their notice, in place of the lapse sweep. The `released` event says how and by whom. Item state keeps who may resume and until when. The claim's fence, the hold for the same agent, the resume card, Stop this run, a person's live channel, and live rows on the inbox, own work, and item page.
- `packages/mcp`: the bridge beats in place of its renew loop, sends its git facts, ends its run on close, and takes back what it lost when it wakes.
- Guide and the vantage-work skill: milestones as notes, the resume card, and that a beating run never renews by hand.
- Work: the VANR item filed with this record.

### Verification

Tests for every way a claim ends: a beating run that falls silent is lost within a minute; a clean exit ends its claims at once; a woken run takes back a claim nobody took and is refused one another took; another agent is refused during the hold and the same agent is not; a stop ends the claim and fences the run; a run with no bridge lapses at its end with an event; a person's channel hears each of these. On the deployed hub: close a session and the inbox clears at once; kill one and it clears within a minute.

### Answers for the platform's questions

- Who uses it: agents through the bridge and the hub's tools; people through the inbox, own work, and item pages. One service answers both.
- What is already here: VAN-3010 claims, VAN-2009 runs, VAN-3074 the runs table, VAN-3036 the live channel. This builds on each.
- Who acts: the beat and the end act as the run's agent for its person. The pass acts as the hub. A stop records the person.
- What bounds a mistake: the fence is the hub's own refusal, not an instruction. A run can only beat and end itself.
- How it gets there: the hub and the bridge release together; an old bridge keeps renewing and is treated as a run with no bridge.
- How it is proven: the tests above, and the two looks on the deployed hub.
- How we know it is healthy: the pass logs and counts each claim it ends, by how.
- What it costs: one small call per session every 15 seconds, and one pass every 15 seconds.
- How big: a beat is a row update, not an event; the history grows only when something changes.
- Where it is recorded: this record, and its VANR item.
- How it ends: a hub that drops the beat falls back to the 20-minute claim of VAN-3010.

## Consequences

### Benefits

- A dead run frees its item in about a minute, and a clean exit at once.
- A person's restarted session takes over its own work without waiting.
- The next run starts from where the last one stopped: its branch, its commit, its notes.
- History says how every claim ended, and pages show it as it happens.

### Costs

- Every bridged session sends a call every 15 seconds.
- A network gap longer than 45 seconds loses the claim; the run takes it back when it beats again, unless another took it first.
- Git facts put repository and branch names in the hub of the estate the work belongs to.
- An agent with no bridge still waits out 20 minutes.

## Alternatives considered

### A shorter timer

Renew every 20 seconds with a one-minute claim. Rejected: every renewal is an item event, so history floods, and a model with no bridge loses its claim between turns.

### A held-open stream

The bridge keeps a stream open and the hub ends claims when it drops. Rejected: a closed lid still needs a ping timeout to notice, so it is no faster than beats, and every replica would have to share live connections.

### Fix only the pages

Make the pages live and leave the claim alone. Rejected: pages would show a dead run as working, live.

### Any run of the same person takes over at once

Rejected: two live sessions of one person would take each other's work (VAN-2009). The hold goes to the same agent, and only once the old run is not beating.
