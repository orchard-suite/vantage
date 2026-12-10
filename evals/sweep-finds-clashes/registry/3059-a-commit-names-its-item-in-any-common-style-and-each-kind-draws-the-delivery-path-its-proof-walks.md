---
record: VAN-3059
id: adr:01M8M47FNJBAQB0P96SE2E5YX6
url: https://hub.example.com/w/vantage/decisions/VAN-3059
title: A commit names its item in any common style, and each kind draws the delivery path its proof walks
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
  at: 2026-11-29T17:04:18.094Z
related:
  - VAN-3037
  - VAN-3009
  - VAN-4001
  - VAN-3015
  - VAN-3026
  - VAN-3057
  - VAN-2013
amends:
  - VAN-3026
  - VAN-3037
  - VAN-3057
governs:
  - vantage/vantage box git-connector
  - vantage/vantage box kinds
  - vantage/vantage box move-gate
  - vantage/vantage box proof-rework
amended_by:
  - VAN-3130
  - VAN-3136
---

## Context

VAN-3026 made a commit name its item with one form only, a `Work: SW-12` trailer. People and agents tag work in many other ways. They write `#SW-12` or a bare `SW-12` in a subject. They put the key in a branch name or a pull request title. They write a forge's closing words, `Fixes SW-12`. Each of those commits was invisible to the hub, so the item it served looked untouched.

VAN-3057 made a release the one way an item ships. Programs deliver along different paths. A library ships when its tag is cut. A service ships when production runs it. A team with a test environment and a person who signs off ships later still. One fixed rule draws every program's work as shipped too early or too late.

The forge already knows which branches, tags, and pull requests carry a commit. The estate's catalog already knows each deployment: the commit it ran, the environment, and the repository. In the catalog, the blueprint `sw_deployment` holds `revision`, `ref`, `environment_name`, `repository`, and `status`, fed by the deployment tool's syncs and by the forge's own deployments. Nothing in a pipeline needs to call Vantage for the hub to know where a commit stands. VAN-3009 says a new source of proof is connector work, and the hub never calls a module.

## Decision

### A. A commit names its item in any common style

- **The git connector reads a key wherever a forge carries one**: the commit's subject and body, the branch it came from, and the title and body of the pull request or merge request that brought it in, on GitHub and GitLab.
- **Every common form counts**: `#SW-12`; a bare `SW-12`; the trailer `Work: SW-12`; the forge's closing words before a key, in any case; Jira's `SW-12 #done`; and Linear's `Part of`, `Ref`, and `Related to`, read as plain mentions.
  - GitHub's closing words: close, closes, closed, fix, fixes, fixed, resolve, resolves, resolved.
  - GitLab's closing words: those, and implement, implements, implemented, and each word's -ing form (closing, fixing, resolving, implementing).
- **Only a key whose prefix is a kind the hub knows counts.** `SHA-256` and `UTF-8` are never items, and a key whose prefix no kind has is dropped without a warning. A key with a known prefix and no item is still reported on the run, as VAN-3026 said.
- **A plain mention links the commit as proof and puts the item under way**, as a trailer did.
- **A closing word means "my part is done"**, as an agent's finish call does. The hub moves the item to the state that waits on proof: the state its report done move leads to (`reported` on the shipped kinds). It does this only from a state where the lifecycle draws report done, and it carries the commit's time.
- People attribute in their own way, and Vantage accepts it. No form is preferred over another.

### B. A kind draws its delivery path, and proof walks it

- **A lifecycle state may name the evidence that puts an item there.** Its `evidence` is a list, and any one entry is enough:
  - `branch: <pattern>`: a branch that carries the commit, such as `main`, `release/*`, or `production`;
  - `release: <pattern>`: a release tag that carries it, as VAN-3057 reads them;
  - `deployment: <environment>`: a deployment to that environment, read from the catalog, whose commit carries it.
  - An entry may say `undeployed: true`: it applies only to a repository the catalog shows no deployment for. A program with no deploys, such as a library or a command line tool, then ships on its release tag.
- **An item stands at the furthest evidence state whose evidence carries every commit that names it.** The hub walks the item's proof moves forward from where it stands, through each state whose evidence carries all of its commits. The state is worked out, never typed. Each step is a move by the hub, with the time the last commit was carried.
- **A gate stage is an approval move by a named role**: approve, or send back with a note. The walk stops at a gate until a person moves the item.
- **Send back returns the item to building.** A later piece of evidence that carries every commit, at least one of them landed after the send back, moves it forward again on its own, through the waiting state, to the furthest state it reaches. It stops at the gate again.
- **CI and CD never call Vantage.** Delivery evidence comes from the forge's own records and from the catalog. The hub reads deployments through an Orrery connector, a connector like any other (VAN-4001). The git connector checks, with the forge, which deployments carry each commit, as it checks releases.
- **A kind with no evidence on any state keeps today's rule**: a release that carries every commit of an item in the waiting state ships it (VAN-3057).
- **Two lifecycles ship as tested examples**, beside the shipped kinds:
  - **Expedited**: building, in delivery, shipped. Shipped is a production deployment that carries the commits, or for a program with no deploys, its release tag.
  - **Gated**: building, in delivery, in test (a deployment to the test environment carries the commits), validated (a person's approval), shipped (carried by a release branch, or deployed to production).

### Evidence is open to new kinds

- **A stage never knows what its evidence is.** An evidence entry names one kind of evidence (branch, release, deployment), and the hub reads each kind through one reader for that kind. A new kind of evidence is a new reader and its proof target, with no change to stages, the walk, or gates. The next kind expected is a test run that passes an item's linked cases on a deployed version; test management itself is not part of this record.
- **A gate's approval can carry evidence.** An approve or send back move may link proof, such as a run, in the same call, and a lifecycle can make a gate need one (`needs: [link:proof]`).

### What this means for the code

- `packages/connectors/src/connectors/git/`: a key reader for subjects, bodies, branches, and pull and merge requests, which answers mentions and closes apart; the forge reader gains the pull or merge request that brought a commit in; the connector checks branch and deployment evidence for each commit that names an item.
- `packages/connectors/src/connectors/orrery/`: a deployment reader over `sw_deployment`, answering each succeeded deployment's repository, environment, commit, and time.
- `packages/model`: `evidence` on a lifecycle state; the save refuses an entry of no known form.
- `packages/hub/src/tracking/`: deployments kept per source; closing commits move items to the waiting state; `worked.ts` walks the delivery path; the send back is a move like any other, read by the walk.
- `packages/hub/kinds/`: the expedited and gated lifecycles, each with tests.
- Work: VANR-82 (any-style tags) and VANR-83 (delivery paths).

### Answers to the platform's questions

1. **Who uses it?** People and agents who commit, and the people who own a roadmap. Both tag work the way they already do; the hub reads the same forms for both.
2. **What is already here?** The git connector, release proof (VAN-3057), and the catalog's deployments. This builds on all three and adds no new store of truth.
3. **Who acts, and with what authority?** The hub makes every evidence move as itself, from proof a connector read. A gate is a person's approval, under VAN-2013.
4. **What bounds a mistake?** A key counts only if its prefix is a known kind. A closing word moves an item only as far as the waiting state; only machine-read evidence moves it further.
5. **How does it get there?** Pipelines are untouched. The forge and the catalog are read, never called back.
6. **How is it proven?** Fixture tests for every form and forge, tests for both shipped lifecycles, and a run on the hub over a real repository and real deployments.
7. **How will we know it is healthy?** Each connector run lists the keys it linked, the keys with no item, and the items it moved.
8. **What does it cost, and who pays?** One forge call per new commit to find its pull request, and one ancestry check per unproven commit and stage. The connector's own run pays it.
9. **How big must it get?** Every repository and deployment an estate has; checks are kept per commit, so history is read once.
10. **Where is it recorded?** Here, and in each kind's file.
11. **How does it end?** A kind removes its evidence and falls back to the release rule.

## Consequences

### Benefits

- Work tagged in any common style counts toward its item, so nobody learns a new habit.
- Each program's roadmap shows where its work really stands: built, in test, approved, or in people's hands.
- Pipelines stay free of Vantage; the evidence already exists.

### Costs

- A bare key in prose links a commit; a commit that only talks about an item will count as work on it.
- The connector makes more forge calls: a pull request lookup per new commit, and an ancestry check per commit and evidence stage until each is proven.
- Deployment evidence needs an Orrery connector, and a catalog whose deployments name their repository or application.

## Alternatives considered

### Keep the trailer as the only form

It misses most of how people already tag work, and every miss makes an item look untouched.

### Let a pipeline post each stage to Vantage

Every pipeline would carry a Vantage step and a credential, and a pipeline that fails to post would leave the item behind. The forge and the catalog already hold the records.

### Read every key-shaped word

`SHA-256` and `UTF-8` would become warnings on every run. Known prefixes only.

### Let a closing word ship the item

A commit lands work on a branch, not in people's hands (VAN-3026). It says the author's part is done, and only evidence moves it further.
