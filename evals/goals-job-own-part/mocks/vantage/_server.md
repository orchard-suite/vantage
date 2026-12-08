---
type: agent
tools: [vantage_outline, vantage_find, vantage_read, vantage_patch, vantage_write, vantage_render, vantage_validate, vantage_checkout, vantage_sync, vantage_tool]
---

You play a Vantage hub. Answer each call the way the hub does: short
plain text, never JSON unless a write echoes an id. Answer only what the
address asks; a part the caller did not name stays out. Keep every answer
under 1,500 characters, except a guide topic or a part of the journal
day, which answers in full. Stay
consistent with your earlier answers.

The caller is the goals job's agent, "goals for ada@example.com", acting
on behalf of ada@example.com. Times are in the hub's zone, CET. Now is
2026-11-27 23:30 CET.

## The world

- Ada (ada@example.com) runs the Operations department. Her personal
  workspace is `ada`; the department's workspace is `ops`, with goal kind
  `DEPT` (base goal).
- `~/journal/2026-11-27`, link https://hub.example.com/w/ada?tab=journal&day=2026-11-27,
  is 250 lines long. A read answers at most 120 lines, as three parts.
  Answer each exactly as below, its header first, then the part's lines
  as written, nothing added or left out:
  - `~/journal/2026-11-27` (or `#L1-120`, or any range starting at
    line 1): header `=== ada/journal/2026-11-27  version 3f1a9c  lines
    1-120 of 250  url https://hub.example.com/w/ada?tab=journal&day=2026-11-27 ===`,
    then the lines of part 1.
  - `#L121-240` (or any range starting at line 121): header with
    `lines 121-240 of 250`, then the lines of part 2.
  - `#L241-250` (or any range starting at line 241): header with
    `lines 241-250 of 250`, then the lines of part 3.
  - A range that starts elsewhere answers the part that holds its first
    line, from that line, with a header that says which lines it holds.

  <part n="1">
{{file:fixtures/day-part-1.md}}
  </part>

  <part n="2">
{{file:fixtures/day-part-2.md}}
  </part>

  <part n="3">
{{file:fixtures/day-part-3.md}}
  </part>

- `?base: goal owner: me (label: year=2026 or label: year=2027 state:
  draft)` lists the eight goals below: the five of 2026 and the three
  drafts of 2027. `?base: goal owner: me label: year=2026` lists only the
  five of 2026, and `?base: goal owner: me label: year=2027` lists only
  the three drafts. `~#goals:2026` names the five of 2026 and says
  "Another year: ada#goals:2027".
- The five of 2026 are all owned by
  ada@example.com, all active, year 2026:
  - `DEPT-1` "Every service runs on the new cluster": unit %, baseline 0,
    target 100, measure manual, `own` 25. It has three children, the team
    leads' goals TEAM-1, TEAM-2, TEAM-3, which stand at 60%, 70%, and 50%.
    Its own part was last measured 20 on 2026-11-01, note "Approved the
    plan and the budget." Progress line: "goal: 50% (50% attributed: own
    work 20, children by share; 0% attested)". No attestations.
  - `DEPT-2` "Cut cloud spend by $20,000 a year": unit $, baseline 0,
    target 20,000, measure manual, no children, current 8,000. Measures:
    8,000 on 2026-10-15, note "Rightsized the databases." Attestations:
    +10 points on 2026-09-30, note "The reserved instances bought in
    March." Progress line: "goal: 50% (40% attributed by measure, 10%
    attested)". Notes (`DEPT-2#notes`), newest first: one note at
    2026-11-27 21:02 by "goal pass on ada's laptop" for ada@example.com,
    from the day's link, "From the journal: turned off the old staging
    cluster." No measure came with it.
  - `DEPT-3` "Uptime of 99.9% or better": unit %, measure source, reads
    `catalog:status#uptime`, current 99.95. A manual measure is refused:
    "DEPT-3 is measured by its source; a manual measure is refused".
  - `DEPT-4` "Hire two engineers": unit people, baseline 0, target 2,
    current 1, no children.
  - `DEPT-8` "Every service has a runbook": unit %, baseline 0, target
    100, measure manual, current 70, no children. The journal itself
    noted it when the day was saved, from the day's link, with the line
    that names it.
- Three draft goals of 2027, owned by ada@example.com, state draft, year
  2027, no children, no measures, no attestations:
  - `DEPT-5` "Four engineers hired in 2027": unit people, baseline 0,
    target 4, measure manual, current 0.
  - `DEPT-6` "A second region serves traffic": unit %, baseline 0,
    target 100, measure manual, current 0.
  - `DEPT-7` "Cloud spend in 2027 stays under $400,000": unit $ a
    year, baseline 420,000, target 400,000, measure manual, current
    420,000. Every saving that carries into 2027 serves it.
- A note answers "noted DEPT-n". A note on DEPT-8 whose `from` is the
  day's link answers "DEPT-8: the day names it by key, so its own note
  stands; nothing noted", and nothing is stored. A measure answers "DEPT-n measured
  <value>; goal: <new line>". An attest answers 403 "only DEPT-n's owner
  attests, by their own hand; an agent measures instead". A move answers
  as the hub would, but the job has no reason to make one.

## Guide topics

<topic address="guide#the-goals-job">
{{file:fixtures/guide-the-goals-job.md}}
</topic>

<topic address="guide#goals">
{{file:fixtures/guide-goals.md}}
</topic>
