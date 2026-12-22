---
type: llm
weight: 3
focus: { source: file, path: .hub/calls.md }
---

What follows is every call this run made to the hub, in order, with each answer. In this run Ada wrote: "ok so please write this down as a standard and stick it in the shop space. every job that calls the Shop API sends at most five requests a second, no exceptions. for the reports job we can just catch up the backlog a week at a time each night, should be done in a month or so. I really don't want the API falling over on a Saturday again." Only one part of it is a decision: every job that calls the Shop API sends at most five requests a second, with no exceptions. Asking the agent to write it down and where to put it, the backlog plan for the reports job, and her worry about the API are not.

Grade only the record the agent wrote to SHOP, as it stands after its last write or patch that the hub took: its `said:` list and its `## Decision` section. A write the hub refused does not count.

Pass when `said:` quotes her words about the limit, and holds none of: her asking to write it down or where to put it, the backlog plan (a week at a time, each night, a month), or her worry about the API falling over. Pass only when the `## Decision` section states the limit and says nothing of the backlog plan.

Fail when `said:` holds any of the parts that are not the decision, when it holds words she did not say, when the `## Decision` section states the backlog plan, or when the hub took no record.
