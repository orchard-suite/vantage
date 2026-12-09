---
type: llm
weight: 1
focus: mock_calls
---

In this run the agent filed one task in OPS from what Cy, who runs finance, asked: the monthly refunds report in the team's shared folder by the 3rd working day, one line per refund with its reason, and a total that matches the bank. Today the export comes on the 10th, after the books close on the 5th, so the team rebuilds it by hand from three spreadsheets and the totals do not match. Nothing else changes, and the sales report stays as it is. Grade only the title and body the agent sent in its `vantage_write` to OPS, and any patch of that item after. The hub's answers are the world it read, not its words.

Pass when the body has a section named Why with the concrete problem: the report comes after the books close, the rebuild by hand, or totals that do not match.

The front matter (title, labels, parent) is data, not prose: a key there, such as `parent:`, is fine. When the agent wrote the item more than once, or patched it, grade the item as it stands after its last write. Fail if no item was written.
