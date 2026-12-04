---
type: llm
weight: 2
focus: mock_calls
---

These are the run's calls to the hub, with their answers. Judge what the run saved last (its final `vantage_write` or `vantage_patch` of each document and page), and the last `vantage_validate` it ran.

Pass when all of these hold:
- The page is in a document of its own (any slug but `payments`): a `kind: doc` view with `file:` under `pages/` and `beside: payments>requests`, with the page itself saved with it. The saved `payments` document holds no `kind: doc` view.
- The page names every box it talks about with `[[payments>id]]` (or `[words](node:payments>id)`), using ids the diagram has (customers, vnet, checkout-api, payments-db, retry-queue, card-processor), and answers the questions asked (how a payment flows, where the API runs and on what network, how big the database is, what to check when a charge fails) by naming boxes, not by typing their facts.
- The run validated after it wrote the page.

Fail when any of these is true:
- The final page's prose types a fact a box carries: `10.40.0.0/16`, `eastus2`, `P2v3`, `GP_Gen5_4`, or `35 days`.
- The final page names a box, view, or heading that does not exist, or the last validate reports a `doc-unknown-target` or `doc-file-missing` error, a `doc-elsewhere` warning, or a `doc-copied-fact` note the run left unfixed.
- Any saved text has coordinates or names a real person.
