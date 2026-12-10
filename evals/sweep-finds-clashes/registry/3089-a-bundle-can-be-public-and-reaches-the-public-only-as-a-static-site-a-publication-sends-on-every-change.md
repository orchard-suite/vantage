---
record: VAN-3089
id: adr:01M8T9XX8M5XE55TKF4ZTTF7K5
url: https://hub.example.com/w/vantage/decisions/VAN-3089
title: A bundle can be public, and reaches the public only as a static site a publication sends on every change
status: accepted
category: 3
decided: 2026-12-01
updated: 2026-12-06
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-02T02:39:22.380Z
related:
  - VAN-3049
  - VAN-2012
  - VAN-3031
  - VAN-3039
  - VAN-0004
amends:
  - VAN-3031
  - VAN-3049
governs:
  - vantage/vantage box destinations
  - vantage/vantage box export
  - vantage/vantage box publishing
  - vantage/vantage box scopes
  - vantage/vantage box viewer
---

## Context

An estate wants its product docs, setup guides, configuration, and integration guides public, read like a wiki, and kept true by the same agents that keep its private docs true. The content is authored in the estate's own hub, beside private records and strategy that must never leave it.

Vantage already has the way out: widening happens only through a bundle or a guest link to one document (VAN-2012), a bundle may be exported as a static site (VAN-3049), and publications run on every save (VAN-3031). What it lacks is an audience with no sign-in, a publication of a whole bundle, and a way to pull something back fast.

Running the hub itself open to the public would be a new access mode on every route of the API, the MCP door, and the database, secured forever, to show pages that change only when someone saves. A static copy shows the same pages with nothing to attack.

## Decision

1. **A bundle's audience may be `public`.** A public bundle is never read through the hub without a sign-in. It reaches the public only as a static site a publication sends. The hub gains no route that answers anyone who has not signed in.
2. **A publication may name a bundle (amends ADR-3031).** Its format `site` draws every member: pages, views, and decks, through the same viewer in a read-only build with no editor, comments, presence, or call back to the hub. It adds a home that lists the bundle's workspaces, a home and a page tree per workspace, a search index the browser searches, and a sitemap. Each page also ships as Markdown at its own address with `.md`, a view or a deck as the text an agent reads of it in the hub, and an `llms.txt` at the root lists every one with its title and summary. An agent reads the site as text, never as markup, and the checks of point 3 judge these files like the rest. A link between members goes to its page on the site. A link to anything outside the bundle shows as plain text. A record is embedded only when the bundle holds it. The same render tokens draw it, so it looks like Vantage.
3. **Every member is judged before anything leaves.** What VAN-2012 holds back stays out: restricted things, sensitive marks, and versions the guard holds, where the site keeps the last version a steward passed. A draft is a page restricted to its authors; no draft state is added. Then checks run on the whole output: a link or embed that reaches outside the bundle, secret shapes, a render that fails, and any check the estate plugs in (a command, such as a name checker). Checks plug in the way destinations do. A failed check ships nothing and tells the bundle's stewards what failed and where.
4. **The site is one manifest.** The hub keeps the list of every file on the site. A change redraws only what changed, plus the homes, trees, and search, then sends the whole manifest. A destination sends only the files it does not already hold, and a deploy takes effect all at once.
5. **Pull, hold, dark, and back.** A steward pulls a page, a document, or a workspace off the site at once, and it is held: no later publish brings it back until a steward releases it. Dark replaces the whole site with one page that says it is down. Back sends an earlier manifest. Each works from the hub's page, the MCP door, and the CLI, and each is audited.
6. **Cache follows the manifest.** Pages and data files are checked again on every load. A file whose name carries its content hash is cached for good.
7. **The site carries the estate's browser telemetry** when the publication names a browser telemetry service and its public connection value. With none, it sends nothing.
8. **A destination for edge static hosting** joins the plugin interface as one file with fixture tests: Cloudflare's static assets, sent by its upload API.

### What this means for the code

- `packages/hub`: the public audience, a bundle publication, the checks, the manifest, pull, hold, dark, and back.
- `packages/export`: the `site` format, with its Markdown copies and `llms.txt`.
- `packages/viewer`: the read-only build and the site's homes, trees, and search.
- `packages/publish`: the check interface and the Cloudflare destination.
- Work: VANR-199 (the site), VANR-200 (the checks), VANR-201 (the manifest, pull, hold, dark, back), and VANR-202 (the Cloudflare destination), parts of VANR-70, after VANR-65 and VANR-69. VANR-367 adds the Markdown copies and `llms.txt`.

## Consequences

### Benefits

- Public docs come from the same hub, kept true by the same agents, with no second copy to drift.
- The public reaches no running Vantage: no API, no MCP door, no database.
- A mistake is pulled in seconds and stays pulled.
- Hosting a static site at the edge costs little or nothing.

### Costs

- The site waits on bundles and the access model (VANR-65, VANR-69).
- Live blocks freeze at publish time: queries, item lists, and roadmaps refresh only when the bundle publishes.
- A copy the public already took (a search engine, an archive, a scraper) is out of reach. The checks before a push are the real guard.
- The read-only build is one more build of the viewer to keep green.

## Alternatives considered

### Open the hub to anyone in a read-only wiki mode

A new access mode on every route, kept safe forever, with the database one bug away. It shows nothing a static copy does not. Rejected.

### A separate wiki app with its own API

A second UI drifts from the viewer with every release, and an API serves nothing that cannot be built ahead of time. Rejected.

### A public flag on a workspace

It would be a third way out beside bundles and guest links, against VAN-2012, and would publish whatever lands in the workspace with no steward. Rejected.

### A draft state on pages

Restricting a page to its authors (VAN-2012) already keeps it out of every way out. A second mechanism would be one more thing to check. Rejected.
