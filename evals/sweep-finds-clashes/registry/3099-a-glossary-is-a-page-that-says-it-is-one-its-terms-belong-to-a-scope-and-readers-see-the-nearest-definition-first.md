---
record: VAN-3099
id: adr:01M8W1WZKDM8KKY4T0PCKREKGA
url: https://hub.example.com/w/vantage/decisions/VAN-3099
title: A glossary is a page that says it is one, its terms belong to a scope, and readers see the nearest definition first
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
  at: 2026-12-02T18:57:32.265Z
related:
  - VAN-0002
  - VAN-0004
  - VAN-0005
  - VAN-3017
  - VAN-3045
  - VAN-2015
  - VAN-5002
  - VAN-3021
  - ORC-1001
governs:
  - vantage/vantage box connector-kinds
  - vantage/vantage box document-store
  - vantage/vantage box render
  - vantage/vantage box text-space
  - vantage/vantage box viewer
---

## Context

An estate's business knowledge, what its own words mean, lives in people's heads. Today an estate can write it only as a plain page: nothing links to a term on it, a reader cannot see a definition where the word is used, an agent cannot look a word up before it writes, and the page belongs to no scope, so a department's meaning and the organization's meaning of the same word sit side by side with nothing to say which applies where.

Data catalog glossaries (Microsoft Purview and the like) describe data assets. They do not hold how a business talks, and they are not where an estate's people write. The first real user keeps an estimating glossary as a page today: one term per heading, each with its definition, other names, a steward, and a source.

Vantage already has every part this needs: pages with headings that read and patch one at a time (VAN-5002), workspaces that name an owner scope and a program in the scope tree (VAN-3017), access that comes from that tree (VAN-2015), one resolver that turns a key into a link for a reader (VAN-0005), and an inventory it offers the catalog (VAN-3021). VAN-0004 says a new feature adds a kind of thing or a form of the things there are, never its own store, links, or search. A term is a section of a page, so it keeps the page's identity and addresses (VAN-3045), and an agent reads it in one bounded call (VAN-0002).

## Decision

- **A glossary is a doc view that says it is one.** `glossary: true` on a doc view makes its page a glossary: each `##` heading is one term, its `{#anchor}` (else a slug of its words) the term's id. The prose under the heading is the definition. Lines of the form `Other names: ...`, `Steward: ...`, `Source: ...`, and `Status: ...` (plain, bold, or in a list) are the term's fields. Other names are a comma list of aliases and abbreviations. The source is a record, a page, a link, or a person, as written. `Status: not yet defined` marks a term whose meaning is not settled; its prose is what is known. A page already shaped this way becomes a glossary by naming it in a doc view with `glossary: true`, so the import is that one line.
- **A term belongs to a scope.** `glossary: true` (or `owner`) puts its terms at the workspace's owner scope, or the whole estate for a workspace with none; `glossary: program` at the program the workspace serves; `glossary: workspace` at the workspace alone. An organization's words go in a glossary of a workspace the organization owns, a department's in one the department owns. There is no new place to keep the scope: it is the tree's.
- **Terms flow up the tree for reading.** From a workspace, a reader sees the terms of the workspace, of its owner scope and each scope above it, of the program it serves (its own scope, never the program's ancestors, as VAN-3017 holds), and of the estate. Each term is seen only by a reader who may open the workspace that holds it. Nothing new is granted.
- **The nearest definition comes first.** The same word may mean different things at different scopes. A word, or any of its other names, matches a term with case and punctuation ignored. A reader asking from a workspace gets the nearest scope's term first and the others listed by distance; asked from nowhere, the widest scope's comes first.
- **The steward changes the term.** A term that names a steward changes only by that steward (by any address the hub knows for them) or an org admin: a save that changes or removes it for anyone else saves nothing and says whose it is. A term with no steward is any author's, as the page is.
- **One index, filled on save.** The save reads the terms from the version it writes, on the render thread with the rest of its facts, and keeps them in one table beside the document's other indexes. Nothing else writes terms; the page is the only source.
- **Links.** A page or a record links a term as `[[term:Cost Plus]]`, `[[term:cost-plus|our price]]`, or `[words](term:cost-plus)`; a box names its terms in `terms: [cost-plus]` and its panel lists them. Each resolves through the one resolver of VAN-0005 as the key `term:<word>`, from the workspace the text sits in, to the nearest term's heading, with its definition on hover. A term the reader may not see, or that names nothing, stays plain text.
- **Agents read it as text.** `glossary/<workspace>` is an address: its outline lists every term that reaches the workspace, nearest first, with scope, other names, steward, and the page address that holds it; `glossary/<workspace>#<word>` reads one word: the nearest definition first, then every other scope's. `glossary` alone lists every term the reader may see, by scope. A term is created, changed, and removed by writing or patching its glossary page section, as any page is; there is no glossary write tool (VAN-5002).
- **Vantage feeds a catalog, never copies one.** Each term is in the inventory Vantage offers the catalog (VAN-3021) as `vantage_term`, with its definition, other names, steward, source, status, and scope, and a link to its workspace. A term's definition is what a catalog's glossary is for, so it travels, unlike a document's text. Vantage reads no glossary from a catalog.

### What this means for the code

- The model takes `glossary` on a doc view and `terms` on a box; the render package parses a glossary page into terms and draws term links; the hub indexes terms on save, checks stewards, resolves `term:` keys, serves the `glossary` address, and pushes `vantage_term`; the viewer links terms on pages and lists a box's terms.
- The guide's Doc section and a new Glossary section say how to write and read one.
- Work: the roadmap item that links this record.

## Consequences

### Benefits

- An estate's words are defined once, by their owners, at the scope they belong to, and read where they are used.
- The page an estate already keeps is the glossary; nothing moves and nothing is copied.
- No new store, access rule, write tool, or link system: a form of a page, one index, and one more key the resolver knows.
- An agent looks a word up in one bounded read before it writes.

### Costs

- A link names a term by its words, so a renamed term keeps old links only when its old name stays in its other names; the guide says so.
- Steward checks run on every save of a glossary page, and an admin must step in when a steward leaves.
- A diagram's own words are never scanned for terms; a box names its terms in `terms:`.

## Alternatives considered

### A term as a decision record

A term has no lifecycle of proposals and rulings, and records carry Context, Consequences, and Alternatives a definition does not have. A registry of terms would bend the record form out of shape.

### A term as a tracked item of a glossary kind

Items are work with states and owners that move. A definition is not work, and an event log per term is weight with no reader.

### A glossary subsystem with its own store and tools

VAN-0004 rules it out: its own store, access, search, and write tools would duplicate what pages already have.

### Terms kept on the scope tree

The tree can be the catalog's, read only (VAN-3017), and it holds a scope's profile, not prose with a steward per entry. Terms would have no page, history, or comments.

### Copy terms in from a data catalog

A catalog glossary describes data assets, not how a business talks, and copying makes two sources. Vantage is the source and feeds the catalog.
