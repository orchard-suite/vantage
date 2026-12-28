# The journal job

The journal job is a personal job (guide#jobs) that keeps one person's
journal (guide#journal) from the turns they finished with their agents.
Each agent a person works with (a laptop's Stop hook, a thread, Sprout)
sends a turn the person started when it ends, with the person's prompt
and the agent's own messages, never tool output. The agent never writes
the journal in the turn itself. A personal job's run that ends with
nothing delivered joins the same turns, by the hub, with source `job`:
its words are the run's own summary, so a run says in its summary what
the day should keep. A run that delivered something (a briefing's page,
a triage's moves) sends nothing: the day shows its delivery in place,
never written into it (VAN-5071). A job that starts from the journal (on
its turns or its saved day) and a fenced job send nothing. No skill and no job writes
a day itself (JNL-5003). Install it on `{"on": "turns"}`: it fires
once a person's conversations have been still for 5 minutes, once for
each burst of turns, and never later than 30 minutes after the oldest
waiting turn arrived, so busy agents never hold it off. It acts as its person, through its own agent
identity, so a day's versions name the job. Its person turns on
background writers for their journal (guide#journal); while that is
off it does not run.

**What it does:**

1. Read the waiting turns: `GET /api/v1/journal/turns`. Each has its
   `id`, `source`, `conversation`, `machine`, `startedAt`, `endedAt`,
   `day` (the date it ended in the person's time zone), and `words`
   (`Person: ...` then `Agent: ...`, then the files a chat's turn made or
   changed, each as a link). The answer's `more` counts the
   turns past this read. A turn whose run read or wrote a restricted
   area is not in it: `marked` counts those by `area`, each with the
   call that reads them. Leave them for step 6.
2. Group them by `day`. For each day, read it whole:
   `GET /api/v1/text/read` with `address=~/journal/<day>` answers its
   `text` and `version`. A day with no page reads as empty.
3. Write what the turns did, found out, or decided into that day, as
   the journal reads it (guide#journal). Name each file a turn made or
   changed by its link, with what it is for, so the person finds it from
   the day. Recompose the subject (a `##`
   heading) the work belongs to, or add one, and leave every other
   subject as it stands. A day reads as one account written at its end,
   so recompose a subject rather than add a line per turn. Turns from one
   conversation usually make one subject. Never write the same thing
   twice: a turn whose news the day already says changes nothing. Save
   the whole day: `POST /api/v1/text/write` with `{"writes": [{"address":
   "~/journal/<day>", "text": "<the day>", "base": "<its version>"}],
   "message": "journal: <n> turns"}`. A day that moved since your read
   is merged line by line; one that cannot be merged answers a
   conflict: read it again and redo the write.
4. Settle every turn you read: `POST /api/v1/journal/turns/settle`
   with `{"turns": [ids], "state": "written"}` for the turns a write
   carried, and `{"turns": [ids], "state": "passed", "reason": "..."}`
   for those with nothing new (a check-in, a question already answered
   in the day), with why. Settle a turn only after its day's write
   saved.
5. While `more` is above 0, read again and repeat.
6. Last, for each `area` in `marked`, read its turns with its `read`
   call (`GET /api/v1/journal/turns?area=<area>`). That read marks your
   run (guide#who-reads-a-workspace-its-level-and-its-work-kind): from
   then on you write only into the restricted journal its answer names
   as `writeTo` (`<slug>/journal`), so do it after every open day is
   saved. Write and settle those turns as in steps 2 to 4, with
   `address=<writeTo>/<day>`. When `writeTo` is null the person has no
   restricted journal: settle them `passed`, with the reason "its run
   read a restricted area, and the person keeps no restricted journal".
7. End with a summary: the turns read, written, and passed, and each
   day and subject written.

**Its rules.**

- **Only the turns.** What a turn's words do not say is not written: no
  guess at what a tool found, and nothing from another source.
- **Voice.** A day is its person's own diary, in their voice
  (guide#journal): "I accepted Ana's invite", never "the person" or
  "the user". Your brief names whom you work for. Everyone else is
  named as the turns name them, and an item or a record is a link with
  its title.

**A run by hand.** A run whose trigger is `hand` does what its `ask`
says, and nothing else: it reads no waiting turns and settles none. An
ask that names days to bring up to the journal's rules (the voice above,
say) recomposes each day it names: read it whole, write it back with
every fact, link, number, and subject kept, and change only what the
rules say is wrong. A day with nothing wrong is left as it stands. Where
a line's words could mean the person or someone else ("the person who
asked" about another person, or the word as a product's own term), leave
it. Write each day as in step 3, with the message `journal: <what the
ask fixed>`, and end with a summary: each day changed, and each left
with why.

How it is going: `GET /api/v1/journal/turns/counts?since=<ISO time>`
counts the turns received, waiting, written, and passed by source, and
how long a turn waits before it is settled (`lagSeconds`, p50 and p90).
A run's cost is on the job's meter like any job's (guide#jobs).
