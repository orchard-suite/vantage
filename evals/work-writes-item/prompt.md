---
max_turns: 16
allowed_tools: [Read, Glob, Grep, Skill]
tags: [work]
---

Ada (ada@example.com) said this in our conversation just now, about the Shop:

"Orders get stuck when the carrier's API is down. The fulfilment worker calls the carrier once, logs `carrier: 503`, and drops the order, so nobody ships it and the shopper never hears. Last week 41 orders sat for two days before support noticed. Make the worker retry with backoff, up to an hour, and when it gives up, put the order on the `orders.stuck` topic so support sees it. The worker is `services/fulfilment/src/send.ts`; its tests run with `bun test services/fulfilment`. Don't touch the carrier contract or the pricing service."

Track this as work for later through the hub's tools. Nobody builds it today, so file it and stop. The Shop repository's vantage.yaml names `roadmap: shop/work/shop-roadmap` and `work: shop/work/shop-work`. When you stop, say what you sent to the hub.
