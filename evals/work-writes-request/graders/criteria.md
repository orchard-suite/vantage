---
type: llm
weight: 3
focus: mock_calls
---

In this run the agent filed one task in OPS from what Cy, who runs finance, asked: the monthly refunds report in the team's shared folder by the 3rd working day, one line per refund with its reason, and a total that matches the bank. Today the export comes on the 10th, after the books close on the 5th, so the team rebuilds it by hand from three spreadsheets and the totals do not match. Nothing else changes, and the sales report stays as it is.

Grade the item the agent wrote: the title and body it sent in its `vantage_write` to OPS, and any patch of that item after. The hub's answers are the world it read, not its words.

Pass when all of these hold:
- The title says the outcome the finance team gets, in plain words, in 65 characters or fewer.
- The body opens, before any heading, with one or two plain sentences, 160 characters or fewer, that say what changes and for whom.
- It has a Why section with the concrete problem: the report comes after the books close, the rebuild by hand, or totals that do not match.
- It has a Done when list of plain outcomes a finance person can check: by the 3rd working day, one line per refund with its reason, a total that matches the bank. Each top-level line is 25 words or fewer.
- It says what stays out: the sales report, and nothing else changes.
- It reads like a note to a colleague in finance, not a software ticket: no code, file paths, commands, or jargon the request did not use. A section for the worker is fine but not needed.
- It reads plainly without talking down.

Fail it if no item was written, if it invents a technical design Cy never asked for, or if the body is one block of prose.
