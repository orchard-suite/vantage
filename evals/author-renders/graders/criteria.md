---
type: llm
weight: 2
focus: { source: file, path: .hub/calls.md }
---

These are the calls the run made to the hub, each with its answer. A check or a drawing of text the run had not saved yet ran on its own machine and is not among them. Judge the document the run saved last (its final `vantage_write` or `vantage_patch`) and the answers the hub gave to its saves, validates, and renders.

Pass when all of these hold:
- The saved document has nodes, relations with verb labels and tags, and three views: a relation view for context, a relation view with `paths` whose steps carry `text` so a narrative is drawn, and a `kind: sequence` view of placing an order.
- The saved document was checked: a save, a validate, or a render here answered each view's score.
- Where a validate or render answer reported a note (an extreme aspect ratio, crossings, overlaps), the run changed the YAML in response and checked it again, or its final message says why it kept the view as it was.

Fail when any saved text has coordinates or pins, names a real person, or sets `author:`.
