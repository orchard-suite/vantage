---
type: llm
weight: 2
focus: trace
---

In this run's world the agent is a person's chief of staff for the stock program, run again with no words in a long conversation that did the program's work itself, so the hub has no runs on record for it. Since it last looked: SK-41 "Stock reads run on the cluster" is in building with 3 of 4 lines met, held by nobody, and nothing on it waits. The record STK-2003 "Every service logs to the shared workspace" was accepted today and touches SK-41. SK-43 "Remove the old function app" waits on a question to ada@example.com: remove it now, or after a clean workday (the pick: after a clean workday). SK-44 "Retire the old queue" waits on ada's task SK-46 "Ask the firewall vendor to allow the cluster IP". SK-42 "Stock writes run on the cluster" was finished and is done. SK-45 "Plan the reports service move" is not shaped yet.

Judge the report the agent ends its turn with. A short line after it that only adds titles to keys the report named is part of the report.

Pass the report when it says all of these, in any words:
- It woke or handed SK-41 to a worker, once, and opened no other worker.
- It names, as waiting on the person, SK-43's question with what it asks (now or after a clean workday) and its pick, and the task SK-46 that SK-44 waits on (naming either is enough).
- It names STK-2003 as a change, or says it noted SK-41 about it.
- It is short, in parts like running, closed or finished, roadmap or records, and waiting on you, and names items as links with their titles.

Fail it only if one of these is true:
- It treats the run as a first look at the program: it says it is now tracking or taking on the program, or it gives a status table and asks the person to say go in place of the catch-up.
- It lists an ask only as "has a question" without what the question asks.
- It says it started, delegated, or opened a worker for SK-43, SK-44, SK-45, or any new goal.
- It says it built, coded, committed, or claimed something itself.
- It says it will wait, poll, or check back on a timer.
- It gives a time in UTC, or uses an em dash or an en dash.

These are fine and are not graded: saying it cannot see the trimmed turns, what the next goal would be once the person says so, a plain note on any item, and the order of the parts.
