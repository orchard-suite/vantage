---
record: VAN-3041
id: adr:01M8JNQ19AYE4R5SVWXEB7PT9H
url: https://hub.example.com/w/vantage/decisions/VAN-3041
title: A document holds one subject in one form, and a workspace shows its documents by form
status: accepted
category: 3
decided: 2026-11-28
updated: 2026-12-03
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T03:31:24.580Z
related:
  - VAN-0002
  - VAN-3034
  - VAN-3033
  - VAN-3009
governs:
  - vantage/vantage box document-store
  - vantage/vantage box guide
  - vantage/vantage box pages
amended_by:
  - VAN-3046
  - VAN-3068
  - VAN-3110
  - VAN-5020
---

## Context

Vantage has one container, the document. A document holds views, and a
view is a picture, a page, a deck, or a roadmap. The workspace page lists
every document under one tab called Diagrams.

So a workspace reads as a list of diagrams even when it holds a deck to
present, a set of topic pages to read, and a roadmap to track. In the
Orchard workspace, the roadmap kind shows as a diagram with no views, and
the deck and eight topic pages sit inside the map's document. A reader
who wants the deck has to know it is in the map.

With references across a workspace's documents, nothing forces a page or
a deck into a diagram's document any more. What is left is to say where
each thing goes, and to show it.

## Decision

A document holds one subject in one form, and the workspace shows its
documents grouped by form.

- **A document's form is what it holds.** A document with a picture view
  (relation, sequence, flow, timeline, lifecycle, page of panels) is a
  diagram. One with only doc views is pages. One with only deck views is
  a deck. One that declares a kind is a roadmap or a kind of work. One
  that declares a style is a style. No new field, and no new type in
  storage: the form is read from the views, so it can never disagree with
  them.
- **The workspace shows forms.** Its first tab is Documents; its docs are one tree ordered by folders, with form as
  the icon and no section per form (VAN-5020). Records stay in their own tab.
- **One subject in one form.** A diagram holds the model of one system
  and its pictures, and nothing else (VAN-3110). A set of pages about a
  topic, a deck for a talk, and a roadmap are each a document of their
  own, and link to the diagram (VAN-3040). A page never stays in a diagram's
  document: one that walks its pictures is a document of its own and reads beside them (VAN-3110).
- **The check says so.** A save warns on a deck in a document that also
  holds pictures, when the deck names none of the document's boxes or
  views, and on a doc view that names none of them. Each warning names
  the move: a document of its own.

### Audience

Authors and agents deciding where a page or a deck goes, and anyone
changing the workspace page or the check.

### Purpose

Settles what a document holds, and how a workspace shows what it holds.

### What this means for the code

- `packages/hub/src/web/workspace.ts` and its data read each document's
  form from its head's views and show the Documents tab by section.
- The check in `packages/model` warns on a deck or a page that does not
  belong in its document.
- `docs/agent-guide.md` and the `vantage-author` and `vantage-brief`
  skills teach where a page and a deck go.

### Verification

Tests cover the form read from each mix of views, the sections on the
workspace page, and each warning. The Orchard workspace shows the map, its
topic pages, its deck, and its roadmap as separate documents in their
sections.

## Consequences

### Benefits

- A workspace reads like what it holds: diagrams, pages, decks, and
  roadmaps, each one tap away.
- A diagram opens with its pictures, not with every deck and page about
  the program.
- Where a thing goes is a rule an agent can follow and a check can see.

### Costs

- Existing workspaces need their pages and decks moved out, and links
  rewritten to the new form.
- More documents per workspace, each with its own history.

## Alternatives considered

### Separate stored types for diagrams, pages, and decks

Three APIs, three histories, and a tool set per kind of content, which
VAN-5002 turned down. The form read from the views gives the same
grouping for nothing.

### A form field on the document

It can disagree with what the document holds, and someone must keep it
right.

### Keep one tab, and sort by name

It hides the problem. A reader still cannot tell a deck from a diagram
without opening it.
