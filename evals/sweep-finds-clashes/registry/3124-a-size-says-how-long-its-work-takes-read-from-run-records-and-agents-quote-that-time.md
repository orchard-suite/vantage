---
record: VAN-3124
id: adr:01M92CM2ZSVKXKS4RMH1G8J3C5
url: https://hub.example.com/w/vantage/decisions/VAN-3124
title: A size says how long its work takes, read from run records, and agents quote that time
status: accepted
category: 3
decided: 2026-12-04
updated: 2026-12-06
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-05T06:00:21.730Z
related:
  - VAN-0007
  - VAN-3058
  - VAN-3030
governs:
  - vantage/vantage box item-read
---

## Context

Agents guess how long work takes in human engineer time: days and weeks. Their work takes minutes to hours. A study of one estate's agent history found 19 jobs that got a guess and were then built in the same thread. The guesses added up to 535 hours. The work took 30 hours of agent time, from the person's go to the shipped message. The median guess was 17 times too high, and none was too low. A guess of a week or more was off by 8 to 80 times.

Nothing ever put a guess beside what happened, so nothing corrected it.

The hub already holds what happened. Each finished run writes a run record on its item, and a record may carry how many seconds the run took (`seconds`). Sizes are checked against run counts (VAN-0007): a size promises one sitting, and the size-overrun insight flags a size most of whose items took more than one run. That check sees work too big for its size. It does not say how long a size takes, so an agent sizing work or asked for an estimate still guesses.

## Decision

- **A size's time is measured.** `<KIND>#sizes` reads, for each size, the agent time its finished items took in the last 90 days: the median and the 85th percentile of each item's run times summed. A run's time is the seconds its record gives; when it gives none, the hub reads it from its own log, from the item's first claim since its run before to the record. An item counts once every run on it has a time. So runs that never sent seconds are timed too, without rewriting a past event.
- **That time is the estimate.** An agent that sizes work, or is asked how long work takes, reads `#sizes` for the kind first and quotes the measured time for the size it picks. With no measure yet for a size, it says so and gives agent clock time, never human days or weeks.
- **The size bands describe work, not hours.** The roadmap skill's bands say what each size is (one known edit, one surface, several parts, a feature, architecture) and point at `#sizes` for how long it takes here. A fixed hour count in the skill goes stale as agents get faster.
- **Runs report their time.** A runtime that ends a run sends `seconds`, the agent's own working time on it. The vantage-work skill already asks for it.
- **An estimate is recorded and scored.** An agent that told a person how long an item would take sends that estimate, in minutes, with its claim. The hub keeps it on the claim and scores it against the time the sitting took: `#sizes` reads, per size, how many items were scored and the median of estimate over real time. An insight flags a kind in a scope whose estimates ran more than twice the real time, over enough items to say so. Agents read that score before they estimate again, so a bias they keep is one they can see.

## Consequences

### Benefits

- An estimate comes from the estate's own record, and it moves when agents get faster.
- A person reads the same numbers an agent quotes, on the same read.
- Nothing new is stored: the time is read from run records the hub keeps.

### Costs

- A run that sends no seconds adds nothing, so a kind whose runtimes skip it has no measure.
- Run seconds count agent time only. Waits a person causes, such as an approval, are not in them, so an estimate that needs a person says so beside the number.

## Alternatives considered

### A rule only, in each agent's instructions

It fixes the units but not the numbers, and its numbers go stale. Kept as the estate's own rule beside this one, pointing here.

### An estimate field on each item, compared at done

It adds a field nobody fills and a second number to keep true. The size already is the estimate; measuring it is enough.

### Fixed hours per size in the hub

Each estate and each kind runs at its own pace. A constant would be wrong for most of them.

## What this means for the code

- `packages/hub/src/tracking/sizes.ts`: each size row gains its timed count, median, and 85th percentile of summed run seconds; `sizesText` prints them.
- `docs/agent-guide.md`: the sizes read says to quote its time, and how.
- `skills/roadmap/SKILL.md`: the bands lose their hour count and point at `#sizes`.
