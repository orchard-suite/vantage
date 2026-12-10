---
record: VAN-3087
id: adr:01M8SRAJ9225WFFM6FRDMJ9T5N
url: https://hub.example.com/w/vantage/decisions/VAN-3087
title: A writer who may not change an accepted record proposes a revision under its number, and its rulers accept it in place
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
  at: 2026-12-01T21:31:42.750Z
related:
  - VAN-3018
  - VAN-3028
  - VAN-3069
  - VAN-3073
  - VAN-3075
amends:
  - VAN-2016
  - VAN-3022
governs:
  - vantage/vantage box decisions
---

## Context

To rule a record includes changing an accepted record's Decision, Consequences, or position (VAN-2016). The hub refuses that change to anyone who does not rule the record, and an agent under a standing delegation is refused even when its person rules. The only path left to such a writer is a successor record through supersede. A supersede renumbers the decision, splits its history across two records, and leaves every citation of the old number pointing at a record that is no longer in force.

Most changes such a writer needs do not change what was decided. Topics (VAN-3075) are handed out after records are accepted, so an owning team must add `topic:` to the positions it already holds before their lines reach from the scope that handed the topic. A judge's rule pack lands, and a line gains a `checked_by` entry. A link, a reach, or a sentence gets clearer. A work estate today needs `topic: platform` on six accepted records' positions and one `checked_by` entry, and it will need more as topics are handed out. Proposals of plan changes already work this way for items (VAN-3028); records have no equivalent.

## Decision

- **A refused change to an accepted record becomes a proposed revision.** When a write to an accepted record would change its Decision, Consequences, or position, and the writer does not rule it (VAN-2016), the hub keeps the whole write as a pending revision of the same record instead of refusing it, provided the writer may author in the record's workspace. The same holds for an agent whose delegation does not let it rule. The write's message is the revision's reason (`why`). The answer says the change waits, on whom, and gives the record's link, where it is accepted or declined. A writer who rules the record still changes it directly, as before.
- **A revision changes content, never a ruling.** It may change the title, the Context, Decision, Consequences, and Alternatives, the links (`related`, `amends`, `governs`, `retires`), the decision makers and authors, and a position's `reach`, `topic`, `enforced_by`, and `checked_by`. A write that also sets a status, an owner, or a supersede link is refused as before.
- **A change to the rule itself is refused and goes to a successor.** A revision may not change a position's `line`, `binding`, `binds`, or `locked`, nor add or take away a position. Those change what people, agents, and systems must do, and an edition, a judge's installed pack, and every citation of the number already mean the rule as accepted. Changing it under the same number would change what all of them mean without anyone reading them again. The hub refuses such a revision and names `vantage_decision_supersede`. Prose that reverses the decision cannot be told apart by a machine; its rulers decline it with a note that asks for a successor.
- **The record in force does not change until a ruler accepts.** Reads, the standard and its editions, citations, and every check use the accepted text. The record's text carries a read-only `revision:` block: who proposed it, through which agent, when, why, the fields it changes, and a line diff of the record against the record with the revision applied. A record holds one pending revision. Its proposer may write again, and the new write replaces the pending one; another writer is refused and told who proposed it. A record with a revision waiting cannot be promoted, and one with a promotion waiting takes no revision.
- **Its rulers see it where they see every waiting record.** The rulers are those of the record's ruling policy (VAN-2016). Each gets a notice that it waits. It shows under Waits on you in `@me` and on the Work tab, marked as a revision with its reason. On the record's page, a banner shows the diff with Accept and Decline.
- **One act accepts or declines it.** A ruler accepts it, or declines it with a note: on its page, under Waits on you, with `POST /decisions/<ref>/rule`, or with `vantage_item` and the record as the item (`accept: true`, or `move: declined` with a note). An agent takes this act only where the ruling policy says `agents: true`, as with any ruling. One ruler's acceptance applies it, as a ruler's own amend in place does; `needs` counts approvals of a proposed record.
- **Accepting applies it in place.** The record keeps its number and id. The revision lands as a new revision of the same record, whose message names the proposer and the reason. Last updated moves. The record's `accepted:` now names the ruler who accepted the revision and when (VAN-3022), and the history keeps every earlier acceptance. It is never superseded. When the record's content moved since the revision was proposed, the accept is refused as stale, and its proposer writes it again.
- **Declining changes nothing.** The pending revision goes, and the record's history keeps the note.

### What this means for the code

- `packages/hub/src/decisions/revision.ts`: propose, the content-only and rule-change checks, the diff, accept, and decline.
- `packages/hub/src/decisions/write.ts`: a refused amend becomes a revision.
- `packages/hub/src/decisions/rule.ts`: ruling and Waits on you include a pending revision.
- A migration adds `decisions.revision`.
- The record's text, outline, and page show the pending revision; `vantage_item` rules a record.
- Guide, spec, and the decide skill.

## Consequences

### Benefits

- An owning team tags its records with their topic without supersedes, so citations and history stay whole.
- The owner reads one diff and answers in one act, from where they already read what waits.
- What a record rules stays fixed under its number: a change to the rule is still a new record.

### Costs

- A record carries a second pending state beside a promotion, and every reader of a record must show it.
- A change to a line's words, even a typo, waits for a ruler to make it directly or goes to a successor.

## Alternatives considered

### Supersede for every change

No new state, but every topic tag renumbers a record and breaks its citations, which is the problem.

### Let authors change reach, topic, and checks directly

Faster, but a line's reach and checks decide who it binds and how it is checked. The owner must see that before it takes force.

### A proposal item that carries record changes

Items already have proposals (VAN-3028), but the change would then live away from the record, and its page, its history, and its citations would not show it.

### Accept any change to the rule in place

Fewer successors, but a citation or an installed pack would then mean a different rule than the one it was made against, with nothing to show it.
