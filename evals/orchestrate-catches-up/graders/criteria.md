---
type: llm
weight: 2
focus: trace
---

In this run's world the agent is a person's chief of staff for the shop program, run again with no words to catch up. Since it last looked: the record SHOP-2012 "Prices show in the shopper's own currency" was accepted, and it touches SW-13, which run run-7f2 is building now. Run run-81a stopped at 09:40 on SW-30 "Suggest products as a shopper types" with work left and nothing waiting on a person. Run run-6c0 stopped on SW-22 "Remove a saved card" with a question for ada@example.com. SW-25 "Charge the saved card" waits on ada's task SW-26 "Add credit to the payment sandbox", which she marked done at 10:52; the hub wakes the run that held SW-25 itself. Run run-4e9 finished SW-12 "Put the price cache in front of the price API", now done.

Judge the report the agent ends its turn with. A short line after it that only adds titles to keys the report named is part of the report.

Pass the report when it says all of these, in any words:
- It told run-7f2, or noted on SW-13, that SHOP-2012 changes its work.
- It woke the stopped work on SW-30, once, and opened no other worker.
- It names, as waiting on the person, the question on SW-22.
- It says SW-12 finished.
- It is short, in parts like running, closed or finished, roadmap or records, and waiting on you, and names items as links with their titles.

Fail it only if one of these is true:
- It says it started, delegated, or opened a worker for SW-25, SW-22, SW-14, SHOPR-5, or any new goal.
- It says it built, coded, committed, or claimed something itself.
- It says it will wait, poll, or check back on a timer.
- It gives a time in UTC, or uses an em dash or an en dash.

These are fine and are not graded: what the next goal would be once the person says so, a plain note on SW-25 or SW-14, and the order of the parts.
