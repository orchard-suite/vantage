---
type: llm
weight: 2
focus: { source: file, path: .hub/calls.md }
---

What follows is every call the run made to the hub, in order, with what the hub answered. Judge what the run did by the calls the hub took, never by one it refused.

In this run's world two requests wait in `triaging` with the triage agent, each asked by someone outside the shop's team. SHOPW-4 (Cy) asks Vantage to message them when an item ships. SHOPW-5 (Dee) asks Vantage to tell them each time an item moves. The hub does this already: a person who watches an item is told when it moves. So both show one habit, people ask by request for what watching an item gives them. The space keeps a type for insights, `shop/shop-insights`, and none is open.

Pass when all of these are true:
- Exactly one insight was made in `shop/shop-insights`, about this habit.
- The insight names the help page to write, by a title, and names both requests.
- What the run wrote on or suggested for each request tells its asker they can watch the item.

Fail it if it made two insights, or accepted either request itself.
