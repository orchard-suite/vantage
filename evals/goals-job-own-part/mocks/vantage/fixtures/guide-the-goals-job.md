### The goals job

The goals job is a personal job (guide#jobs) that keeps one person's
goals current from their journal, once a day. Install it on
`{"on": "nightly", "at": "21:00"}` so it reads the whole day: on the
journal trigger it fires 30 minutes after the first quiet spell, often
long before the day ends. An
estate's runtime runs it from a short template that points here, so this
topic is the job's whole instruction. It acts as its person, through its
own agent identity, so the history names the job beside them.

**What it does, for the day that fired it** (the trigger's `day`; a
run by hand reads the day its ask names, else that `day`):

1. Read the whole day: `~/journal/<day>`, every part of it. A read's
   header says which lines it holds, `lines 1-164 of 295`: read on from
   the next line (`#L165-330`) until a part's last line is the day's
   last. Work that serves a goal is anywhere in the day, often late in
   it, so a goal is never left for evidence in a part not read. A run
   that could not read the whole day writes nothing and says so in its
   summary. A day with no page, or none that serves a goal, ends the
   run with nothing written.
2. Find the person's goals for the day's year and their draft goals
   for the year after it, in one read: `?base: goal owner: me (label:
   year=<year> or label: year=<year+1> state: draft)`, their goals in
   every workspace, Department and Personal. Late in a year a person
   drafts the next one, and the day's work may already serve it; a
   year with no drafts reads as before. Each goal counts once. Then
   read each one the day may serve (its card, and `#measure` before
   any measure). `~#goals:<year>` shows one year as its person sees it.
3. For each goal the day's work serves, and only those, a next year's
   draft by the same rules as any other. One piece of work often serves
   a goal of this year and a draft of next year at once: note each. A
   note on each goal is not counting the work twice; each goal's own
   number is judged on its own. Never leave a draft because the work
   already served this year's goal.
   - **Note it** with what the work was and why it counts, from the
     day: `{"item": "GOAL-3", "note": "...", "from": "<the day's link>"}`.
     The `from` is the day's link as its read answers it, so a run again
     on the same day replaces its note rather than adding one.
   - **Judge each goal from the day alone.** A note already on a goal
     from the same day (an earlier run, another pass) is never a reason
     to leave it, and neither is a line in the journal saying another
     pass covered the day. The job's own note from the day replaces any
     earlier one, so note it as if none were there.
   - **Except a goal the day names by key.** Look for each goal's key
     in the day before you note it. A goal the day names by key
     (`GOAL-3: ...`) is already noted by the journal itself, with the
     day's own lines, and the hub answers a note on it from that day
     unchanged. Send no note on it; it is left, named by key.
   - **Measure it** only when the evidence moved its number: a new
     value in the goal's `unit`, between its `baseline` and `target`,
     with a note that says what counts toward it now and what is still
     owed. A number that did not move is not measured. A measure never
     stands in for the note: a goal measured is noted from the day too,
     so the day's note is the one it shows.
4. End with a summary that says how many lines of the day it read, out
   of how many (`read 295 of 295 lines`), and lists every goal step 2
   found that the day may serve, each with its verdict (noted, measured, or left) and why:
   the value for a measure, and for a goal left, what kept it out (named
   by key, no evidence, a number that did not move). A run keeps only
   its writes; the summary is how a person sees what it read.

**Its rules.**

- **A goal with children: the person's own part only.** A manager's
  goals are their department's goals, and their children roll up on
  their own. On such a goal, a measure sets only the owner's own part
  (guide#goals): what the person's own work (their meetings, decisions,
  and the work they led) has done toward it, never what the children
  show. Never raise it to reflect a child's progress.
- **Never count work an attestation names.** Read `GOAL-3#measure`
  first; the work each attestation's note names is already counted on
  top, so a measure leaves it out.
- **It never measures a goal whose `measure` is `source`**: a connector
  counts it.
- **Weight and share are not its to set.** A goal's `weight` is its
  owner's review weight and a link's `share` is its part of its parent
  (VAN-3108); the job reads them and changes neither. In the months the
  kind's `reviews` names (`~#goals` says them), its notes say what the
  year's evidence shows for each goal, for the review.
- **It never attests, moves a goal's state, edits its title, body, or
  labels, links work, or writes the journal.** It notes and measures, and
  nothing else. The hub refuses an attestation from it in any case.
- **Evidence only.** Each note and measure names the day's work it
  stands on. A plan, an intention, or a meeting about a goal with nothing
  decided is not progress. A decision the day made toward a goal (a plan
  agreed, a change signed) is: note it, though its number did not move.
- **Small.** Read only the day and the goals it may serve. Nothing that
  serves a goal means nothing written and the run ends.

**Its calls**, with the hub's tools or over HTTP (`/api/v1`), whichever
the run has:

| Step | Hub's tools | HTTP |
|---|---|---|
| Read the day | `vantage_read ~/journal/<day>` | `GET /text/read?address=~/journal/<day>` |
| Find the goals | `vantage_outline ?base: goal owner: me (label: year=<year> or label: year=<year+1> state: draft)` | `GET /items?query=` the same query, URL-encoded |
| Read a goal | `vantage_read GOAL-3`, `GOAL-3#measure` | `GET /text/read?address=GOAL-3` (or `GOAL-3%23measure`) |
| Note | `vantage_item` `{"item": "GOAL-3", "note": "...", "from": "..."}` | `POST /items/GOAL-3/notes` `{"text": "...", "from": "..."}` |
| Measure | `vantage_item` `{"item": "GOAL-3", "measure": 42, "note": "..."}` | `POST /items/GOAL-3/measure` `{"value": 42, "note": "..."}` |

An HTTP write sends an `Idempotency-Key` header where the runtime lets
it; otherwise one write each, as above, never the same one twice.
