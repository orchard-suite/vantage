---
record: VAN-0005
id: adr:01M8M2SANQDDN7DAN2ET9WQZBY
url: https://hub.example.com/w/vantage/decisions/VAN-0005
title: Every key a person reads or an agent is answered is a link to its thing
status: accepted
category: 0
decided: 2026-11-29
updated: 2026-12-06
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T16:39:05.634Z
position:
  line: Every item key, record ref, document, and page Vantage shows a person or answers an agent is a link to that thing, and agents name them to people only as links that carry the thing's title.
  binding: must
  binds:
    - agents
    - systems
related:
  - VAN-5002
  - VAN-0002
  - VAN-0004
  - VAN-3045
  - VAN-3002
governs:
  - vantage/vantage box hub
  - vantage/vantage box viewer
---

## Context

People read Vantage keys everywhere: in pages, item bodies, records, status editions, decks, diagrams, and above all in what agents tell them in a chat. A bare key such as `PLAN-39` means nothing to a reader who does not hold the program in their head. An agent then either explains the item each time, which costs words and drifts from the hub, or leaves the reader to search for it.

Today a record page links the records it cites (VAN-3002), and a work list links its rows. An item key in a page, an item, or a record is plain text. An item read over MCP gives no URL, so an agent cannot link it without guessing the hub's route, and the connect instructions ask for a link only for what an agent just saved.

## Decision

- **Every answer names the URL of each thing it names.** An item read, a queue line, a find hit, a write's answer, and a record read carry the thing's absolute URL on the hub. An agent never builds a URL from a pattern.
- **Agents name things to people only as links, with their titles.** The connect instructions say it: an item, a record, a document, or a page is named as `[KEY (Title)](url)` or `[Name](url)` at every mention, never as a bare key or a key without its title, and never with its contents pasted in place of the link. The title tells the reader what the key names without opening it; the reader follows the link for detail.
- **An answer hands the agent the title with the link.** Where an answer links a key in its text, it writes `[KEY (Title)](url)` at the first mention, unless the line already says the title. An item action's line names its item's title after the key. An agent never reads a thing again only to learn what it is called.
- **The plugin holds agents to it.** When an agent ends its turn, the plugin's Stop hook sends back a reply that links a key with no title, or names a bare key of a kind the same reply links, once. An eval case runs an agent with the connect instructions and fails a landing when its reply names a key without its title.
- **Every surface links every key it shows.** A key written in a page, an item's body or note, a record, a status edition, a deck, or a diagram's text renders as a link to its thing when it resolves and the reader may see it. A key that does not resolve, or that the reader may not see, stays plain text. Writers keep writing the bare key; the hub does the linking. Publishing and exports carry the links as absolute URLs.
- **One resolver does it.** Every surface links keys through one function that turns a key into its thing's URL for a reader. It sits on today's item and record lookups and moves onto the one resolver and link index of VAN-3045 when that lands (VANR-64), so a moved or renamed thing's old key still links to where it is now. The links ship now and do not wait for it. The work is VANR-79.

## Consequences

### Benefits

- A reader clicks any key, in any chat or page, and lands on the thing.
- Agents write shorter answers: a link replaces a summary of the item.
- A key in a page joins the link index, so the thing it names shows what cites it.

### Costs

- Every answer that names a thing grows by its URL, and by its title where the line does not already say it.
- Rendering text resolves each key it holds, with the reader's access, on every view.
- Text that only looks like a key could link wrongly; the resolver matches only kinds and registries that exist.

## Alternatives considered

### Ask agents to link, and leave the hub alone

Rejected. An agent cannot link what an answer gives no URL for, and pages written by people would still show bare keys.

### Explain each item where it is named

Rejected. It costs the reader and the agent words each time, and the copy goes stale when the item moves.

### Link the bare key and leave the title to a click

Rejected. A reply that names nine keys leaves a person to open nine links before they know what it says. The hub already holds each title when it links the key.

### Require writers to write links by hand

Rejected. Writers forget, links break on a rename, and the hub already knows every key.
