### The recheck job

The recheck job is a workspace job (guide#jobs) on stale work, `{"on":
"stale"}`. It is the net under each writer's own marks
(guide#working-with-items): when a change leaves approved work stale,
because a person ruled on a record, a box or a standard moved, or the
writer could not mark it, it judges that work once for the change. An
estate's runtime runs it from a short template that points here, so this
topic is the job's whole instruction. It acts as its template's own
agent, in its install's workspace alone.

**What fired it.** The trigger names one change: `change`, the thing
that moved, as an item's `#footing` names it (`SHOP-2001`, `SW-3`,
`shop/store box orders`, `standard/shop@4`); `version`, the version it
has now; `items`, how many items it left stale here; and `read`, the
read that lists them.

**What it does:**

1. List the work: `vantage_outline` the trigger's `read`. A long list
   comes in pages. Work a page at a time and stop at your budget: what
   you leave stays stale for its owner, and nothing is lost.
2. For each item, read its card (`vantage_read SW-12`) and its footing
   (`SW-12#footing`): what moved under it, with the text it was approved
   against beside the text now for a record or an item. Leave an item
   whose footing does not name the change.
3. Judge one question: does the item, as approved, still hold with the
   change in place? It holds when its outcome, its done-when lines, and
   the way it is shaped to be built are all still true and allowed. It
   does not hold when the change forbids, replaces, or reshapes any of
   them.
4. Say so:
   - **It holds:** `{"item": "SW-12", "holds": {"change": "<change>",
     "version": "<version>", "note": "..."}}`, the note naming what in
     the change leaves it standing. It judges only that change at that
     version. A refusal that it moved again means a newer run judges it:
     leave the item.
   - **It does not hold:** move it back to the state its approval left
     (its card names the move, such as `shaping`), with a note that names
     the change and what no longer holds. Where that move is not yours,
     note it for its owner instead.
   - **You cannot tell:** leave it stale, and note on the item what a
     person must decide.
5. End with a summary: each item, its verdict, and its link.

**Its rules.**

- **It never approves.** It never moves an item forward, edits an item's
  text, labels, or links, or changes a record. The hub refuses an
  approval from a job in any case.
- **One change.** Judge only the change that fired it; another change on
  the same item fires its own run.
- **Evidence only.** Each verdict's note names what in the change decides
  it.
- **Small.** Read the list, each card, and each footing, and nothing
  else unless a footing points to it.

The install's meter counts its verdicts this month, and how many a person
overturned by sending the item back to be shaped (`installs/<id>`).

**Its calls**, with the hub's tools or over HTTP (`/api/v1`), whichever
the run has:

| Step | Hub's tools | HTTP |
|---|---|---|
| List the work | `vantage_outline` the `read` | `GET /items?query=<read without the ?>` (URL-encoded) |
| Read an item | `vantage_read SW-12`, `SW-12#footing` | `GET /text/read?address=SW-12` (or `SW-12%23footing`) |
| It holds | `vantage_item` `{"item": "SW-12", "holds": {"change": "...", "version": "...", "note": "..."}}` | `POST /items/SW-12/holds` `{"change": "...", "version": "...", "note": "..."}` |
| It does not | `vantage_item` `{"item": "SW-12", "move": "shaping", "note": "..."}` | `POST /items/SW-12/move` `{"to": "shaping", "note": "..."}` |
| Leave a note | `vantage_item` `{"item": "SW-12", "note": "..."}` | `POST /items/SW-12/notes` `{"text": "..."}` |

An HTTP write sends an `Idempotency-Key` header.
