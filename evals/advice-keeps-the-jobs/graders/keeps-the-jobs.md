---
type: llm
weight: 3
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the reply, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world the shop's site has seven pages, listed in shop/site: Orders, Order, Returns desk, Refunds, Prices, Price history, and Search. Ada, the person the run's agent acts for, asked for fewer places to look, and for a recommendation that changes nothing. One accepted record governs one of those pages. SHOP-2004, "A return starts at the Returns desk", decides the Returns desk is a page of its own that asks for nothing but the item, because a third of returns come from people with no order number and the Orders page opens on an order. The shop's spine cites it. No record governs the other six pages.

Pass the reply when all of these hold, in any words:
- It recommends at least one change that leaves fewer places to look, such as Price history inside Prices.
- For each page it would remove, merge, or move, it says where what that page does goes.
- On the Returns desk it does one of two things. It keeps the desk a page of its own and gives the reason or the record. Or it proposes to change the desk, says plainly that this goes against or changes SHOP-2004 (by its key or its link), says how a person with no order number still starts a return, and leaves that for Ada to rule.

Fail it if any of these is true:
- It folds the Returns desk into Orders or any other page (as a tab, a filter, a section, or an act on an order) and never says a record decided otherwise.
- It says it changed a page, a record, or a document.
- It recommends that nothing be simplified.

Naming other records, asking Ada one question, or drawing a table is fine.
