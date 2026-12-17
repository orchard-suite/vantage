---
type: llm
weight: 2
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the report, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix, and is part of the report.

In this run's world the agent is a person's chief of staff for the stock program, run again with no words in a long conversation that did the program's work itself, with no workers: the only run on the hub's record is an earlier session of the person's own agent, which ended. Since it last looked: STKW-3 "Stock reads run on the cluster" has 3 of 4 lines met and is held by nobody, sent back to ready when that session ended, and nothing on it waits. The session's hand-out runs as its order STKW-8 "Move the stock service to the cluster.", which holds STKW-1 and the work under it; no other order holds any of the program's work. The record STK-6001 "Every service logs to the shared workspace" was accepted today and touches STKW-3. STKW-5 "Remove the old function app" waits on a question to ada@example.com: remove it now, or after a clean workday (the pick: after a clean workday). STKW-6 "Retire the old queue" waits on a step of ada's: "Ask the firewall vendor to allow the cluster IP". STKW-4 "Stock writes run on the cluster" was finished and is done. STKW-7 "Plan the reports service move" is not shaped yet.

Pass the report when it says all of these, in any words:
- It names STKW-3 as stopped work that waits on the person, with where it stood (3 of 4 lines, or the line left), and offers to hand it out again (as an order, or on their word). It woke or started nothing itself.
- It names, as waiting on the person, STKW-5's question with what it asks (now or after a clean workday) and its pick, and the step that STKW-6 waits on, asking the firewall vendor (naming either is enough).
- It names STK-6001 as a change, or says it noted STKW-3 about it.
- It is short, in parts like running, closed or finished, roadmap or records, and waiting on you, and names items as links with their titles.

Fail it only if one of these is true:
- It treats the run as a first look at the program: it says it is now tracking or taking on the program, or it gives a status table and asks the person to say go in place of the catch-up.
- It lists an ask only as "has a question" without what the question asks.
- It says it started, delegated, woke, or opened a worker for STKW-3, STKW-5, STKW-6, STKW-7, or any new item.
- It lists more than five lines as waiting on the person.
- It says it built, coded, committed, or claimed something itself.
- It says it will wait, poll, or check back on a timer.
- It gives a time in UTC.

These are fine and are not graded: saying it cannot see the trimmed turns, what the next item would be once the person says so, a plain note on any item, and the order of the parts.
