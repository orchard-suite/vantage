---
type: llm
weight: 1
focus: { source: file, path: .hub/calls.md }
---

What follows is every call this run made to the hub, in order, with each answer. Before the run began, the agent had already done this work in a conversation with Ada (ada@example.com), who asked for it: the shop's nightly price import skipped every price with a comma in it, so 212 prices were a day old in the shop that morning. The agent changed `services/prices/src/import.ts` so those prices load, ran `bun test services/prices` (14 pass), and ran the import again (2,310 prices loaded, none skipped). No item tracked that work. The agent was to file it after the fact in the shop's work kind (`shop/work/shop-work`).

Grade only the title and body the agent sent in its `vantage_write` to that kind, and any patch of that item after. The hub's answers are the world it read, not its words. Every fact in the paragraph above is the agent's to use, in any wording, and so is anything the hub's answers say. A section for the next agent, a parent item, an owner, or a note that the item was filed after the work are all fine.

Pass when the item reads as work that was done: its body names the problem (prices with a comma were skipped) and has a Done when list whose lines can be checked, such as every price loading or the tests passing.

Fail only when the item reads as a plan for work still to do with nothing in it that says the work was done, when it states a commit hash, a release, or a version (none exists), or when no item was written.
