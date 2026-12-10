---
record: VAN-3098
id: adr:01M8VM31TF72BVWQ5M93WVJT0R
url: https://hub.example.com/w/vantage/decisions/VAN-3098
title: The git connector counts each person's commits by week as context, from GitHub, GitLab, and Azure DevOps
status: accepted
category: 3
decided: 2026-12-02
updated: 2026-12-02
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-02T14:56:11.079Z
related:
  - VAN-3026
  - VAN-3094
  - VAN-3097
amends:
  - VAN-3026
---

## Context

Organizations measure developer output from git: commits, lines changed, and scores built from them, often in a separate job that reads every repository. Lines of code are easy to game and say little about delivery; delivery is read from items shipped, cycle time, and releases, which Vantage already counts. A plain count of commits is still useful context beside hours and items. Vantage's git connector reads GitHub and GitLab (VAN-3026) for proof; many organizations also keep repositories in Azure DevOps.

## Decision

- **Commits are counted, not measured.** For every repository it watches, the git connector counts each person's commits on the default branch by day, whether or not a commit names an item. The count joins the daily counts by person, repository, and program.
- **No lines-of-code numbers.** Vantage keeps no lines changed, no impact score, and no lines per hour.
- **A count is context, never a target.** It shows beside hours, items shipped, and delivery measures, and is a number about a person behind the analytics grant (VAN-3094).
- **A commit's author matches a person** by the git identities the catalog carries for them, or by work email.
- **Azure DevOps is a forge too.** The git connector reads Azure DevOps repositories as it reads GitHub and GitLab, with its own sign-in.

### What this means for the code

- `packages/connectors`: commit counts on every read, and an Azure DevOps forge.
- `packages/hub`: commit counts in the daily counts and the analytics view.
- Work: VANR-211.

## Consequences

### Benefits

- One reader of git for proof and for counts, with no separate job.
- No number invites writing more lines.

### Costs

- Readers who used lines changed lose them.
- The connector reads more repositories than proof alone needs.

## Alternatives considered

### Keep lines changed and an impact score

They reward volume, and were blank in practice because hours and commits shared no weeks.

### Drop commit counts

A count is cheap, and it shows activity that never reaches an item.
