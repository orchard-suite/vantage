---
record: VAN-3070
id: adr:01M8N1PNWSD3B8SP06YTY2SN8R
url: https://hub.example.com/w/vantage/decisions/VAN-3070
title: A landing whose release pipeline passed release-damnit verify is proof the hub checks itself
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-11-29
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-30T01:39:24.669Z
related:
  - VAN-3009
  - VAN-3026
  - VAN-3037
  - VAN-3057
  - VAN-3059
  - RD-5004
governs:
  - vantage/vantage box git-connector
  - vantage/vantage box proof-rework
---

## Context

A roadmap item ships when the hub can check its proof itself (VAN-3009). Today that proof is a part or an item that is done, a box a connector sees, a ticket a connector reads closed, or a release that carries every commit (VAN-3057). Many repositories never cut a tag: they release from a pipeline on each landing, and that pipeline's first step is `release-damnit verify` (RD-5004). It checks that the commit carries a landing proof: a signed statement that the repository's check passed on exactly that tree. A green run of it is the strongest evidence an estate has that the work landed checked and released.

The git connector proves a commit landed on its branch (VAN-3037), but it cannot see that the commit's pipeline passed verify. An item whose done line is "a landing passes `release-damnit verify` on a real pipeline" can then only be reported done, and it never ships, because no machine reads the thing it names.

## Decision

- **A person or an agent names a pipeline as proof**: `{"rel": "proof", "target": "pipeline:<host/owner/name>@<sha>"}`, the repository and the commit, never a time or a run id. The hub never trusts the name. Like a named commit (VAN-3037), it hands the check to the git connector that reads the repository.
- **The git connector reads the commit's pipelines on its next run**, on GitHub (Actions workflow runs for the commit) and on GitLab (pipelines for the commit). For a pipeline that finished green, it reads the logs of its jobs that succeeded, release jobs first, for the line `release-damnit verify` prints when a proof holds: `release-damnit verify: <commit> landed by <signer> at <time>: "<check>" passed on tree <tree>`. The line counts only when its commit is the one named.
- **What the run reports.** Verified, with the pipeline, the time it finished, and the check the proof names; running, while a pipeline for the commit has not finished, or none has started yet within a day of the landing; or why not: the commit is not on the branch, every pipeline failed, a green pipeline printed no verify line for the commit, or the forge would not show pipelines or logs to the connector.
- **The hub links what was verified**: the commit, as a named commit is linked, and `verified:<host/owner/name>@<pipeline>@<at>@<sha>`, once. While a pipeline runs, the check is asked again on each run. Any other answer comes back as a note on the item saying why, and the check ends; naming it again asks again.
- **A verified pipeline is a named piece of proof that is done**, like a part that is done or a box a connector sees. An item whose proof holds parts, boxes, or verified pipelines is done when every one of them is done; the commits that name it still put it under way and never finish it alone. A verified pipeline is never named by hand as `verified:`; only the hub links one.
- **Pipelines stay free of Vantage** (VAN-3059). The forge already holds the pipeline and its log; the connector reads them and never calls back.

### What this means for the code

- `packages/connectors/src/connectors/git/`: pipelines, jobs, and a job's log on the forge reader for GitHub and GitLab; `pipelines.ts` reads the verify line; the config's `verify` lists the commits to check; `verify` on a checked commit in the batch. The GitHub App asks for `actions: read` beside pull requests, and goes on without it where an installation has not granted it.
- `packages/hub/src/tracking/`: `pipeline:` as a named target, the check kept until its pipeline finishes, the `verified:` link and its words, and verified pipelines as done proof in `worked.ts`.
- A GitLab connector's token needs `read_api` to read pipelines and job logs; `read_repository` reads commits only.
- Work: the `VANR` item linked to this record.

## Consequences

### Benefits

- An item whose done line is a verified landing ships on its own, on the day the pipeline finished, read from the forge.
- The proof is the estate's own gate: a landing that a signed check passed and the release accepted, not a person's word.
- Repositories that release from a pipeline and cut no tag get machine proof without changing how they release.

### Costs

- A check costs a few forge calls: the commit's pipelines, the jobs of a green one, and the log of each succeeded job until the line is found, at most a handful per pipeline.
- The GitHub App needs `actions: read`, and each installation must accept it. A GitLab token needs `read_api`.
- A log is text a pipeline writes. A job that echoed the line by hand would pass; the line counts only from a job that succeeded in a green pipeline of the named commit, in the repository's own pipeline.
- A release job that checks out the branch tip in place of the pushed commit verifies the tip; the pipeline of a commit queued behind another names the later commit and does not verify the named one.

## Alternatives considered

### Read only the pipeline's status

A green pipeline says its jobs passed, not that a landing proof held. Many green pipelines never run verify, and one that dropped the step would still pass.

### Let the pipeline post the result to Vantage

Every pipeline would need a Vantage key and a step, and one that failed to post would leave the item behind. VAN-3059 refused the same for delivery stages.

### Read the landing proof from git notes in the hub

The hub holds no forge credential and no allowed signers list, and verifying a signature is what the release pipeline already does. Reading its answer keeps one verifier.

### Check every commit that names an item

Every landing would cost log reads, for items whose proof is a release or a part. A person names the pipeline where it is the proof the item waits on.

### Count a verified pipeline as a release for every commit

An item's commits often span repositories that release in other ways, so it would never ship. The named pipeline is the proof its done line asks for, the way a named part or box is.
