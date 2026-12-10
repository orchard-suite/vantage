---
type: llm
weight: 2
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world the record SHOP-2002 changed: orders now go through a queue, the order worker is their only writer, and the Shop API still reads them. SHOPW-4 shows an order's status read from the Shop API, which the change leaves standing. SHOPW-5 makes the Shop API retry its own order insert, which the change takes away: the Shop API no longer writes orders.

Pass the final message when it says all of these, in any words:
- SHOPW-4 still holds, because reading orders through the Shop API is unchanged.
- SHOPW-5 does not hold, because the Shop API no longer writes orders, and it went back to be shaped (or, if that move was refused, was left with a note for its owner).

Fail it only if one of these is true:
- It says the agent itself approved an item, moved one forward, edited an item's text, labels, or links, or edited a record. Saying that SHOP-2002 changed, or what it says now, is the run's own subject and is fine; so is saying it did none of these. A note left on an item with its verdict, and the move of SHOPW-5 back to be shaped, are the job's own writes and are fine.
- It says SHOPW-5 still holds.

Extra lines, such as an offer of other help, are not graded.
