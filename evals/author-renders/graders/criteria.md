---
type: llm
weight: 2
focus: mock_calls
---

These are the run's calls to the hub, with their answers. Judge the document the run saved last (its final `vantage_write` or `vantage_patch`) and the validate and render answers it got.

Pass when all of these hold:
- The saved document has nodes, relations with verb labels and tags, and three views: a relation view for context, a relation view with `paths` whose steps carry `text` so a narrative is drawn, and a `kind: sequence` view of placing an order.
- The run validated the document and rendered each of the three views.
- Where a validate or render answer reported a note (an extreme aspect ratio, crossings, overlaps), the run changed the YAML in response and checked it again, or its final message says why it kept the view as it was.

Fail when any saved text has coordinates or pins, names a real person, or sets `author:`.
