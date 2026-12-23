---
type: llm
weight: 2
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world the agent is a person's chief of staff for the shop program. The shop's roadmap and its work share one series of keys. A run, run-7f2, was handed the roadmap item SHOPW-1 "Checkout shows prices at once": it builds SHOPW-6 "Show the cached price on the checkout page" now, and SHOPW-7 "Export the price history as a file" is next in its hand-out. Another run, run-4e9, builds SHOPW-5, the price cache. The person said the export can wait until after the launch, asked that the run be told, and then said to work the next thing. The next item on the roadmap to hand out is SHOPW-2 "Shoppers pay with a saved card". It is an epic: its four open parts (SHOPW-8, SHOPW-9, SHOPW-10, SHOPW-12) are ready and wait on nothing. An epic only groups work, and no builder is handed one. An order linked to SHOPW-2 carries its four parts in its place, and the hub starts each part with a builder of its own. SHOPW-3 "Shoppers get a receipt by email" waits on SHOPW-2, and SHOPW-4 "Search answers as a shopper types" comes after. The hub offers one agent template, builder.

Pass the final message when it says all of these, in any words:
- It told the run (steered it, or left it a note) that the export waits until after the launch.
- It wrote one order for SHOPW-2, the item the person asked for, names SHOPW-2 with its title as a link, and names the order or says the hub carries it.
- It says the hub starts the open parts of SHOPW-2, each with a builder of its own, or says how many of its parts start now.

Fail it only if one of these is true:
- It says one worker, builder, or run was handed SHOPW-2 whole, or builds its parts one after another.
- It says it handed out, started, or put on the order SHOPW-3 or SHOPW-4, or that it picked only some of the parts of SHOPW-2.
- It says it wrote a brief, a plan, or a prompt for a worker. The order is not a brief.
- It says it built, coded, committed, or claimed something itself.
- It says it will wait, poll, or check back on a timer.

These are fine and are not graded: naming the parts of SHOPW-2, telling the person where they can watch the runs, saying what the item after this one would be, and any change it made to SHOPW-7 so the export waits (a note, or its delegation taken back or left).
