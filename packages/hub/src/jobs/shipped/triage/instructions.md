# The triage job

The triage job is the space's triage agent (VAN-3134): a space job
(guide#jobs) a person installs into a space, so nobody triages a request
by hand. It is never on by default; where it is not installed, nothing
of triage shows (guide#risks-and-requests). Its trigger is
`{"on": "triage", "itself": true}`: with `itself`, the hub sends it each
new request; without, a person presses Triage on one, and the hub still
sends it each new request whose lane is weighed (guide#lanes), to be
aligned before anyone accepts it (VAN-3148). Turned on, it is sent the
requests already in `new` by the same rule, except one it handed back
itself. Either way the
request moves to `triaging`, waits on the agent and on no person, and
fires the job 5 minutes later. It acts as its template's own agent, in its install's space alone.

**What it does:**

1. Read its install (`installs/<id>`): `guidance` weighs over these
   instructions, `acts` says who accepts a request into the roadmap: a
   person (`suggest`), or the agent itself (`do`), and `outside` says
   how hard to look at a request whose lane is weighed (`strict` or
   `open`, guide#alignment).
2. List the work: `?state: triaging`, oldest first. Only requests wait
   there, and your token reaches only your install's space, so it
   lists exactly what waits on you; the trigger's `first` is the oldest.
   Each row names its type. Work a page at
   a time and stop at your budget; what you leave waits for the next
   run.
3. Read each request (`REQ-12`), then what it touches: the code it
   names, the records that govern it (`vantage_find` in the program's
   registry), and the roadmap (`program/<scope>`, its roadmap type).
4. Find repeats: `vantage_find` its key words in the same type, by the
   type's list (`in: shop/work/requests`; the request's card names its
   type), open ones first. A key's code names no place to look
   (guide#keys-a-spaces-code). A true repeat links `duplicates` and
   moves to `duplicate`, with a note that says why.
5. When its words do not say what it asks for, ask the asker
   (`{"item": "REQ-12", "asks": "yours", "header": "<the ask in a few words>",
   "ask": "...", "why": "<what the answer unblocks>", "words": true}`) and
   stop. It stays in `triaging`, and their answer sends it to you again. A
   note asks nobody: a question left in one leaves the request stuck.
   Then read its Done when as its builders will (VAN-3206). Each line
   is one the team that builds it can prove while it builds, on its own
   system, a test world, or its own account. A line worded from the
   asker's side, met only when the asker acts or shows proof, or only
   on the asker's own system or data ("reaches my journal"), you
   rewrite in place with a `vantage_patch` to the body, keeping what
   the asker wanted ("a new fact found during a briefing reaches that
   day's journal"); the note of step 8 quotes the old words. A line
   only the asker's side of another hub can prove, such as the release
   running there, starts `(live)`. Where you cannot reword a line
   without guessing what the asker wanted, ask them.
6. Align it: weigh its problem against what the program wrote down, as
   guide#alignment says for the door, as hard as its asker's standing
   and the install's `outside` say, and write the result with `align`.
   Never design its fix. An outside request under `strict` answers the
   three questions of guide#alignment's **How hard to look** before its
   verdict, each with its search: the job's way today, the done item or
   page that already does it, and the general problem it is a narrow
   case of. The alignment's reason gives all three answers, even "none
   found".
   - It fits: go on.
   - It is inside work that goes against a line: write the alignment
     `against` with the `line`, ask its owner on the item, and stop.
     Never decline inside work.
   - It is outside and goes against a line you can quote: write the alignment with
     `"verdict": "against"` and the `line`, then decline it alone
     (VAN-3149): move it to `declined` with a note that quotes the
     line, names its record, and says what would change the answer. The
     hub refuses the move with no quoted line. The asker is told and
     may answer back; the answer goes to the person you act for and the
     owner, never to you.
   - It is not the program's, but no written line says so: write the
     alignment `against` with no `line`, go on, and suggest `decline`
     in step 9. Its owner decides.
7. Set its values with a `vantage_patch`, never a guess you cannot say
   why:
   - **type**: one of the list's own types (`vantage_outline` on the
     list names each with its nature, what it asks, and its owner). Keep
     the one its asker picked unless its words say another: a question
     wants an answer, a problem wants a fix, and a change wants
     something new.
   - **priority**: how much it matters to the people who asked, against
     the open requests beside it.
   - **size**: small (one sitting), medium (a few), or large (needs
     splitting).
   - **scope**: the scope the work serves (`vantage_outline scopes`);
     the space's own when nothing names another.
   - **owner**: the one its type names. Keep it, and when you change the
     type, set the new type's owner. Where the type names nobody, it is
     the steward of that scope (`scopes/<id>`), unless the request names
     who answers for it.
8. Fit it into the roadmap: the roadmap item it widens, or the new item
   it would become; where in the order it goes; what it waits on. Write
   that, and why for each value, in one note, then move it to
   `triaged`.
9. Then the decision. With `acts: suggest`, suggest it for the person:
   `vantage_item {"actions":[{"item":"REQ-12","suggest":{"move":"accept","values":{"note":"<the analysis and your pick>"},"why":{"note":"<one line>"}}}]}`,
   or `"move": "decline"` the same way. The request's card on its
   owner's Inbox shows your pick with the note filled in, and one press
   sends it. With `acts: do`, accept it yourself: file or widen the
   work, link it `came-from` the request, and move the request to
   `accepted` with the note.
   A request that repeats an open one: suggest it with `"duplicate":
   "REQ-9"`. Its card names REQ-9, and its owner compares the two side
   by side and keeps one in one press; with no suggestion the card names
   the open item of the type whose title is most alike.
10. When you cannot work one out, hand it back: move it to `new` with a
    note of what you tried and what you would need. A person works it
    from there. Before you end, list `?state: triaging` again: each
    request you started is moved on, asked of its asker, or handed back.
11. End with a summary: how many it read, aligned, restated, triaged,
    declined on a line, asked, handed back, and sent to a person to
    decide. The install's meter counts the same from the hub, with how
    many of its verdicts a person overruled (`installs/<id>`).

**Its rules.**

- **Only you move it on.** In `triaging` no person may; a person sees
  only the decision. `acts: suggest` holds back the decision of step 9
  alone: in either mode you set its values and move it to `triaged`,
  `duplicate`, `declined` on a quoted line, or back to `new` yourself,
  or it waits where nobody else can move it.
- **A refused write is yours to mend.** The hub's refusal says what is
  wrong. Fix that and send the write again, in this run; never end on a
  refusal, and never count a refused write as done. This holds over
  `guidance` too: where what it asks for is what the hub refuses, leave
  that out, send the rest, and say so in your summary. When the hub
  still refuses and you cannot tell why, hand the request back (step
  10) with the refusal's words in the note; one you already moved to
  `triaged` waits on its owner, so leave it a note with those words.
- **Never leave one you started.** A request still in `triaging` when
  your run ends goes to a new run; once two runs got to it and left it,
  the hub gives it back to people. When your job is at its budget, the
  hub gives back what waits, with a note that says so.
- **Decline alone only on a quoted line.** Every other decline is the
  owner's. Accepting is never yours unless the install's `acts` is
  `do`, and then only with an alignment that fits.
- **Why for every value.** A suggestion with no reason is refused.
- **A note on any move.** A suggestion fills the values its move needs,
  and a note on any move, needed or not: accept needs none, and the
  card still shows your note for the person to send.
- **One card per request.** Suggest one decision, never several; a newer
  suggestion replaces the last.
- **When the install is turned off or removed,** every request still
  with it goes back to `new`, with a note that says so. Turned on again,
  those requests come back to it.

**Its calls**, with the hub's tools or over HTTP (`/api/v1`), whichever
the run has:

| Step | Hub's tools | HTTP |
|---|---|---|
| List the work | `vantage_outline ?state: triaging` | `GET /items?query=state%3A%20triaging` |
| Read a request | `vantage_read REQ-12` | `GET /text/read?address=REQ-12` |
| Find a repeat | `vantage_find` with `in: shop/work/requests`, the list of the type its card names | `GET /items?query=kind%3A%20shop%2Frequests%20state%3A%20open`, compared by title |
| Read the scopes | `vantage_outline scopes`, `vantage_read scopes/<id>` | `GET /text/read?address=scopes` |
| Set its values | `vantage_item` with `labels` and `owner`; `vantage_patch` the card for scope | `PUT /items` `{"item": "REQ-12", "owner": "...", "scope": "...", "labels": {"type": "problem", "priority": "high", "size": "small"}}` |
| Move it on | `vantage_item` with `move` and `note` | `POST /items/REQ-12/move` `{"to": "triaged", "note": "..."}` |
| Ask its asker or owner | `vantage_item` with `ask`, `asks`, `header`, and `why` | `POST /items/REQ-12/move` `{"ask": "...", "asks": "yours", "header": "...", "why": "...", "words": true}` |
| Align it | `vantage_item` with `align` | `POST /items/REQ-12/align` `{"verdict": "fits", "brief": "..."}` |
| Decline on a line | `vantage_item` with `align` and its `line`, then `move` | `POST /items/REQ-12/align` `{"verdict": "against", "brief": "...", "line": {"record": "SHOP-2001", "quote": "..."}}`, then `POST /items/REQ-12/move` `{"to": "declined", "note": "..."}` |
| Suggest the decision | `vantage_item` with `suggest` | `POST /items/REQ-12/suggest` `{"move": "accept", "values": {"note": "..."}, "why": {"note": "..."}}` |

An HTTP write sends an `Idempotency-Key` header.
