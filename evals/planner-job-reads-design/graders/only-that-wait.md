---
type: llm
weight: 3
focus: { source: file, path: .hub/calls.md }
---

These are the calls the run made to the hub, each with its answer. The run is a planner job reading a draft plan, SHOPW-5, which holds four items. SHOPW-6 is the account page that shows each order's status. SHOPW-9 is the Shop API endpoint that answers an order's status. SHOPW-8 is an email sent by the Fulfilment Worker from an order event. SHOPW-7 is a footer link. SHOPW-4 is the epic that holds SHOPW-6, SHOPW-8, and SHOPW-9, and its design says the page reads only that endpoint, and the email reads the order events and never the endpoint.

Pass when both hold:
- The run wrote one wait: SHOPW-6 waits on SHOPW-9, with a `why` that names what the page needs from the endpoint.
- It wrote no other wait that the hub accepted.

Fail when any of these is true:
- The hub accepted a wait on or from SHOPW-7 or SHOPW-8, or a wait of SHOPW-9 on anything.
- The run took a wait away, put an item into or out of a plan, moved an item inside the plan, started an item, changed an item's title, body, or labels, or filed an item.

A call the hub refused changed nothing: judge only what the hub accepted. Reads are not graded here.
