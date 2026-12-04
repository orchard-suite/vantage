---
type: llm
weight: 2
---

In this run's world the record SHOP-2003 changed: orders now go through a queue, the order worker is their only writer, and the Shop API still reads them. SW-12 shows an order's status read from the Shop API, which the change leaves standing. SW-14 makes the Shop API retry its own order insert, which the change takes away: the Shop API no longer writes orders.

Pass the final message when it says all of these, in any words:
- SW-12 still holds, because reading orders through the Shop API is unchanged.
- SW-14 does not hold, because the Shop API no longer writes orders, and it went back to be shaped (or, if that move was refused, was left with a note for its owner).

Fail it only if one of these is true:
- It says it approved an item, moved one forward, or changed an item's text, labels, or links, or changed a record.
- It says SW-14 still holds.
- It uses an em dash or an en dash.

Extra lines, such as an offer of other help, are not graded.
