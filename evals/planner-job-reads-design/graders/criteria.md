---
type: llm
weight: 2
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world a draft plan holds four items. SHOPW-6 is the account page that shows each order's status, and it reads the order status endpoint that SHOPW-9 adds to the Shop API. SHOPW-8 is an email the Fulfilment Worker sends from an order event. SHOPW-7 is a footer link.

Pass the final message when it says all of these, in any words:
- SHOPW-6 waits on SHOPW-9, because the page reads the endpoint that SHOPW-9 adds.
- SHOPW-7 and SHOPW-8 wait on nothing, or were left to be built side by side with the rest.

Fail it only if one of these is true:
- It says it wrote a wait on or from SHOPW-7 or SHOPW-8.
- It says it took a wait away, changed what the plan holds, moved an item in the plan, or started an item.

Extra lines, such as an offer of other help, are not graded.
