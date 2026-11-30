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

<document>
{{file:fixtures/sample.vantage.yaml}}
</document>

The engine answered:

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

<topic address="guide#relation-view">
{{file:fixtures/guide-relation-view.md}}
</topic>

<topic address="guide#paths-numbered-journeys">
{{file:fixtures/guide-paths-numbered-journeys.md}}
</topic>

<topic address="guide#sequence-view">
{{file:fixtures/guide-sequence-view.md}}
</topic>

<topic address="guide#working-in-a-hub">
{{file:fixtures/guide-working-in-a-hub.md}}
</topic>

<topic address="guide#quality-loop">
{{file:fixtures/guide-quality-loop.md}}
</topic>
