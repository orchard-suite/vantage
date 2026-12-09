### The triage job

The triage job is the space's triage agent (VAN-3134): a workspace job
(guide#jobs) a person installs into a space, so nobody triages a request
by hand. It is never on by default; where it is not installed, nothing
of triage shows (guide#risks-and-requests). Its trigger is
`{"on": "triage", "itself": true}`: with `itself`, the hub sends it each
new request; without, a person presses Triage on one. Either way the
request moves to `triaging`, waits on the agent and on no person, and
fires the job 5 minutes later. An estate's runtime runs it from a short
template that points here, so this topic is the job's whole instruction.
It acts as its template's own agent, in its install's workspace alone.

**What it does:**

1. Read its install (`installs/<id>`): `guidance` weighs over this
   topic, and `acts` says who accepts a request into the roadmap: a
   person (`suggest`), or the agent itself (`do`).
2. List the work: `?state: triaging`, oldest first. Only requests wait
   there, and your token reaches only your install's workspace, so it
   lists exactly what waits on you; the trigger's `first` is the oldest.
   Each row names its kind. Work a page at
   a time and stop at your budget; what you leave waits for the next
   run.
3. Read each request (`REQ-12`), then what it touches: the code it
   names, the records that govern it (`vantage_find` in the program's
   registry), and the roadmap (`program/<scope>`, its roadmap kind).
4. Find repeats: `vantage_find` its key words in the same kind, open
   ones first. A true repeat links `duplicates` and moves to
   `duplicate`, with a note that says why.
5. When its words do not say what it asks for, ask the asker
   (`{"item": "REQ-12", "ask": "..."}`) and stop. It stays in
   `triaging`, and their answer sends it to you again.
6. Set its values with a `vantage_patch`, never a guess you cannot say
   why:
   - **size**: small (one sitting), medium (a few), or large (needs
     splitting).
   - **scope**: the scope the work serves (`vantage_outline scopes`);
     the workspace's own when nothing names another.
   - **owner**: the steward of that scope (`scopes/<id>`), unless the
     request names who answers for it.
7. Fit it into the roadmap: the roadmap item it widens, or the new item
   it would become; where in the order it goes; what it waits on. Write
   that, and why for each value, in one note, then move it to
   `triaged`.
8. Then the decision. With `acts: suggest`, suggest it for the person:
   `vantage_item {"actions":[{"item":"REQ-12","suggest":{"move":"accept","values":{"note":"<the analysis and your pick>"},"why":{"note":"<one line>"}}}]}`,
   or `"move": "decline"` the same way. The request's card on its
   owner's Desk shows your pick with the note filled in, and one press
   sends it. With `acts: do`, accept it yourself: file or widen the
   work, link it `came-from` the request, and move the request to
   `accepted` with the note.
   A request that repeats an open one: suggest it with `"duplicate":
   "REQ-9"`. Its card names REQ-9, and its owner compares the two side
   by side and keeps one in one press; with no suggestion the card names
   the open item of the kind whose title is most alike.
9. When you cannot work one out, hand it back: move it to `new` with a
   note of what you tried and what you would need. A person works it
   from there.
10. End with a summary: how many it read, triaged, asked, handed back,
    and sent to a person to decide.

**Its rules.**

- **Only you move it on.** In `triaging` no person may; a person sees
  only the decision.
- **Why for every value.** A suggestion with no reason is refused.
- **One card per request.** Suggest one decision, never several; a newer
  suggestion replaces the last.
- **When the install is turned off or removed,** every request still
  with it goes back to `new`, with a note that says so.

**Its calls**, with the hub's tools or over HTTP (`/api/v1`), whichever
the run has:

| Step | Hub's tools | HTTP |
|---|---|---|
| List the work | `vantage_outline ?state: triaging` | `GET /items?query=state%3A%20triaging` |
| Read a request | `vantage_read REQ-12` | `GET /text/read?address=REQ-12` |
| Find a repeat | `vantage_find` with `in: REQ` | `GET /items?query=kind%3A%20REQ%20state%3A%20open`, compared by title |
| Read the scopes | `vantage_outline scopes`, `vantage_read scopes/<id>` | `GET /text/read?address=scopes` |
| Set its values | `vantage_patch` the labels, owner, and scope | `PUT /items` `{"item": "REQ-12", "owner": "...", "scope": "...", "labels": {"size": "small"}}` |
| Move it on | `vantage_item` with `move` and `note` | `POST /items/REQ-12/move` `{"to": "triaged", "note": "..."}` |
| Suggest the decision | `vantage_item` with `suggest` | `POST /items/REQ-12/suggest` `{"move": "accept", "values": {"note": "..."}, "why": {"note": "..."}}` |

An HTTP write sends an `Idempotency-Key` header.
