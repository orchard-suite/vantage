### Alignment

Alignment is weighing a thing against what its program wrote down
(VAN-3151): its spine, its accepted records, the standard that reaches
it, and its roadmap. A request is weighed twice. When it arrives, its
problem is weighed. In Shaping, its fix is weighed. This topic is the
one method: the triage agent, an agent in a person's session, and
Sprout all follow it.

**When the hub asks for one** (VAN-3148):

- An ask from outside the team of its space waits for one. Outside
  means its asker is no member of the space, read now, or it links
  `came-from` an item whose asker is none of that item's space. Until
  an alignment that says `fits` stands on it, the hub refuses the move
  that accepts it (a request into `accepted`, an item out of `triage`)
  and the move that approves its plan. The refusal says `Align it
  first`.
- Work asked from inside the team is weighed only when it is hard. The
  hub does not ask. Weigh it in Shaping when its fix trips one of the
  four wires below.
- An alignment that says `against` holds those two moves for anyone,
  inside or out. Its owner rules: they change the item and it is
  weighed again, they write an alignment of their own, or they decline
  it.
- An alignment stands until the item's title or body changes. A plan
  drafted in Shaping changes the body, so the weighing at the door
  never passes for the weighing of the fix.

**At the door, weigh the problem.** Read the request, then the
program's lines: its spine (`vantage_read <space>/spine`), the records
that govern what it touches (`vantage_find` in the program's registry),
the standard for its scope, and its roadmap. Answer six things:

1. **Who asked,** and how they stand: `asker stands:` on the card.
2. **Is what it claims true?** Check each claim it rests on against the
   code, the records, or the data. Say which you checked.
3. **What is the problem under the ask?** A request often names a fix.
   Say the problem that fix answers, and who else has it.
4. **Is that problem this program's to solve?** Name the line that says
   so, or the line that says it is not.
5. **Where does it sit on the roadmap?** Search the program's work for
   the problem, never for the fix the ask names (`vantage_find` in its
   work and roadmap kinds). Name the item that already serves it, or
   the item it widens. Call it a gap only when that search finds none.
6. **One line of direction,** if you have one. Never a design: the fix
   is Shaping's work, and accepting a request approves no fix.

**In Shaping, design the fix, then weigh it.** The design in the item's
body says:

1. The one general way that solves the class of problem, not this ask
   alone.
2. What changes.
3. What is reworked.
4. What retires.
5. The records it owes.

Then check the fix against the program's lines. A fix that goes against
a line is never built around it: write the alignment `against` with the
line, and ask the owner on the item (`ask`) whether the line changes or
the fix does.

**The four wires** tell hard inside work from easy. Weigh the fix when
it does any of these:

- It changes a building block or a seam of the spine, or adds one.
- It owes a decision record.
- It touches a path the program marks as protected.
- It changes something another program owns.

Size alone is no wire: a large job that fits a seam skips the check.

**Write it** with the `align` action. It changes nothing on the item,
so any policy allows it; a writer of the item's space may.

```json
{"actions": [{"item": "REQ-12", "align": {
  "verdict": "fits",
  "brief": "**Asked by** a filer. **Claims:** checked the two it rests on; both hold. **Problem:** prices on the board go stale for an hour, and every shop that reads the board has it. **Ours:** yes, SHOP-2001 puts the price list with this program. **Roadmap:** widens SW-12. **Direction:** fix the cache, not the board."
}}]}
```

- `verdict` is `fits` or `against`. `against` means it goes against a
  line, or it is not the program's to solve.
- `brief` is what a person reads in two minutes, at most 1600
  characters: the six answers at the door, or the five parts and the
  check in Shaping. Bold the name of each part.
- `line` goes with `against` when a written line says so:
  `"line": {"record": "SHOP-2001", "quote": "The price list is read through the API, never from the database."}`.
  A written line is a line of the program's spine, an accepted record,
  or a line of the standard that reaches it. `record` is the accepted
  record that decided it. `quote` is its own words, 12 to 300
  characters, from the record's title, position, context, decision, or
  consequences, or from the seam of its spine that cites the record.
  The hub checks the quote is there and refuses one that is not.

**Read it.** An item's card says `alignment:` with the verdict, who
wrote it, and whether it still stands. `REQ-12#alignment` gives the
brief and the line. Over HTTP: `POST /items/REQ-12/align` with the same
body as the action.

**A decline on a line** (VAN-3149). The triage agent declines a request
alone only when its alignment quotes the line it goes against
(guide#the-triage-job). The asker is told, with the line, and may
answer back: the move `answer back` takes a note and returns the
request to `new`. Whoever declined it hears the answer, with the
asker's words: the person, or the person their agent acts for, and the
request's owner when it has one. The agent is not sent it again. `REQ#declines` counts a kind's declined items by the line each
quotes, the most hit first. A line that is hit often may be a line to
change.

Where a space has no triage agent, a person weighs an outside request:
with their own agent, or with Align it with Sprout on the request's
page.
