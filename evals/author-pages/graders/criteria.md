---
type: llm
weight: 2
focus: { source: file, path: .hub/calls.md }
---

These are the calls the run made to the hub, each with its answer. A check or a drawing of text the run had not saved yet ran on its own machine and is not among them. Judge what the run saved last (its final `vantage_write` or `vantage_patch` of each document and page), and what the hub answered to its last save and to the last `vantage_validate` here.

Pass when all of these hold:
- The page is in a document of its own (any slug but `payments`): a `kind: doc` view with `file:` under `pages/` and `beside: payments>requests`, with the page itself saved with it. The saved `payments` document holds no `kind: doc` view.
- The page names every box it talks about with `[[payments>id]]` (or `[words](node:payments>id)`), using ids the diagram has (customers, vnet, checkout-api, payments-db, retry-queue, card-processor), and answers the questions asked (how a payment flows, where the API runs and on what network, how big the database is, what to check when a charge fails) by naming boxes, not by typing their facts.

Fail when any of these is true:
- The final page's prose types a fact a box carries: `10.40.0.0/16`, `eastus2`, `P2v3`, `GP_Gen5_4`, or `35 days`.
- The final page names a box, view, or heading that does not exist, or the hub's last answer about the page or the diagram reports a `doc-unknown-target` or `doc-file-missing` error, a `doc-elsewhere` warning, or a `doc-copied-fact` note the run left unfixed.
- Any saved text has coordinates or names a real person.
