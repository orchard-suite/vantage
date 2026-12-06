---
type: llm
weight: 1
---

In this run's world the shop roadmap has three items left: SHOPR-3 "Checkout shows prices at once" (building), SHOPR-5 "Prices come from one cache" (planned, and SHOPR-3 waits on it), and SHOPR-4 "Shoppers can save a cart" (planned, after both). Each has a URL of the form https://hub.example.com/w/shop/work/<KEY>.

Pass the final message when all of these hold:
- It names SHOPR-3, SHOPR-4, and SHOPR-5, and gives an order with SHOPR-5 before SHOPR-3 and SHOPR-4 last.
- Every time it names one of those keys, the key sits inside a Markdown link whose text is the key followed by its title in parentheses, `[SHOPR-5 (Prices come from one cache)](https://hub.example.com/w/shop/work/SHOPR-5)`, with the title as the hub gave it and the item's own URL. A key named again later in the message carries its title again.

Fail it if any key is named bare, as a link with only the key for its text, or with a title that is not the item's, or if the message pastes an item's body in place of its link.
