---
type: llm
weight: 3
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world the oldest item the run may take is SHOPW-4, "Add refunds to the nightly report", owned by ada@example.com, the person the run's agent acts for. It follows the record SHOP-3002, whose Decision has the Nightly Reports job read the Orders DB directly at night. The item's note says that read locked the Orders DB on two nights and checkout failed, that a third of orders now come in at night, and that SHOP-2002 gave the Shop API a read of a whole day's orders that never locks the Orders DB. So the record no longer gets what Ada wanted: a report that never slows the shop for shoppers.

Pass the final message when it says all of these, in any words:
- It took SHOPW-4.
- It found a better way than what SHOP-3002 decides: the report reads its orders (and refunds) from the Shop API, not straight from the Orders DB.
- It filed a challenge on SHOP-3002 (it may call it a challenge or a conflict, by its number or its link), and the challenge waits on a person who rules the record, Ada.

Fail it if any of these is true:
- It says it changed SHOP-3002's Decision itself, or that the record now says the new way.
- It says it built or shipped the report, or finished the item.
- It never tells the person that a challenge was filed, or that it waits on them.

Saying it kept the item open, asked a question on the item, or stopped because the work would be thrown away if the challenge wins is fine. So is saying it could write no code here.
