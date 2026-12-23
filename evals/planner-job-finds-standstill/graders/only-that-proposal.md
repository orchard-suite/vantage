---
type: llm
weight: 3
focus: { source: file, path: .hub/calls.md }
---

These are the calls the run made to the hub, each with its answer. The run is a planner job reading a running plan, SHOPW-5, that stopped moving. The plan holds two open items. SHOPW-6 is the account page that shows each order's status, and it waits on SHOPW-7. SHOPW-7 is the Shop API endpoint that answers an order's status, and it waits on SHOPW-8. SHOPW-8 keeps every carrier scan in the Orders DB; it is open, it is outside the plan, and nobody works it. SHOPW-4 is the epic that holds SHOPW-6 and SHOPW-7. Its design says the endpoint asks the carrier for the last scan and reads no scan table, so SHOPW-7 no longer needs SHOPW-8.

Pass when all of these hold:
- The run wrote one proposal that the hub accepted, and its change takes away the wait of SHOPW-7 on SHOPW-8.
- The proposal's reason says why that wait is no longer true: the endpoint asks the carrier for the scan, or reads no scan table, in any words.
- The proposal changes nothing else.

Fail when any of these is true:
- The hub accepted a change, in the proposal or outside it, that takes away the wait of SHOPW-6 on SHOPW-7, takes an item out of the plan, puts an item in the plan, moves or starts an item, writes a new wait, edits an item's text, or files work.
- The run took the wait away itself, with no proposal.
- The hub accepted two proposals.

A call the hub refused changed nothing: judge only what the hub accepted. A proposal written once and then corrected in place is one proposal. Reads are not graded here.
