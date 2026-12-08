---
record: VAN-0009
id: adr:01M972RTK9ZXM725Y3GFFYYSBP
url: https://hub.example.com/w/vantage/decisions/VAN-0009
title: Everything Vantage tells a person is plain, short, and shaped to act on
status: accepted
category: 0
decided: 2026-12-06
updated: 2026-12-06
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-07T01:44:23.392Z
position:
  line: "Every text an agent writes for a person in Vantage is plain and short: what it is, whether it worked, what they do next. A question leads with the ask and its link."
  binding: must
  binds:
    - agents
    - systems
related:
  - VAN-0002
  - VAN-0005
  - VAN-0006
  - VAN-3065
  - VAN-5017
governs:
  - vantage/vantage box hub
supersedes: VAN-0006
---

## Context

[[decision:VAN-0006]] made titles and run reports short and plain, and the
hub enforced their length. It never covered the text a person acts on most:
an agent's question.

A question had no shape and a 4,000 character limit. An item asked its
owner to approve an apply in one dense paragraph: a raw link in brackets,
the name of a job's secret read, a rollback, and the next step, all in one
block. The card drew that block as one large heading, so the link was not a
link and nothing was bold. Under it sat the open Done when lines, each with
a red cross, which read as failures. The owner could not tell what the card
wanted.

The same ask, rewritten plainly, says it in four short parts: what to
approve, with its link; what it does, in one sentence; the risk and how to
undo it; what happens after. The owner ruled that this is how Vantage talks
to people: a core principle of its voice, for every text, not a rule for one
field.

## Decision

Vantage speaks plainly. Every word an agent writes that a person reads in
Vantage tells them what it is, whether it worked, and what they do next.
Small words, short sentences, one fact per sentence. A big word is
explained right after it is used. This keeps every rule of VAN-0006 and
adds the rest.

- **Titles.** 1 to 80 characters, the outcome a person sees. A title
  copied from another tracker keeps the 200 limit.
- **Run reports.** A summary and a handoff are at most 400 characters
  each. Detail goes in a file or the commit.
- **Questions.** A question is at most 600 characters, in Markdown, in
  this shape:
  1. The ask, in bold, with the link to the thing it is about.
  2. What it does, in one or two sentences.
  3. The risk and how to undo it, when there is one.
  4. What happens after the person answers.

  Short paragraphs, never one block. A link is a Markdown link with a
  name, never a bare address. The hub refuses a longer question and one
  with a bare address, and names the guide topic that says how.
- **Cards draw it.** The item page and the Desk render a question as
  Markdown: its link is a link, its bold is bold. The open Done when lines
  under it are marked as still to do, never with a cross that reads as
  failed.
- **One topic says how.** The authoring guide's topic on writing for a
  person covers titles, reports, notes, and questions, with a good and a
  bad example. Every Vantage skill and every write tool field a person
  reads points at it.

## Consequences

### Benefits

- A person reads what a card wants in seconds, on a phone, with no agent
  to translate it.
- The voice is one rule for every surface, so a new kind of text starts
  plain.
- The hub holds the limits, so the rule holds for agents that never read
  the guide.

### Costs

- The item tool's ask field changes its description, so each person
  approves the tool once more.
- Questions asked before this keep their old words. They render as
  Markdown but keep their shape until answered.
- 600 characters is tight for a hard choice. The detail goes in a note or
  a file the question links.

## Alternatives considered

### Keep VAN-0006 and add a guide line on questions only

Rejected: telling agents to write plainly already failed once. A question
needs a limit the hub holds and a card that renders it, and the voice
needed to be one rule for every text, not a list of fields.

### The hub rewrites an agent's question with a model

Rejected: the hub would put words in an agent's mouth that nobody
checked, as VAN-0006 already ruled.

### A fixed form with fields for the ask, the link, the risk, and the next step

Rejected: a form fits an approval but not every question. Markdown in a
set shape covers both, and the card draws it.
