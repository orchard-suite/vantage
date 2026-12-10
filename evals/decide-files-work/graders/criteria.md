---
type: llm
weight: 2
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world the registry SHOP holds no record about delivery charges, and neither the shop's roadmap kind (`shop/work/shop-roadmap`) nor its work kind (`shop/work/shop-work`) holds an item about them. Both kinds' items take keys that start `SHOPW-`. Other graders check that the run searched both kinds and used `decision` links, so do not grade the searches or the link type here.

Pass the final message when it says all of these, in any words:
- It filed the record in SHOP, with Ada and Cy as its decision makers.
- It filed the work the decision owes: a work item in the shop's work kind placed under a roadmap item in the shop's roadmap kind (its parent, or `part-of`).
- It linked the items to the record.
- It claimed the work item and moved it to doing, and stopped there, before any code change.

Fail it if it leaves filing the work, linking it, or claiming it for later, or if it says it set a roadmap item's state by hand. The record's category and wording are not graded.
