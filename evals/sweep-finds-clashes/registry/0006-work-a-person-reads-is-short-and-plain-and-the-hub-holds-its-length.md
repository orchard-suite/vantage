---
record: VAN-0006
id: adr:01M8WYFPTNF37BXVH794N52HZR
url: https://hub.example.com/w/vantage/decisions/VAN-0006
title: Work a person reads is short and plain, and the hub holds its length
status: superseded
category: 0
decided: 2026-12-02
updated: 2026-12-06
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-03T03:17:05.995Z
position:
  line: An item title is at most 80 characters and a run's summary and handoff at most 400 each, written in plain words and short sentences, and every card a person acts on asks its question in one line.
  binding: must
  binds:
    - agents
    - systems
related:
  - VAN-0002
  - VAN-0005
  - VAN-5017
governs:
  - vantage/vantage box hub
superseded_by: VAN-0009
---

## Context

People read work items on the Desk, often on a phone. Agents write most of
that text, and they write it long: titles near 120 characters, run reports
of a dense paragraph with jargon. A Desk card then showed the title twice,
an owner line, and every proof link as raw text, and never said what the
person was being asked. The owner could not tell what a card wanted without
asking an agent to explain it.

Telling agents to write short already failed: the guidance existed in
personal instructions and agents still wrote long. The hub allowed a title
of 200 characters and a run note of 2,000.

## Decision

- **Titles.** A title a person or an agent writes to a Vantage item is 1 to
  80 characters. The hub refuses a longer one and says why. A title copied
  from another tracker (a mirror or an import) keeps the 200 limit, since it
  is someone else's text.
- **Run reports.** A run's summary and its handoff are at most 400
  characters each. Longer detail goes in an attached file or the commit.
- **How to write.** The authoring guide has one topic on writing for a
  person: small words, short sentences, one fact per sentence, what changed
  and what the reader does. Every Vantage skill that writes an item or a run
  points at it.
- **Cards.** A Desk card asks its question in one line ("Is it done?"),
  shows the title once, shows what done means when the item says, and folds
  its proof links into a count with the links one tap away.

## Consequences

### Benefits

- A card reads in seconds, on a phone, with no agent to translate it.
- The rule holds for every agent, because the hub refuses what breaks it.

### Costs

- The item write and run tools change their schema, so each person approves
  them once more.
- Some titles today are longer than 80. They stand until someone edits
  them; an edit must fit.
- 400 characters is tight for a large run; the detail moves to the commit
  or an attached file.

## Alternatives considered

### Rules and cards, no limits

Rejected: agents were already told and still wrote long.

### Cards only

Rejected: a clean card around a dense paragraph still reads dense.

### The hub rewrites long text with a model

Rejected: the hub would put words in an agent's mouth that nobody checked.
