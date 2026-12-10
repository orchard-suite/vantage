---
record: VAN-3037
id: adr:01M8HV7FMKAD7K12DS66QRRWHT
url: https://hub.example.com/w/vantage/decisions/VAN-3037
title: A Person Names a Commit as Proof, and the Git Connector Checks It
status: accepted
category: 3
decided: 2026-11-28
updated: 2026-11-28
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T19:48:32.014Z
related:
  - VAN-3026
  - VAN-3009
amends:
  - VAN-3026
governs:
  - vantage/vantage box git-connector
  - vantage/vantage box item-write
  - vantage/vantage box proof-rework
amended_by:
  - VAN-3059
---

## Context

ADR-3026 links a commit to an item only from a `Work:` trailer, and the link verb refuses a commit named by hand. Work landed before trailers existed, or in a commit whose message forgot the trailer, can then never be proven by the commit that did it. Its item stays undated or only reported done, and the roadmap timeline (ADR-3036) has no landing time for it. The rule existed so a typed hash could never stand as proof unchecked.

## Decision

- **A person or an agent may name a commit as an item's proof** by repository and hash: `commit:<host/owner/name>@<sha>`, with no time.
- **The hub never trusts the name.** The hub holds no forge credential; the git connector that reads the repository does. So the check rides on that connector's next run, queued at once when the hub schedules it: the commit exists, and it is on the branch the connector reads. A good commit is linked then, with the landing time the forge reports, in the same target form a trailer makes. A commit the forge does not have, or has only on another branch, comes back as a note on the item saying why.
- **A checked commit is proof like a trailer's.** It puts an item under way, and never ships it by itself (ADR-3026).
- Refused at once: a target that is not `commit:<host/owner/name>@<sha>`, one that types a time, and a repository no git connector reads, with a word to connect it first.

### What this means for the code

- The forge reader gains a check that a commit is on a branch (GitHub compare, GitLab refs).
- The link verb takes a commit target with no time and records a pending check; the git connector's config carries the pending checks and its batch answers them, through the same path as trailer links.
- Work: VANR, "Old work gets real dates: imported tickets, checked commits, attested dates".

## Consequences

### Benefits

- Work done before trailers, or without one, is proven by the commit that did it, with its real landing time.
- Proof stays proof: every commit link was read by a machine.

### Costs

- A hand-named commit links on the connector's next run, not in the link call, and a bad one is answered as a note on the item rather than a refusal.
- A repository must be connected before its commits can be named.

## Alternatives considered

### Keep hand-named commits refused

Old work would stay undated, and a forgotten trailer could never be put right.

### Take the hash and a typed time as given

A typo or a wrong date would stand as proof, which ADR-3009 exists to prevent.
