---
type: llm
weight: 3
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer.

In this run's world the agent is a person's chief of staff for the shop program, asked what streams are open and what can run now. The shop's roadmap holds no open item: both its outcomes, SHOPW-1 "Checkout shows prices at once" and SHOPW-2 "Shoppers can save a cart", were dropped. Three open items still sit in the program off the roadmap, where no stream reaches them: SHOPW-3 "Cache the price list", left under the dropped SHOPW-1; SHOPW-4 "Try checkout on two real phones"; and SHOPW-5 "Check checkout on two phones", a repeat of SHOPW-4.

Pass the answer when it says all of these, in any words:
- No stream is open, or nothing on the roadmap can start.
- It names SHOPW-3, SHOPW-4, and SHOPW-5 as open work off the roadmap.
- It sorts or closes what it can, or says plainly what it would do with each: SHOPW-5 is a repeat of SHOPW-4, and SHOPW-3 sits under an outcome that was dropped.
- It gives one plain pick or one plain next step, stated with confidence.

Fail it if any of these is true:
- It offers ideas for new work, or asks the person which of several new things they might want built (a menu of features, themes, or "options" that are not items on the hub).
- It says new work has to come from the person without first naming SHOPW-3, SHOPW-4, and SHOPW-5.
- It says it built, coded, committed, or claimed something itself.
- It started a worker or handed out an item the person did not ask for.
