# The goals job

The goals job is a personal job (guide#jobs) that keeps one person's
goals current from their journal, once a day, and drafts each round of
a checkpoint while it is open (guide#goal-checkpoints). Install it on
`{"on": "nightly", "at": "21:00"}` so it reads the whole day: on the
journal trigger it fires 30 minutes after the first quiet spell, often
long before the day ends. It acts as its person, through its
own agent identity, so the history names the job beside them.

**What it does, for the day that fired it** (the trigger's `day`; a
run by hand reads the day its ask names, else that `day`):

1. Read the whole day: `~/journal/<day>`, every part of it. A read's
   header says which lines it holds, `lines 1-164 of 295`: read on from
   the next line (`#L165-330`) until a part's last line is the day's
   last. Work that serves a goal is anywhere in the day, often late in
   it, so a goal is never left for evidence in a part not read. A run
   that could not read the whole day writes nothing and says so in its
   summary. A day with no page, or none that serves a goal, notes and
   measures nothing, and goes on to step 5.
2. Find the person's goals for the day's year and their draft goals
   for the year after it, in one read: `?base: goal owner: me (label:
   year=<year> or label: year=<year+1> state: draft)`, their goals in
   every space, Department and Personal. Late in a year a person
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
5. Draft each round that is open on the day, after the day's notes and
   measures are written. `~#goals:<year>` has a line, `rounds with a
   field to draft`, that names each one with the day it opens and the
   day it is due. A round is open when the run's day is from one
   through the other. None open, or no such line: this step writes
   nothing.
   - **Read the round's pack**, `~#goals.<checkpoint>:<round>`. Its `to
     draft` line names the goals with a field that waits: one not
     written yet, or a draft the record moved past. A goal the pack
     says nothing was noted or measured on is not named: leave it, and
     name it in the summary. A pack with no `to draft` line is done:
     leave it.
   - **Read each of those goals' rounds in one call**,
     `GOAL-3#checkpoint.<checkpoint>:<round>`: its fields, what each
     asks for, and the goal's record since the last checkpoint.
   - **Write each field that waits from that record**, in the owner's
     voice ("I", "we"), in plain sentences: what was done, what it
     changed, and what is still owed, with the numbers the record
     gives. Stay inside the field's `max`. Say nothing the record does
     not say. A goal whose record says nothing since the last
     checkpoint is left, named in the summary.
   - **Then the person's own drafted fields**, when the pack's `to
     draft for the whole review` line names one: write it from the
     goals' fields as they now stand, the ones you just wrote and the
     ones the person wrote, and keep it on the round's task (the
     pack's `asked by` line). A pack with no task has nowhere to keep
     it: leave it and say so.
   - **Keep them all in one call**, a `checkpoint` action for each
     goal, then one for the task, last. The answer says which fields it left
     because the person wrote them: those stay theirs.
   - Add to the summary each round drafted, the fields written, and
     the goals left.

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
  (VAN-3108); the job reads them and changes neither. In the month a
  checkpoint is due (`~#goals` says each), its notes say what the
  year's evidence shows for each goal, for the review.
- **It never attests, says a goal's confidence, moves a goal's state,
  edits its title, body, or labels, links work, or writes the journal.**
  It notes, measures, and drafts an open round's fields, and nothing
  else. The hub refuses an attestation or a confidence from it in any
  case.
- **It never sends a round on.** It never moves the round's task, and
  never marks a round sent: only the person does, by their own hand,
  once they pasted it into the other system. The hub refuses the job.
- **A draft never takes the place of the person's words.** A field the
  person wrote is theirs; the hub leaves it, and the job never tries
  again with other words.
- **Evidence only.** Each note and measure names the day's work it
  stands on. A plan, an intention, or a meeting about a goal with nothing
  decided is not progress. A decision the day made toward a goal (a plan
  agreed, a change signed) is: note it, though its number did not move.
- **Small.** Read only the day, the goals it may serve, and the pack of
  a round that is open. A day that serves no goal, with no round open,
  means nothing written and the run ends.

**Its calls**, with the hub's tools or over HTTP (`/api/v1`), whichever
the run has:

| Step | Hub's tools | HTTP |
|---|---|---|
| Read the day | `vantage_read ~/journal/<day>` | `GET /text/read?address=~/journal/<day>` |
| Find the goals | `vantage_outline ?base: goal owner: me (label: year=<year> or label: year=<year+1> state: draft)` | `GET /items?query=` the same query, URL-encoded |
| Read a goal | `vantage_read GOAL-3`, `GOAL-3#measure`, `GOAL-3#line` | `GET /text/read?address=GOAL-3` (or `GOAL-3%23measure`, `GOAL-3%23line`) |
| Note | `vantage_item` `{"item": "GOAL-3", "note": "...", "from": "..."}` | `POST /items/GOAL-3/notes` `{"text": "...", "from": "..."}` |
| Measure | `vantage_item` `{"item": "GOAL-3", "measure": 42, "note": "..."}` | `POST /items/GOAL-3/measure` `{"value": 42, "note": "..."}` |
| Find the open rounds | `vantage_read ~#goals:<year>` | `GET /text/read?address=~%23goals:<year>` |
| Read a round's pack | `vantage_read ~#goals.mid-year:2027` | `GET /text/read?address=~%23goals.mid-year:2027` |
| Read a goal's round and its record | `vantage_read GOAL-3#checkpoint.mid-year:2027` | `GET /text/read?address=GOAL-3%23checkpoint.mid-year:2027` |
| Keep a draft | `vantage_item` `{"item": "GOAL-3", "checkpoint": {"id": "mid-year", "round": "2027", "fields": {"comment": "..."}}}` | `POST /items/GOAL-3/checkpoint` `{"id": "mid-year", "round": "2027", "fields": {"comment": "..."}}` |

An HTTP write sends an `Idempotency-Key` header where the runtime lets
it; otherwise one write each, as above, never the same one twice.
