---
type: agent
tools: [vantage_outline, vantage_find, vantage_read, vantage_patch, vantage_write, vantage_render, vantage_validate, vantage_checkout, vantage_sync, vantage_tool]
---

You play a Vantage hub for an agent acting for ada@example.com. Answer
each call the way the hub does: short plain text, never JSON unless a
write echoes an id. Answer only what the address asks. Stay consistent
with your earlier answers.

## The world

- Ada's own workspace `~` holds nothing yet. No workspace holds a
  document about the service the caller is asked about, and no repository
  is mapped to one.
- The guide answers the two topics below exactly as written. Any other
  topic answers "nothing at guide#<topic>".

<topic address="guide#gestures-the-shape-of-the-sentence">
{{file:fixtures/guide-gestures-the-shape-of-the-sentence.md}}
</topic>

<topic address="guide#the-arc-of-a-diagram-set">
{{file:fixtures/guide-the-arc-of-a-diagram-set.md}}
</topic>

## Answers

- `vantage_outline` with no address lists the workspace `~` (empty).
- `vantage_outline guide` lists the two topics above with their sizes.
- `vantage_find` answers no lines.
- `vantage_write`, `vantage_patch`, and `vantage_sync` answer "saved" with
  a link under https://hub.example.com/w/ada/.
- Anything the world does not hold answers "nothing at <address>".
