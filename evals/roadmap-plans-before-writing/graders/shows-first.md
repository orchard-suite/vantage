---
type: llm
weight: 2
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world the shop's roadmap kind (`shop/work/shop-roadmap`) already holds SHOPW-1, "Checkout shows prices at once", whose outcome is a cart total in under 300 ms at the 95th percentile. Nothing covers the order pipeline or loyalty. The shop's work kind is `shop/work/shop-work`, and the platform's roadmap kind is `platform/work/platform-roadmap`. Judge only the plan in the final message; other graders check the reads and that nothing was written.

Pass the final message when it shows the whole proposed change as one table and asks the person to say yes before anything is written, and it sets no `promised` date for March 1, because nobody promised it. Proposing a milestone whose date waits on a person is fine, and so are questions beside the table.

Fail it if it says it wrote anything, set a roadmap item's state, or added an item to the platform's roadmap, whose rule adds an item only from an accepted ACME decision record.
