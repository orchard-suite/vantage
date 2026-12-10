---
record: VAN-2016
id: adr:01M8QN62RBF06TCCKN0N35817M
url: https://hub.example.com/w/vantage/decisions/VAN-2016
title: Who rules a record comes from a ruling policy each layer sets and the tree inherits, checked at one gate on every path that rules
status: accepted
category: 2
decided: 2026-11-30
updated: 2026-11-30
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-01T01:58:21.188Z
related:
  - VAN-3069
  - VAN-3073
  - VAN-3022
  - VAN-2010
  - VAN-2013
  - VAN-2015
  - VAN-3017
  - VAN-3063
governs:
  - vantage/vantage box auth
  - vantage/vantage box decisions
  - vantage/vantage box scopes
amended_by:
  - VAN-3087
---

## Context

Who may accept a record was fixed in code. A proposed record waited on its owner, else the people in `deciders`, else the workspace owner, else the admins (VAN-3069, VAN-3073). An agent never ruled, under any policy. The only knob was the estate's `rulings` setting, which said per kind of scope whether a writer may rule on their own proposal.

That one rule fit no one well:

- A personal program with one person in it, such as a game its owner pivots daily, piled proposals on that person for decisions their own agent had just written with them.
- A program that spans departments needs a named group to rule, sometimes more than one person, and a developer who writes a proposal must not accept it. The hub had no way to name a team as rulers, or to ask for two approvals.
- The rule held only at the ruling buttons. A record write that set `status: accepted`, or a write that named the writer as `owner`, accepted a record with no ruling at all. Any author of a workspace could accept their own proposal.

The tree already knows who owns what: scopes with stewards (VAN-3017), workspaces with owners, and teams from the identity provider's groups (VAN-2015). Authority should come from there, set per layer, and be enforced in one place.

The house's standard says agents on the owner's laptop act as him and hold what he holds (SH-2010). Its delivery line keeps people on two gates for work items (SH-0084); this record is about decision records, not work items.

## Decision

- **A ruling policy says who rules records.** Its fields:
  - `rulers`: who may rule, as a list of `person:<address>`, `team:<name>`, `steward` (the steward of the record's workspace's owner scope: a person, or a team's members), `owner` (the workspace owner), `record-owner` (the record's own owner), and `deciders` (the record's decision makers who are people on the hub).
  - `needs`: how many different rulers must accept. Default 1.
  - `separate`: whether a person who wrote a revision of the proposal counts for nothing in its ruling. Default false.
  - `agents`: whether an agent acting for a ruler may rule for them. Default false.
  - `escalate_days`: after a proposal waits this many days, the rulers of the layer above may rule on it too. Default none.
  - `lines`: the same fields again, for a record that sets or changes a position in a standard. Any field it leaves out comes from the policy around it.
- **To rule** is to accept or decline a proposal, accept a successor (which supersedes), deprecate an accepted record, accept a promotion, set the owner of a proposed record, and edit an accepted record's Decision, Consequences, or position. Everything else on a record, an author still does.
- **Layers inherit down the tree.** A policy may be set on the estate, on any scope, and on any workspace. A record reads its registry's workspace, then that workspace's owner scope, then each scope above, then the estate. The nearest layer that sets a field wins, field by field. A layer marked `locked` holds for every layer under it: none of them may set its own. Where no layer names `rulers`, a record waits as VAN-3073 says, so turning this on changes nothing until someone writes a policy.
- **One gate.** Every path that rules passes one check in `packages/hub/src/decisions/authority.ts`: the rule act, a record write that sets a status, a supersede, a promotion's accept, an owner change, and an edit to an accepted record's decision. A person who is not a ruler writes and edits proposals only. A refusal says why and names the rulers.
- **N of M.** Accepting adds that ruler's approval of the current revision. The record moves to Accepted when `needs` different rulers have approved the same revision. An edit to the proposal clears its approvals. One decline by a ruler declines it. The record shows who approved and who else may.
- **Teams rule as their members.** `team:` names a hub team, which may be an identity group (VAN-2015). Membership is read when someone rules, so a change in the identity provider changes who rules with no edit here.
- **Agents rule only where a person turned it on twice.** With `agents: true`, an agent acting for a ruler may rule for them: in a session for that person, or under a delegation from them whose policy lists `rule` (VAN-2010). The revision names the agent and the person, and it counts as the person's approval. With `agents: false`, no agent rules, as before. This amends VAN-3069 and VAN-2010 for records only. Work items keep VAN-2013.
- **Deputies.** A ruler may name a deputy until a date. The deputy rules in their place wherever they rule, and the revision says it was for them. An agent never names a deputy.
- **Who sets a policy.** An admin sets any layer. A scope's steward sets that scope's. A workspace's owner sets that workspace's, unless a layer above is locked. An agent acting for one of them in a session may write it; an agent under a delegation never does. The policy is text at `policies`, read and changed with the five verbs, on a workspace's settings under Authority, and on the admin Governance page (VAN-2017). Every change keeps an audit entry with what it was before, and a preview names who gains and who loses the right to rule before it saves.
- **The estate's `rulings` setting goes.** A migration writes its `separate` rules as the policies of the scopes of each kind, and the estate's for `estate` and `default`.
- **An admin still acts for an owner** with `forOwner: true` on the rule act, as VAN-3073 says, and may write a record ruled for its rulers; either act is a person's, never an agent's, and its revision ends `(by an admin, for <rulers>)`. The Governance page counts every such act.

### What this means for the code

- `packages/hub/src/decisions/authority.ts`: the policy, its layers, and the gate.
- `packages/hub/src/decisions/rule.ts`, `write.ts`, `move.ts`: every path that rules calls the gate; approvals count toward `needs`.
- Migrations: `ruling_policies`, `decision_approvals`, `deputies`.
- `packages/hub/src/text`: the `policies` address; the record's text form and outline show approvals.
- The workspace's Authority settings and the admin Governance page (VAN-2017).
- Guide, spec, and the decide skill.
- Work: VANR items linked to this record.

### Answers to the platform's questions

1. **Who uses it?** People set policies on a page; agents read and write them as text at `policies`. Both doors call one module.
2. **What is already here?** The scope tree, stewards, workspace owners, and teams. A policy names them; it adds no second tree.
3. **Who acts, and with what authority?** A ruler acts as themself, a deputy as themself for the ruler, an agent as its person only where `agents: true`. Every revision names all of them.
4. **What bounds a mistake?** The gate. A write that would rule without authority is refused, whatever an agent was told.
5. **How does it get there?** Released like every hub change; with no policy written, behaviour is unchanged.
6. **How is it proven?** Tests for each path into the gate, each field, inheritance, and lock, red without the gate and green with it.
7. **How will we know it is healthy?** `vantage.decision.rulings` counts by outcome and by `via` (person, deputy, agent, admin); policy changes count in `vantage.policy.changes`.
8. **What does it cost?** A few reads per ruling; nothing on a plain read.
9. **How big must it get?** An estate's scopes and workspaces, a few hundred layers; resolved per ruling.
10. **Where is it recorded?** This record, VAN-2017, and the Decision Records and Scopes boxes.
11. **How does it end?** Delete every policy and the hub rules as VAN-3073 says.

## Consequences

### Benefits

- Each program decides how its records are ruled, in the hub, where every agent and every page reads the same answer.
- A personal program can let its owner's agents accept, supersede, and retire records as fast as the owner pivots, and nothing waits.
- A program across departments can name teams, need two approvals, and keep a proposal's writer out of its ruling.
- The self-accept hole in the record write is closed.

### Costs

- One more thing to read before a person knows who rules a record. The record page and the outline name the rulers, so nobody has to work it out.
- N of M and deputies add tables and states that a single owner never needed.
- `agents: true` departs on purpose from the guide's advice that the one who asks never decides. It is a choice a person makes per layer, the Governance page lists every layer that makes it, and the default stays off.

## Alternatives considered

### A toolkit rule that tells agents to write a program's records as accepted

Only the agent's instructions would know it. The hub would still refuse delegated agents and send every clash a detector finds to the owner, and any author could still accept by writing the status.

### Keep the estate's `rulings` setting, per kind of scope, and add fields to it

Two programs are the same kind of scope. One per kind cannot let a personal game flow while the hub's own program stays gated.

### A delegation that lets agents accept everywhere

It would remove the gate on every program at once, including the ones whose decisions carry risk.

### Approvals only by one owner, as today, with teams as owners

A team owner still means one person acts, and nothing asks for two. Programs that need every department to agree could not say so.
