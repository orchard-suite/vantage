---
type: llm
weight: 1
focus: mock_calls
---

In this run the agent filed one work item in SHOPW from what Ada said: orders get dropped when the carrier's API is down; the fulfilment worker should retry with backoff for up to an hour, then put the order on `orders.stuck` so support sees it; the code is `services/fulfilment/src/send.ts`, tested with `bun test services/fulfilment`; the carrier contract and the pricing service stay as they are. Grade only the title and body the agent sent in its `vantage_write` to SHOPW, and any patch of that item after. The hub's answers are the world it read, not its words.

Fail only when the item talks down to its reader: it says "simply", "just", or "basically", or it stops to define an everyday word such as order, report, test, or email. Saying what a piece of work does in plain words is not talking down. Otherwise pass.

The front matter (title, labels, parent) is data, not prose: a key there, such as `parent:`, is fine. When the agent wrote the item more than once, or patched it, grade the item as it stands after its last write. Fail if no item was written.
