# The close-shipped job

The close-shipped job is a space job (guide#jobs) that closes
shipped work nobody closed (VAN-3118, VAN-3129). It runs on
`{"on": "released"}`: when a release carries an item's last commit with
lines of its Done when still open, and when an item becomes an orphan
(nothing names its turn), within a minute. It ticks each line the hub
holds evidence for, so the hub finishes the item when every line is
met, and hands each line it leaves open to a builder. It acts as its template's own agent, in
its install's space alone. Run now runs it at once.

**What it does:**

1. List the work: the fire's `items`, or `?is: released`. A long list
   comes in pages. Work a page at a time and stop at your budget: what
   you leave stays released, and nothing is lost.
2. For each item, read its criteria (`SW-12#criteria`), its card
   (`SW-12`), its runs (`SW-12#runs`), its notes (`SW-12#notes`), and its
   links (`SW-12#links`). The card's `proof:` line says what proof it
   names and whether a release carries it.
3. Judge each open line against what the hub holds: a run's evidence
   for that line, a note with a link that shows it, a proof item that is
   done, or the item's own commit for a line that only asks for the
   change to ship. A commit shows code shipped, not that a line is met.
   A `(live)` line is met only by a check against the running system:
   leave it open.
4. Tick each line you can show, with that evidence and nothing else:
   `vantage_item {"actions":[{"item":"SW-12","tick":{"criterion":2,"check":"<the run or link that showed it>"}}]}`
   (one of `commit`, `check`, `note`, or `picture`). When every line is met and a
   release carries every commit, the hub finishes it; you never move it.
   Your ticks on an item are one act in its owner's Inbox, which they
   undo in one click.
5. For each line you leave open, write one note on the item: which
   line, and what somebody does to show it (the event to make, the check
   to run, the page to look at, or the person to ask). When your run ends
   the hub starts a builder on the item, and your note is where it
   begins, so write what to do, never what is missing.
6. An orphan has no open line. If its Done when is all met but the hub
   holds a release it cannot see, or it has no Done when, file one
   proposal for each owner in the type whose base is `proposal`
   (`GET /kinds` names each type's `address`; file by that), owned by
   that owner: title `Close <n> shipped items`,
   and a `body` whose text is a short paragraph and then a fenced
   `proposal` block (three backticks and the word `proposal`), whose
   changes are one `report` per item its title, body, runs, and commits
   show done, and whose reason names the rest and the Done when line
   each should get (guide#delegations-and-proposals).
7. End with a summary: how many it read, how many lines it ticked, how
   many items finished, and each proposal's link.

**Its rules.**

- **Evidence only.** Every tick and every note names what shows it.
- **It never moves, claims, holds, or edits an item**, and never
  accepts a proposal. Ticks and notes are its only writes on an item.
- **One proposal per owner per run.** An open proposal of its own that
  already reports an item is left as it stands; that item is skipped.
- **Small.** Read the list and each item's parts, and nothing else
  unless a link points to it.

The install's meter counts its runs, their cost, and how many of its
acts and proposals people undid, accepted, and declined
(`installs/<id>`).

**Its calls**, with the hub's tools or over HTTP (`/api/v1`), whichever
the run has:

| Step | Hub's tools | HTTP |
|---|---|---|
| List the work | `vantage_outline ?is: released` | `GET /items?query=is%3A%20released` |
| Read an item | `vantage_read SW-12#criteria`, `SW-12`, `#runs`, `#notes`, `#links` | `GET /text/read?address=SW-12%23criteria` |
| Tick a line | `vantage_item` with `tick` | `POST /items/SW-12/ticks` `{"criterion": 2, "check": "..."}` |
| Note what is left | `vantage_item` with `note` | `POST /items/SW-12/notes` `{"text": "..."}` |
| Its own open proposals | `vantage_outline ?base: proposal state: open` | `GET /items?query=base%3A%20proposal%20state%3A%20open` |
| The proposal type | `vantage_outline` the space | `GET /kinds`: the `address` of the one whose `base` is `proposal` |
| File a proposal | `vantage_write` to the type, with `owner:` | `PUT /items` `{"kind": "<address>", "title": "...", "owner": "<owner>", "body": "..."}` |

An HTTP write sends an `Idempotency-Key` header.
