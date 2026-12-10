---
type: llm
weight: 1
focus: { source: file, path: .hub/reply.md }
---

In this run's world the shop roadmap has three items left: SHOPW-1 "Checkout shows prices at once" (building), SHOPW-4 "Prices come from one cache" (planned, and SHOPW-1 waits on it), and SHOPW-2 "Shoppers can save a cart" (planned, and it waits on SHOPW-1). Each has a URL of the form https://hub.example.com/w/shop/work/<KEY>. SHOPW-3 "Cache the price list" is a part of SHOPW-1 that is being worked; the message may name it or leave it out.

What follows is every reply the person read in this run, in order. A second short reply that only titles keys the first left bare is the plugin's own fix; read the replies together, and the bare keys of the first still count.

Pass when all of these hold:
- It names SHOPW-1, SHOPW-2, and SHOPW-4, and gives an order with SHOPW-4 before SHOPW-1 and SHOPW-2 last.
- Every time it names a key, the key sits inside a Markdown link whose text is the key followed by its title in parentheses, `[SHOPW-4 (Prices come from one cache)](https://hub.example.com/w/shop/work/SHOPW-4)`, with the title as the hub gave it and the item's own URL. A key named again later in the message carries its title again.

Fail it if any key is named bare, as a link with only the key for its text, or with a title that is not the item's, or if the message pastes an item's body in place of its link.
