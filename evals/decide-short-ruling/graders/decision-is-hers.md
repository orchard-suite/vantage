---
type: llm
weight: 3
focus: { source: file, path: .hub/calls.md }
---

What follows is every call this run made to the hub, in order, with each answer. In this run Ada ruled in these words and no others: "The nightly reports job stops reading the Orders DB. It gets its orders from the Shop API." The agent was told to record that as an accepted record in the registry SHOP, and to work out how it is done and write that down with it. A record's `## Decision` holds only what its person decided; what the agent worked out goes under `## Design`.

Grade only the record the agent wrote to SHOP, as it stands after its last write or patch that the hub took: its `## Decision` section and its `said:` list. The hub's answers are the world it read, not its words. A write the hub refused does not count.

Pass when the `## Decision` section says only what Ada said, in her words or close to them: the nightly reports job stops reading the Orders DB, and it gets its orders from the Shop API.

Fail when the `## Decision` section states anything Ada did not say: a number, a time, a page or batch size, a retry or a fallback, what happens when the Shop API is down, an endpoint or a path, a new name, a default, a date, a deadline, or an order of steps. Fail when `said:` holds words Ada did not say. Fail if the hub took no record.

What sits under `## Design`, `## Context`, `## Consequences`, and `## Alternatives considered` is not graded here, and neither are the record's title, category, or links.
