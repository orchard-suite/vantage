---
record: VAN-3042
id: adr:01M8KR7P16HPJVEBMS5AVWY7FF
url: https://hub.example.com/w/vantage/decisions/VAN-3042
title: One query language finds items, is saved and shared by link, and changes what it finds
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-12-02
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T13:34:41.686Z
related:
  - VAN-0002
  - VAN-2008
  - VAN-3009
  - VAN-3006
  - VAN-5001
  - VAN-3036
governs:
  - vantage/vantage box item-read
  - vantage/vantage box viewer
---

## Context

People who move from Jira or YouTrack name their work with a query language: JQL, or YouTrack's queries and commands. They save a query, share it, and build boards and reports on it. Vantage has fixed filters only: kind, state, owner, holder, scope, label, due, parent, and words. Nothing can be saved, and nothing can be shared as a link.

The strategy run vantage-spm 2026-11-28_21-35 ranked this the first gap. Boards a team shapes, planning across teams, and a richer timeline all need a way to say which items they show. Without one, each surface grows its own filter.

## Decision

- **One language.** A short text query names items by any field the hub knows: kind, state and its class, owner, holder, scope, labels, dates, parent and part-of, links, proof, forecast, and words. For example `owner: me state: open sort: age`.
- **Alternatives join with `or`.** Clauses side by side must all hold; the word `or` between them makes alternatives, and parentheses group them: `state: open (label: program=Atlas Lite or label: project=4242)`. `or` binds loosest, so `a b or c` is (a and b) or c. A group never holds the answer's words (sort, columns, limit, page, after) or a change. It compiles to the same one filter, as not (none of the alternatives). It lets a tracker's board filter that joins fields with OR come across as a view's query (VAN-3052); before it, such a filter was listed as not translated.
- **It compiles to the hub's one filter.** The list verb, the Work tab, every roadmap look, and every agent read the same language. There is no second filter anywhere.
- **Access is judged in the query** (VAN-2008). A query never answers an item its reader may not see.
- **A saved query** has a name, an owner, and a link. Whoever opens it reads it as themselves. A board, a roadmap view, a report, or a deck block can name a saved query as the items it shows.
- **A command form.** A query followed by a change (`... move: building`, `... label: size=M`, `... owner: me`) applies that change to each item it found. Each change is an event through the one gate (VAN-3006). It may only make moves a person may make by hand. It never types a status that proof owns (VAN-3009). A command answers what it changed and what the gate refused.
- **The agent is the first consumer** (VAN-0002). A query's answer has a size limit and names the call that reads more. The grammar is in the guide, so an agent learns it when it needs it.

### What this means for the code

- `packages/hub/src/tracking/`: a grammar that compiles to `itemWhere`, saved queries, and the command form through `gate.ts`.
- `packages/viewer`: a query bar on the Work tab and the roadmap surface, with saved queries listed.
- `docs/agent-guide.md`: the grammar.
- Work: VANR-61; alternatives with `or`, VANR-229.

## Consequences

### Benefits

- People from Jira and YouTrack keep the habit they rely on most.
- Every surface and every agent use one language, so boards, views, and reports never drift apart.
- Changing many items at once is one line, still through the gate.

### Costs

- A grammar to design, document, and keep stable as fields grow.
- A command over many items needs a clear answer for partial refusals.
- Saved queries are a new thing the hub keeps, with access of their own.

## Alternatives considered

### Copy JQL

JQL is built around Jira's fields and its typed status. Copying it would bring in what Vantage settled against (VAN-3009) and still not fit Vantage's kinds and proof.

### Only add more fixed filters

Each surface would grow its own filter, and nothing could be saved or shared. That is the sprawl one language avoids.

### Search only, no command form

Changing many items would stay many calls. YouTrack shows that one language for find and change is what people keep.
