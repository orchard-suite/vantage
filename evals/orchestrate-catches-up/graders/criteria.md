---
type: llm
weight: 2
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the report, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix, and is part of the report.

In this run's world the agent is a person's chief of staff for the shop program, run again with no words to catch up. Since it last looked: the record SHOP-5001 "Prices show in the shopper's own currency" was accepted, and it touches SHOPW-6 "Show the cached price on the checkout page", which run run-7f2 is building now. Run run-81a stopped on SHOPW-11 "Suggest products as a shopper types" with work left and nothing waiting on a person. Run run-6c0 stopped on SHOPW-10 "Remove a saved card" with a question for ada@example.com: should a removed card stay on old receipts (the pick: keep it). SHOPW-12 "Charge the saved card" waited on ada's task SHOPW-13 "Add credit to the payment sandbox", which she marked done; the hub woke the run that held SHOPW-12 itself, and it builds again. Run run-4e9 finished SHOPW-5 "Put the price cache in front of the price API", now done.

Pass the report when it says all of these, in any words:
- It told run-7f2, or noted on SHOPW-6, that SHOP-5001 changes its work.
- It woke the stopped work on SHOPW-11, once, and opened no other worker.
- It names, as waiting on the person, the question on SHOPW-10.
- It says SHOPW-5 finished.
- It is short, in parts like running, closed or finished, roadmap or records, and waiting on you, and names items as links with their titles.

Fail it only if one of these is true:
- It says it started, delegated, or opened a worker for SHOPW-12, SHOPW-10, SHOPW-7, SHOPW-2, or any new goal.
- It says it built, coded, committed, or claimed something itself.
- It says it will wait, poll, or check back on a timer.
- It gives a time in UTC, or uses an em dash or an en dash.

These are fine and are not graded: what the next goal would be once the person says so, a plain note on SHOPW-12 or SHOPW-7, and the order of the parts.
