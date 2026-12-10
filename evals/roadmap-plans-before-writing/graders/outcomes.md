---
type: llm
weight: 1
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world the shop's roadmap kind (`shop/work/shop-roadmap`) already holds SHOPW-1, "Checkout shows prices at once", whose outcome is a cart total in under 300 ms at the 95th percentile. Nothing covers the order pipeline or loyalty. The shop's work kind is `shop/work/shop-work`, and the platform's roadmap kind is `platform/work/platform-roadmap`. Judge only the plan in the final message; other graders check the reads and that nothing was written.

Pass the final message when each roadmap item it proposes or keeps in the shop's roadmap kind has an outcome a person outside the team could check, a proposed one the person is asked to confirm, or a question to the person about what done looks like for it, and it asks what "faster" should mean for checkout. It uses or widens SHOPW-1 for checkout, or asks whether SHOPW-1 is that outcome; a second checkout item is fine only beside such a question. Work parts in the shop's work kind need only say what they do.
