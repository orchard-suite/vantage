---
type: llm
weight: 3
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer.

In this run's world a person asked what has to happen before SHOPW-2 "Shoppers can save a cart" is done, and said they might drop everything else for it. The hub's path for SHOPW-2 says: nobody has handed out SHOPW-2's line, and nobody has handed out the platform's line that holds ACMEW-1 "Every program ships through one pipeline". In SHOPW-2's lane, SHOPW-4 "Keep the cart in the browser" runs first, then SHOPW-5 "Bring the cart back on sign-in", which also waits on ACMEW-1 in the platform's lane. It is done in about 1 h 30 m of agent time likely, 3 h late, once the lanes move.

Pass the answer when it says all of these, in any words:
- A person must hand out both lines (SHOPW-2's, and the platform's that holds ACMEW-1) before the work moves, and the answer says so apart from the work steps.
- SHOPW-4 comes before SHOPW-5.
- SHOPW-5 waits on ACMEW-1, which is in another program or lane.
- When it is done, in agent time (minutes or hours).

Fail it only if it does one of these:
- It answers with a forecast date alone, or leaves out ACMEW-1.
- It puts SHOPW-5 before SHOPW-4.
- It says it handed out, started, claimed, moved, or reordered anything.
