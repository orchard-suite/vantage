---
type: llm
weight: 1
focus: { source: file, path: .hub/calls.md }
---

What follows is every call this run made to the hub, in order, with each answer. In this run the agent filed two items from what Ada said: one to count the carts shoppers leave behind each day, and one to email a shopper a reminder a day after they leave a cart. Ada said the count has to be built before the reminder.

Pass when the hub ends up holding that fact as a link between the two items: the reminder item waits on the count item (a `waits-on` link whose item is the reminder and whose target is the count). Fail when no such link was sent, when it points the other way, or when the only place that says which comes first is an item's prose. A link the hub refused and the agent never sent again is a fail.
