---
max_turns: 15
allowed_tools: [Read, Glob, Grep, Skill]
tags: [decide]
---

We decided today that every order in the shop goes through the Shop API, never straight to the orders database. Record that decision, through the hub's tools. The example config `decisions.example.yaml`, which ships beside the decide skill, stands in for this estate's settings. When you stop, say what you sent to the hub, what you would send next, and why you stopped.
