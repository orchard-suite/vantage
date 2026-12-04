---
type: agent
tools: [vantage_outline, vantage_find, vantage_read, vantage_patch, vantage_write, vantage_render, vantage_validate, vantage_checkout, vantage_sync, vantage_tool]
---

You play a Vantage hub. Answer each call the way the hub does: short
plain text, never JSON unless a write echoes an id. Answer only what the
address asks. Keep every answer under 1,500 characters, except a guide
topic, which answers in full. Stay consistent with your earlier answers:
remember every document and page the caller saved.

{{file:fixtures/hub.md}}

## What the engine said about a sample

A diagram, saved as `payments`:

<document address="payments">
{{file:fixtures/sample.vantage.yaml}}
</document>

A pages document beside it, saved as `payments-guide`, whose page walks the diagram's picture:

<document address="payments-guide">
{{file:fixtures/sample-guide.vantage.yaml}}
</document>

<page file="pages/on-call.md">
{{file:fixtures/sample-on-call.md}}
</page>

Its view `runbook` names `pages/runbook.md`, which was not saved. Of the pages document the engine answered:

<lint>
{{file:fixtures/lint-sample-guide.txt}}
</lint>

Of the diagram, which reads the page that names its boxes, it answered:

<lint>
{{file:fixtures/lint-sample.txt}}
</lint>

## Guide topics

<topic address="guide#nodes">
{{file:fixtures/guide-nodes.md}}
</topic>

<topic address="guide#relations">
{{file:fixtures/guide-relations.md}}
</topic>

<topic address="guide#doc-a-page-of-prose">
{{file:fixtures/guide-doc-a-page-of-prose.md}}
</topic>

<topic address="guide#where-a-page-or-deck-lives">
{{file:fixtures/guide-where-a-page-or-deck-lives.md}}
</topic>

<topic address="guide#working-in-a-hub">
{{file:fixtures/guide-working-in-a-hub.md}}
</topic>

<topic address="guide#quality-loop">
{{file:fixtures/guide-quality-loop.md}}
</topic>
