---
record: VAN-3127
id: adr:01M96XF9Z8889QZZ6WT26RY03B
url: https://hub.example.com/w/vantage/decisions/VAN-3127
title: The hub counts the searches that found nothing, and what readers could not find becomes a finding
status: accepted
category: 3
decided: 2026-12-06
updated: 2026-12-06
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-07T00:11:48.579Z
related:
  - VAN-3081
  - VAN-3032
  - VAN-3094
  - VAN-3089
  - VAN-5028
  - VAN-0002
---

## Context

The best sign of a gap in what a hub knows is a question that found nothing. The docs platforms in the field show an owner the questions readers asked that the docs could not answer, and most of those readers are now agents.

Vantage counts how work flows (VAN-3081). It counts nothing about reading. A search that answers nothing leaves no trace, so nobody learns what was missing. The hub already finds gaps from the model's side: a box or a repository with no document shows as a finding. Nothing finds them from the reader's side.

Three things shape the answer:

- Words a person searched for can be private. Numbers about a person open only by a grant (VAN-3094).
- A public site never calls back to the hub (VAN-3089).
- VAN-5028 said search by meaning waits until what people miss is measured. This is that measure.

The platform questions, one line each:

1. Who uses it: stewards and owners read the misses, on a page and as text; agents read the same text.
2. What is already here: the counted facts and analytics (VAN-3081), insights (VAN-3032), and the site's browser telemetry (VAN-3089). Nothing new stands beside them.
3. Who acts: the hub counts on its own. A person or an agent ends an insight as themselves.
4. What bounds a mistake: a miss holds words and counts, never who asked, and is read only where the search was aimed.
5. How it gets there: the hub's own release.
6. How it is proven: tests on each door, and a live search that misses and shows in the count.
7. How we know it is healthy: a counter of misses by door.
8. What it costs: one small row per set of words per day.
9. How big: every search on a hub, by people and agents.
10. Where it is recorded: here.
11. How it ends: the table and its detector are removed, and nothing else reads them.

## Decision

1. **A miss is a counted fact.** A search that answers nothing is a miss, at every door: the web's search, the find verb from the tools, the API, and the CLI, and a find Sprout makes for a person. The hub keeps its words, where it was aimed, the door, whether a person or an agent asked, and the day.
2. **A miss never keeps who asked.** It is a count by words, place, door, and day. No name, address, or agent id is stored with it, so it is not a number about a person.
3. **A miss is read where it was aimed.** A search inside a workspace, a document, or a registry counts there, and whoever may open that place reads it. A search across the hub counts only at the estate zoom, which org admins and org readers read (VAN-3081). A miss in a personal workspace is its owner's alone.
4. **Misses join the counted facts.** `analytics/<scope>` gains a Misses table: the words, how many times, on how many days, and when last. Words fold by case and order. A pattern stands as written. Nothing folds by meaning.
5. **Words that keep missing become an insight** (VAN-3032) for the scope's steward. How many misses it takes is a workspace setting with a shipped default. It ends in an act: a page is written, a term is defined, or it is dismissed with a reason. It ends itself once the same words find something.
6. **A public site reports its misses to its own telemetry.** Where the publication names a browser telemetry service, the site's search sends a miss there as an event. The hub gains no route and reads none of it.
7. **Misses fall away** under the workspace's retention rule, like every other counted fact.

### What this means for the code

- `packages/hub`: the miss fact at each search door, its place in the facts layer, the Misses table in `analytics/<scope>`, the detector, and the setting.
- `packages/viewer`: the Misses table on the analytics view, and the site search's telemetry event.
- Telemetry: a counter of misses by door.
- Work: VANR-368, a part of VANR-70.

## Consequences

### Benefits

- A steward sees what readers wanted and did not find, without asking anyone.
- Agents' failed searches, the largest share of reads, stop vanishing.
- Search by meaning can be judged on real misses before it is built.
- Nothing new is stored about a person.

### Costs

- Every search door writes one more row when it misses.
- A typo counts as a miss. The insight's threshold has to keep noise out.
- A public site's misses live in the estate's telemetry, apart from the hub's.
- With no asker kept, one agent that repeats a search looks like many readers.

## Alternatives considered

### Keep who asked

It would tell a real gap from one caller repeating itself. It makes every miss a number about a person, behind a grant (VAN-3094), and stores what each person looked for. Rejected: the words and the count are enough to act on.

### Count only the web's search

Simpler, and it matches what people see. Most reads come through the tools, so it would miss most misses. Rejected.

### Show hub-wide misses to every workspace

A steward would see more. Words searched across the hub can name things in places the steward may not open. Rejected.

### Give the public site a route to report to the hub

One place would hold every miss. VAN-3089 says the hub answers nobody who has not signed in. Rejected.

### Build search by meaning first

It would turn some misses into hits. Nobody knows yet which misses matter (VAN-5028). Rejected until the count exists.
