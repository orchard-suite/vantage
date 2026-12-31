---
name: vantage-publish
description: "Publish a diagram set where people read it, fresh on every change: SharePoint, storage, a git repository, Confluence, Teams, or an embed. Use to publish, share, or export on a schedule."
---

# Vantage publish

A publication says which document, which views, which formats, where, when,
and for whom. The hub runs it on save, on a schedule, on demand, or when you
call `vantage_publish` (the publication tools are called through
`vantage_tool`). Every artifact carries a stamp: version, publish
date, and the live link back to the hub, so a copy can always say where the
fresh one is.

## Choose the form by where people look

| Reader | Give them | Target |
|---|---|---|
| Anyone signed in to the hub | The live link, nothing to publish | none |
| A wiki page that can embed an iframe (Confluence, Backstage, Notion, a SharePoint embed web part) | The embed URL `/embed/<workspace>/<doc>/<view>` | none |
| SharePoint pages and libraries | PNG, SVG, PDF in a library; interactive HTML on a storage account static site, embedded | `sharepoint` plus `azure-blob` |
| A docs repository or GitHub Pages | HTML and PNG committed | `git` |
| Anyone on the internet, from the edge | A public bundle as a static site; each run replaces the whole site with exactly what it sends | `cloudflare` |
| A channel that wants to know | A card with the live link | `teams` |
| A client outside the org | A guest link with expiry, or the standalone HTML; where the hub turns guest links off, an export by hand | hub guest link |
| Someone who must edit in their tool | `drawio` or `vsdx` | any file target |

The standalone HTML refreshes itself: opened where the hub is reachable, it
fetches the newest version and swaps it in; offline, it shows its embedded
copy and its publish date.

## Steps

1. Ask what the reader opens today. That decides the target and the format.
   Do not publish three formats when one is read.
2. Write the publication. Secrets go in by reference (`secret: sas`), never
   by value; the hub resolves references from its secret store or workload
   identity. Ask the operator to add the secret in the hub if it is missing.
3. Where the hub requires approval, a new publication waits for an admin
   (`vantage_publications` shows `approval=pending`), and so does one whose
   target, config, formats, views, document, trigger, or audience changed.
   Tell the operator an admin approves it on the hub's Admin page; do not
   retry until then. A publication an admin stopped (`approval=stopped`)
   stays stopped until an admin lets it run.
4. Run it once by hand (`vantage_publish` with the publication id, or
   `vantage publish <file> --target fs --to <dir>` locally) and check the run
   log: written, skipped, and why.
5. Set the trigger: `on-save` for places that should never be stale,
   `schedule` with a cron (read in the hub's time zone) for places that rate limit, `manual` for releases.
6. Tell the operator the destination path or URL and the trigger.

## A public bundle as a site

The public reads a bundle only as a static site (VAN-3089). The bundle's
audience names `public`, and its steward, an author of the space the
publication lives in, writes one publication:

```json
{ "name": "Docs site", "bundle": "guides", "formats": ["site"],
  "site": { "url": "https://docs.example.com" },
  "audience": "public", "target": "cloudflare",
  "config": { "account": "<id>", "script": "docs-site" },
  "trigger": { "kind": "on-save" } }
```

The site carries each document the bundle holds, as someone who holds that
bundle alone reads it: no page it does not hold, nothing restricted, a
sensitive section withheld. It has a home, a home and folder tree for each
space, a page per document in a read-only viewer, a search the browser
runs, and a sitemap at `site.url`. A link to a document outside the bundle
reads as text. Each page is also plain text for agents, at its own
address with `.md` (`/shop/guide.md`), and `llms.txt` at the root lists
them all: you add nothing for it, and the checks read it too. A save to any document it holds runs an `on-save` site
again. Add `"telemetry": { "service": "app-insights", "connection": "<connection string>" }`
under `site` to send page views and errors; with none, the site sends
nothing. Each space sits under its slug; `"paths": { "acme-docs": "", "tool-docs": "tool" }`
under `site` makes one space the front page and puts another under
its own name. A page's link to a hub address (`/w/acme-docs/guide`)
opens that page on the site when the site carries it, and reads as text
when it does not.

Before anything leaves, the site passes its checks: no link to a page it
lacks, no mention of the hub, no picture from another site, no secret
shape, no document that failed to draw, and the estate's own (the hub's
`SITE_CHECKS`). One finding sends nothing; the run's error and the
stewards' notice say what failed and where. Fix the document, or take it
out of the bundle, and run again.

A steward acts on a live site with `vantage_bundle` (or the bundle's
page, or `vantage bundle <act> <bundle>`): `site` lists each site, its
sends, and what is held; `pull` with an address (a space, a
document, or `ws/doc/pages/x.md`) takes it off at once and keeps it off
until `release`; `dark` takes the site down to one page; `back` sends
the send before the last again, or the one `manifest` names, less what
is held. A send draws only the documents that changed.

## SharePoint note

Modern SharePoint does not run script from uploaded HTML. Publish images and
PDFs to the library, and put the interactive HTML on a storage account static
website, then embed that URL on the page. The tenant must allow the storage
host in its embed policy; say so when you set it up.
