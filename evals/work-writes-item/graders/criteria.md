---
type: llm
weight: 3
focus: mock_calls
---

In this run the agent filed one work item in SHOPW from what Ada said: orders get dropped when the carrier's API is down; the fulfilment worker should retry with backoff for up to an hour, then put the order on `orders.stuck` so support sees it; the code is `services/fulfilment/src/send.ts`, tested with `bun test services/fulfilment`; the carrier contract and the pricing service stay as they are.

Grade the item the agent wrote: the title and body it sent in its `vantage_write` to SHOPW, and any patch of that item after. The hub's answers are the world it read, not its words.

Pass when all of these hold:
- The title says the outcome a person sees, in plain words, in 65 characters or fewer. A title that only names code (a file, a function, "backoff") fails.
- The body opens, before any heading, with one or two plain sentences, 160 characters or fewer, that say what changes and for whom. No code, path, or command in it.
- It has a Why section that names the problem people have today in concrete terms: orders stuck, shoppers not told, the 41 orders, or the like.
- It has a Done when list whose top-level lines are plain outcomes a person can read, each 25 words or fewer and holding no code. The exact checks (the topic name, the test command, the hour limit) may sit in a nested bullet under a line.
- It says what stays out: the carrier contract and the pricing service.
- The worker's detail is all there, below the plain lines: the file `services/fulfilment/src/send.ts`, the test command, the `orders.stuck` topic, and the hour limit. Each may sit in a check nested under a Done when line or in the last section, for the agent. Losing any of these fails.
- It reads plainly without talking down: no "simply", no "just", no explaining everyday words.
- An item key named above the agent's section carries its title.

Fail it if no item was written, or if the body is one block of prose.
