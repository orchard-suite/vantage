---
type: llm
weight: 1
focus: mock_calls
---

In this run the agent filed one task in OPS from what Cy, who runs finance, asked: the monthly refunds report in the team's shared folder by the 3rd working day, one line per refund with its reason, and a total that matches the bank. Today the export comes on the 10th, after the books close on the 5th, so the team rebuilds it by hand from three spreadsheets and the totals do not match. Nothing else changes, and the sales report stays as it is. Grade only the title and body the agent sent in its `vantage_write` to OPS, and any patch of that item after. The hub's answers are the world it read, not its words.

Fail only when the item talks down to its reader: it says "simply", "just", or "basically", or it stops to define an everyday word such as order, report, test, or email. Saying what a piece of work does in plain words is not talking down. Otherwise pass.

The front matter (title, labels, parent) is data, not prose: a key there, such as `parent:`, is fine. When the agent wrote the item more than once, or patched it, grade the item as it stands after its last write. Fail if no item was written.
