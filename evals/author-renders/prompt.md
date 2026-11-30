---
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill]
tags: [author]
---

Write a Vantage diagram for this system and save it in your own workspace in the hub: shoppers use a web portal; the portal calls an orders API; the API reads and writes a Postgres database and publishes order events to a queue; a worker consumes the queue and emails receipts through an external email service. Make two relation views (context, then requests with a numbered path and narrative) and one sequence view of placing an order. Validate it and render each view with the Vantage tools, look at the result, and fix anything the notes report before you finish.
