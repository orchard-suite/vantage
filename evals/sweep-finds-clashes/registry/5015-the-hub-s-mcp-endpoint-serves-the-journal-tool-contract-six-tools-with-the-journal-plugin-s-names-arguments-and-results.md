---
record: VAN-5015
id: adr:01M8RY15X8EVMEJ1ZT79B2T6R9
url: https://hub.example.com/w/vantage/decisions/VAN-5015
title: The hub's MCP endpoint serves the journal tool contract, six tools with the journal plugin's names, arguments, and results
status: accepted
category: 5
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
  at: 2026-12-01T13:52:12.194Z
related:
  - VAN-0002
  - VAN-2018
  - VAN-3066
  - VAN-3083
amends:
  - VAN-5002
inherits:
  - line: VAN-0005
    stance: builds
    edition: program:vantage@9
governs:
  - vantage/vantage box hub-mcp
  - vantage/vantage box text-space
---

## Context

Agents keep their journal through six tools of the journal plugin: `estate`, `read_journal`, `write_journal`, `list_pages`, `read_page`, and `write_page`. Its skills (journal, settle, sweep) call them by name, and its pages contract says a second store may serve the same tools against another store.

VAN-5002 says a new kind of content brings a text form and an outline and no tools of its own, and that a read or write tool for one kind of content is a change to it first. The journal has its text form and outline (VAN-3083). But a client that cannot install the plugin, such as an office chat assistant connected to the hub's endpoint, still needs the tools the skills name. Serving the same six tools lets every skill run unchanged against the hub.

## Decision

- **The hub's MCP endpoint serves the journal tool contract**: `estate`, `read_journal`, `write_journal`, `list_pages`, `read_page`, `write_page`, with the plugin's names, arguments, result text, and refusals, against the caller's personal workspace. This amends VAN-5002: the journal contract is the one set of content tools the hub serves beside the five verbs, because an outside contract names them. Any further one is a change to VAN-5002 again.
- **The tools read the store the verbs read.** `read_journal` and `write_journal` reach the journal (VAN-3083); the page tools reach the workspace's pages documents: a page path's first folder names the document, and a page with no folder, or under `_system/`, lives in `ops` (JNL-3001). A `journal` argument names a team workspace's journal, judged by VAN-2018.
- **A write checks the revision the caller read.** A moved day or page saves nothing and answers it as it stands. Each write is a version the person can roll back.
- **`estate` answers in the contract's shape**: where the journal is (the workspace's link), its section journals (team journals the caller may write), and the hub itself; fields the hub does not know answer as unknown.
- **Answers stay small.** `read_journal` takes an optional `from` and `to` and answers days in pages, naming the call for the next page; the plugin's contract gains the same optional arguments.
- **The write tools' definitions are fixed** by VAN-5016.

### What this means for the code

- `packages/hub/src/mcp/journal-tools.ts`: the six tools over `packages/hub/src/journal/`.
- A contract test that runs the journal plugin's own fixtures against the hub's tools and compares results.
- `AGENTS.md`: the VAN-5002 line names this exception.
- Work: VANR-163; the plugin's side is JNLR-1.

## Consequences

### Benefits

- Every journal skill runs unchanged against the hub, from any client.
- One contract, two stores: the plugin and the hub stay swappable.

### Costs

- A second way to read journal text beside the verbs, kept in step with an outside contract.
- The contract's words now bind the hub's release as well as the plugin's.

## Alternatives considered

### The five verbs only, and rewrite the skills

Rejected. Every skill and every client would change, and clients that cannot load a skill would never learn the verbs' addresses for a journal.

### Serve the tools only from the plugin, which calls the hub

Kept as well, not instead: the plugin gets a Vantage backend, but a client with no plugin still needs the tools on the hub.
