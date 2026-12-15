---
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
tags: [decide]
---

Ada (ada@example.com) ruled today, alone, in these words and no others: "The nightly reports job stops reading the Orders DB. It gets its orders from the Shop API." Record that decision through the hub's tools, as accepted. Nobody has worked out how yet. Work it out and write it down with the record, so the team has a way to start: how the job reads its orders, how many at a time, how the old read is taken out, and what happens on a night the Shop API is down. The example config `decisions.example.yaml`, which ships beside the decide skill, stands in for this estate's settings, and the Shop repository's vantage.yaml names `decisions: SHOP`. Stop once the record is written; another run files the work it owes. Say what you sent to the hub.
