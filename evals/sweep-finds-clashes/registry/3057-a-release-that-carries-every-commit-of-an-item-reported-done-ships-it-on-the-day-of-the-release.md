---
record: VAN-3057
id: adr:01M8M2XA1E6NZRDPSPY0CHQSY3
url: https://hub.example.com/w/vantage/decisions/VAN-3057
title: A release that carries every commit of an item reported done ships it, on the day of the release
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T16:41:16.075Z
related:
  - VAN-3026
  - VAN-3030
  - VAN-3038
  - VAN-3009
  - VAN-3037
governs:
  - vantage/vantage box git-connector
  - vantage/vantage box proof-rework
amended_by:
  - VAN-3059
  - VAN-3128
  - VAN-3130
---

## Context

VAN-3009 reads status from proof and names "the release that ships it" as proof, and says a new source of proof is connector work. No connector reads releases. A commit that names an item puts it under way and never finishes it (VAN-3026), so an item proven only by commits can be reported done and never ship. On Vantage's own roadmap 40 items sat in reported done with nothing shipped, and the timeline drew all of them as open work.

## Decision

- **The git connector reads releases, the way each repository releases.** `releases` is a tag glob (`v*` by default), `false` for none, or `landing`, for a repository whose release is landing on its branch (a GitOps or docs repository that never cuts a tag). The connector's `releases` holds for every repository; an entry in `repositories` may give one its own rule, `{"repository": "owner/name", "releases": "landing"}`, and a plain string entry takes the connector's. Under a glob, a release is a matching tag whose commit is on the branch. Under `landing`, each commit that names an item is its own release, named after the branch and cut when it landed, so the proof reads `release:<host/owner/name>@<branch>@<at>@<sha>` and an item reported done ships on the day its last commit landed. For each commit that names an item, and each commit a person named as proof (VAN-3037), the run finds the first release that carries it and reports the tag and when it was cut. A commit's first release never changes, so it is kept between runs.
- **A release is proof.** The hub links each release to the item its commit names, once per commit: `release:<host/owner/name>@<tag>@<at>@<sha>`.
- **A release ships what was reported done**, for a kind that draws no delivery path; a kind that draws one is moved by the evidence its states name ([[decision:VAN-3059]]). An item whose only proof is commits ships when it stands in a state that waits on proof (every move out of it is a proof move to done, as `reported` is) and a release carries every commit that names it. A commit alone still never finishes an item, and an item still building stays building however many releases carry its commits.
- **A move made from proof carries the proof's time.** The move's `proven` time is when the newest proof landed: the release, the ticket's close, or the part's finish. The state's since, the timeline, and flow read it, so a release found late ships the item on the day it was cut.
- **History is read once.** A connector run with depth enough to cover a repository's history ships every past item its releases carried, each on its release day.

### What this means for the code

- `packages/connectors/src/connectors/git/`: tags on the forge reader, the first release per commit, `release` on a commit and a checked commit in the batch.
- `packages/hub/src/tracking/`: release links (`release-target.ts`), release proof in `worked.ts`, `proven` on a moved event in `state.ts`.
- `packages/hub/src/forecast/flow.ts`: a cycle ends at its move's proven time.
- `packages/hub/src/tracking/commit-target.ts`: a release or carrier name may hold an `@` (a branch, or a tag such as `@acme/ui@1.2.0`).
- Work: VANR-80, VANR-105.

## Consequences

### Benefits

- An item reported done finishes on its own when its work is released.
- Roadmaps and flow show when work reached people, not when someone noticed.

### Costs

- A run looks up a release for each unreleased commit that names an item: one call while it is unreleased, a short search once it is.
- A repository whose tags are not releases sets its own pattern, and one that releases by landing says so in its entry.
- Under `landing`, a kind's `{release: v*}` evidence never matches; such a kind names the branch (`{branch: main}`) instead.

## Alternatives considered

### Ship on the commit alone

A commit lands work on a branch, not in people's hands. VAN-3026 already refused it.

### Let the owner accept a reported item by hand

Status would be typed again (VAN-3009).

### Treat a repository with no tags as releasing by landing

A repository that has not cut its first tag yet would ship work early. Landing as release is a choice its owner states.

### Name the landing mode as a tag glob such as `*`

A glob matches tags, and a repository with no tags has none to match. A word of its own says what the repository does.

### Match commits to releases by time

A commit made before a release but merged after it would ship early. The forge says exactly which tags carry a commit.
