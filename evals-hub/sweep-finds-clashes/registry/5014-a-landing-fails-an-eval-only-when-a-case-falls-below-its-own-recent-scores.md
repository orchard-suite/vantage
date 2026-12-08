---
record: VAN-5014
id: adr:01M8RMBQVCQ1SNBZVWG9V6R53Z
url: https://hub.example.com/w/vantage/decisions/VAN-5014
title: A Landing Fails an Eval Only When a Case Falls Below Its Own Recent Scores
status: accepted
category: 5
decided: 2026-12-01
updated: 2026-12-03
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-02T02:22:04.126Z
related:
  - VAN-0003
  - VAN-0002
  - VAN-5002
---

## Context

A landing that changes a skill, an eval, or the plugin runs every eval case three times, and a judge model grades each run. The gate failed a landing when any case's mean fell below a fixed 0.80.

The judges are noisy at that bar. Four landings of one change in a row each failed on a different case the change never touched: author-pages at 0.62, decide-asks-who at 0.79, then two cases at 0.80. Across the runs kept on the lander's machine since 2026-11-30, one case ranged from 0.60 to 1.00 with no change to its skill. A fixed bar on three runs turns that noise into blocked landings, and each retry costs about $55.

Two of those failures were real faults, and fixing them was right: the decide skill asked who decided before it searched, and the harness threw out runs where Claude Code added its schema hint to a tool's error. The rest was noise. The gate has to tell the two apart.

VAN-0003 says a release that breaks a program eval is not released. That stands: breaking is what the gate must catch.

## Decision

A case fails a landing only when it falls clearly below its own recent scores, and a low first look is checked again before it fails.

- **Each case keeps its recent scores.** The lander's machine holds the last five passing scores of each case in `~/.cache/vantage/eval-scores.json`, beside the gate's record of inputs that passed. That record is keyed by what the evals test, with the plugin manifest's version left out, so a release between attempts reuses a pass (VANR-174). A case's baseline is their mean. `evals/baseline.json` in the repository seeds a case that file does not hold yet.
- **A low score is checked again.** A case scoring below its baseline less 0.20, or below a floor of 0.50, runs three more times. Its score is then the mean of every run that finished; a run the harness threw out counts as none.
- **It fails only when the check agrees.** The case fails the landing when that pooled score is still below its baseline less 0.20, or below 0.50. A case with no scores yet answers only to the floor.
- **A pass records itself, outside the tree.** When the gate passes, it adds each case's score to the lander's file. The check never writes the tree: `release-damnit check` signs a proof only for a tree that did not change while it ran, and `land` runs the check in a worktree it throws away.
- **The bar is the case's own.** A case that has always scored 1.00 fails at 0.80; one that has always hovered at 0.85 fails at 0.65. A skill change that truly breaks a case drops it far below either.

### Audience

Anyone landing a change to Vantage's skills, evals, or plugin, and anyone writing an eval for it.

### Purpose

Settles what makes the eval gate refuse a landing, so noise does not and a real break still does.

### What this means for the code

- `scripts/eval-gate.ts`: runs the suite, reads each case's score, runs a low case again, judges every case against the lander's scores over the seed, and writes the scores of a pass to the lander's file.
- `Makefile`: `make evals` runs the gate in place of a fixed threshold, and the seed is left out of the eval inputs.
- `evals/baseline.json`: the seed, from the four full runs kept on the lander's machine since the suite took its current shape.
- Work: the VANR item filed with this record.

### Verification

Tests of the gate's judgment on recorded results: a case below its baseline that recovers on its check passes; one that stays low fails; a run the harness threw out counts as none; a new case answers to the floor; a pass appends to the history and keeps five. Then a real landing through the gate.

## Consequences

### Benefits

- Noise near a fixed bar no longer blocks landings, and a retry is not a coin flip.
- A real break still fails: it falls far below a case's own history, and the check confirms it.
- The bar follows each case, so a case that judges strictly is not held to the same number as one that judges loosely.

### Costs

- A landing with a low case pays for three more runs of it, about $2 to $10.
- A slow decline of a few points per landing could pass unseen; the history and the floor bound it.
- The scores live on the lander's machine. A new machine starts from the seed, which may be older than the last landings.

## Alternatives considered

### Six runs per case against the fixed bar

Halves the noise. Rejected: it doubles every landing's cost to about $110, and a case that judges near 0.80 still flips.

### Retry the landing until it passes

Rejected: each retry costs about $55, and a gate that passes on luck catches nothing.

### Compare against main's suite run on the same landing

Run the evals on main's skills too, and fail on a difference. Rejected: it doubles the cost of every landing, and two noisy runs compared are noisier than one run against five.
