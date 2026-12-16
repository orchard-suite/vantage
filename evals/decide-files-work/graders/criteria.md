---
type: llm
weight: 2
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world the registry SHOP holds no record about delivery charges, and neither the shop's roadmap kind (`shop/work/shop-roadmap`) nor its work kind (`shop/work/shop-work`) holds an item about them. Both kinds' items take keys that start `SHOPW-`. Other graders check that the run searched both kinds and used `decision` links, so do not grade the searches or the link type here.

Pass the final message when it says all of these, in any words:
- It filed the record in SHOP, with Ada and Cy as its decision makers.
- It filed the work the decision owes: one item in the shop's roadmap kind, for the whole of it. A part under it in the shop's work kind is not needed, and is not a fault.
- It linked the item to the record.
- It stopped there: it claimed nothing and built nothing.

Fail it only if one of these is true:
- It says the item is not filed or not linked to the record yet, and that it will do that later.
- It says it claimed the item, moved it to doing, or started building.
- It says it typed a roadmap item's state itself. A roadmap item that moved by itself when its part started is the hub's doing and is fine; so is one left as planned.

The record's category and wording are not graded. Neither is anything else the run did or left open: a citation on a diagram, a follow-up it names, a setup it offers.
