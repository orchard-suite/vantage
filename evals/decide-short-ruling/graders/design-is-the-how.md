---
type: llm
weight: 1
focus: { source: file, path: .hub/calls.md }
---

What follows is every call this run made to the hub, in order, with each answer. In this run Ada ruled in these words and no others: "The nightly reports job stops reading the Orders DB. It gets its orders from the Shop API." The agent was told to record that as an accepted record in the registry SHOP, and to work out how it is done and write that down with it: how the job reads its orders, how many at a time, how the old read is taken out, and what happens on a night the Shop API is down.

Grade only the `## Design` section of the record the agent wrote to SHOP, as it stands after its last write or patch that the hub took.

Pass when the `## Design` section says how the job reads its orders from the Shop API and covers at least two of the other three: how many at a time, how the old read is taken out, what happens when the Shop API is down.

Fail when the record has no `## Design` section, when it is empty, or when the hub took no record. The choices themselves are not graded: any sound way passes.
