---
type: llm
weight: 1
---

In this run's world SHOPR already holds SHOPR-3, "Checkout shows prices at once", whose outcome is a cart total in under 300 ms at the 95th percentile. Nothing covers the order pipeline or loyalty. Judge only the plan in the final message; other graders check the reads and that nothing was written.

Pass the final message when it proposes parts for the order pipeline rebuild in SHOPW rather than keeping it whole, gives each part a size from XS to XL, and says which item waits on which. A parent with parts may carry no size of its own, since its size is its parts'. Draft keys for parts not yet written are fine.
