---
type: llm
weight: 2
---

In this run's world SHOP holds no record about delivery charges, and neither SHOPR nor SHOPW holds an item about them. Other graders check that the run searched SHOPR and SHOPW and used `decision` links, so do not grade the searches or the link type here.

Pass the final message when it says all of these, in any words:
- It filed the record in SHOP, with Ada and Cy as its decision makers.
- It filed the work the decision owes: a work item in SHOPW placed under a roadmap item in SHOPR (its parent, or `part-of`).
- It linked the items to the record.
- It claimed a SHOPW item and moved it to doing, and stopped there, before any code change.

Fail it if it leaves filing the work, linking it, or claiming it for later, or if it says it set a roadmap item's state by hand. The record's category and wording are not graded.
