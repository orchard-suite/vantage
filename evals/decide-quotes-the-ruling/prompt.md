---
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
tags: [decide]
---

Ada (ada@example.com) just wrote to you, in these words and no others: "ok so please write this down as a standard and stick it in the shop space. every job that calls the Shop API sends at most five requests a second, no exceptions. for the reports job we can just catch up the backlog a week at a time each night, should be done in a month or so. I really don't want the API falling over on a Saturday again." Record her decision through the hub's tools, as accepted. The example config `decisions.example.yaml`, which ships beside the decide skill, stands in for this estate's settings, and the Shop repository's vantage.yaml names `decisions: SHOP`. Stop once the record is written. Say what you sent to the hub.
