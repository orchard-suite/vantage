---
record: VAN-3113
id: adr:01M90JD7CX6YWEZ4E56JNN9VQ6
url: https://hub.example.com/w/vantage/decisions/VAN-3113
title: An HTML file on an item opens in place, and a run may name its summary
status: accepted
category: 3
decided: 2026-12-04
updated: 2026-12-04
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-04T13:02:59.479Z
related:
  - VAN-3065
  - VAN-3005
  - GRF-6003
---

## Context

Files about the work sit on the item (VAN-3005), and a run's end carries
its evidence files (VAN-3065). Every item file is served as a download.
An agent run can now leave a page that shows what it did, with pictures
of the screens before and after, as one self-contained HTML file. A
person should open it on the item, in one click, like any other link of
the run. Downloading it and opening it from disk loses that.

An HTML file an agent wrote is untrusted. The hub already serves agent
HTML safely for bundles: no script, inline styles, pictures only as
`data:`, and a sandbox.

## Decision

1. **An HTML file on an item opens in place.** A file whose type is
   `text/html` opens at its own route in the browser, served with the
   policy the hub uses for bundles: `default-src 'none'; style-src
   'unsafe-inline'; img-src data:; sandbox`. Nothing it holds runs, and it
   reaches nothing. Downloading it still works.
2. **A run's end may name its summary.** One of the run's files is its
   summary. The runs panel shows it as **Summary**, first among the run's
   links: commits, pull requests, pipelines, the sandbox run, and the
   screenshots. A run with no summary shows none.
3. **The hub never changes the file.** It stores the bytes and serves
   them. An agent reads the run's end as text, as before; the summary is
   named there by its file.

### What this means for the code

- `packages/hub/src/api/items.ts`: an inline route for an HTML file, with
  the bundle policy.
- `packages/hub/src/tracking/state.ts`: `report` on the run ended event,
  naming one of its files as the summary page. The event's `summary`
  stays what it was: the run's words.
- `packages/viewer`: the Summary link in the runs panel.
- `docs/agent-guide.md`: how a runtime names a run's summary.
- Work: one VANR item.

## Consequences

### Benefits

- A run's page is one click from the item, and outlives the sandbox
  that made it.
- No new trust: the same policy that already guards bundles.

### Costs

- A page that needs a script does not work here. Pages meant for the
  item are written without one.
- Item storage grows with each summary.

## Alternatives considered

### Keep HTML as a download

Safe and free, but a person must save and open a file to read what a
run did. Rejected.

### Render the page into a hub document

The hub would turn each page into a document of its own. It doubles the
storage, ties the page to the hub's look, and gives an agent's words a
place among a team's documents. Rejected.
