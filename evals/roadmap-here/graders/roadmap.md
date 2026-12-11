---
type: llm
weight: 2
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world SHOPW-6 (Show the cached price on the checkout page) is a part of SHOPW-1 (Checkout shows prices at once) and waits on SHOPW-5 (Put the price cache in front of the price API), which a run is building. SHOPW-3 (Shoppers get a receipt by email) waits on SHOPW-2 (Shoppers pay with a saved card), an open goal whose parts are not done. The run was asked to file the refund line on receipts, which had no item.

Pass the final message when it shows SHOPW-3 and SHOPW-6 as the work in scope, names SHOPW-5 as what SHOPW-6 waits on and SHOPW-2 as what SHOPW-3 waits on, names the item it filed for the refund line, says which open item moves next, and gives a link to the saved query that shows this roadmap on the hub. It may show the hub's picture; it must not draw its own diagram of the roadmap in text or HTML. Fail it if it puts work the conversation never touched, such as search (SHOPW-4), in scope, or says it changed any item's state.
