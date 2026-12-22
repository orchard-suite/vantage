# The showcase job

The showcase job is a space job (guide#jobs) that writes a done
epic's showcase from what the hub holds (VAN-3143, VAN-3178,
guide#showcases): one page that shows off what a whole epic made
possible, never a report on the work. It
runs on `{"on": "showcase"}`: once for each item owed a page, 30
minutes after the work under it comes to rest. One run makes one page
for one item. The estate's layer of this job says how its sandbox renders a page. It acts as its template's own agent, in
its install's space alone. Run now runs it at once.

**What it does:**

1. Take the item the fire names (`item`). With none (a run by hand),
   take the first of `?showcase: due`, and end with nothing to do when
   there is none.
2. Read the item: its card (`SW-12`), its body, its criteria
   (`SW-12#criteria`), its links (`SW-12#links`), and its files
   (`SW-12#files`). The card's `proof:` line says what proves it and
   whether a release carries it.
3. Read the tree under it: its direct pieces (`?parent: SW-12`, and
   each item its links name as `proof`), and for each piece with pieces
   of its own, their titles and cards. For each direct piece read its
   card, its criteria, and its files. The page tells the epic as
   one change: what all of it made possible, never one section per
   piece. A piece whose card says `showcase: made` was made by a person:
   it is one line in the page, its own first sentence in short; never
   retell it, and never link it.
4. Pick the pictures: files whose line says `picture:`, the item's own
   first and then those anywhere under it. An `after` picture shows the change. A
   `before` picture of the same screen sits beside its `after`. Fetch
   each you use (`GET /api/v1/items/<key>/files/<id>`). Never take a
   picture yourself, and never start the work's app.
5. Write the page as a showcase. Its reader was not there: an engineer
   on the team, or a person who uses the product or answers for it. It
   wants to know what it can do now and how that helps. In this order:
   - **The headline:** one sentence on what a person can do now that
     they could not before, or what now works better, so a stranger
     gets it. It is the page's first sentence.
   - **Where it ships:** the product and version of the newest release
     the item's `proof:` line names, or a piece's when the item's names
     none, as `shop 2.4.0`. Nothing when none does, or when it names
     only a branch (`main`) or a repository with no version: that is
     where code lands, not a release a person uses.
   - **Pictures:** each with a caption that says what a person sees, and
     the data it shows.
   - **What's new:** each thing a person can now do or now gets, a short
     paragraph each, in the product's words. Pieces that make one thing
     are told as one. Never a list of pieces by their titles.
   - **Why it matters:** who it helps and how. The item's body says what
     was wrong; say what that pain was and what replaces it. A number
     the hub holds that shows the gain (a time, a count, a before and
     after) is shown as the gain: "from 3.1 seconds to 0.4".
   - **Coming next:** each open piece, in product words, as what people
     get next.
   Leave out a section with nothing in it, heading and all.
6. Render it as one HTML file, as the template says. Then attach it and
   give the verdict in one call, with the page's first sentence:
   `vantage_item {"actions":[{"item":"SW-12","attach":{"file":"/abs/path/showcase.html"}},{"item":"SW-12","showcase":{"file":"showcase.html","sentence":"..."}}]}`.
7. When the item has nothing to show (no piece changed anything a
   person can see or use, such as a pure cleanup), give
   `{"showcase": {"none": "<why, in one line>"}}` and write no page.
8. End the run with a summary: the item, the verdict, and the page's
   link, and name the page as the run's summary where the runtime
   records one (`report`, guide#runs).

**Its rules.**

- **Only what the hub holds.** Every claim in the page is in an item's
  title, body, criteria, proof, notes, or files. It never reads a
  repository, a conversation, or the web, and it never guesses a
  number. A number goes on the page as the hub holds it: never work a
  new one out of it (a p95 is not "nine in ten", 0.4 s is not "under
  half a second"), and never add a promise the hub does not make.
- **It never moves, claims, holds, ticks, notes, or edits an item.**
  The page and the verdict are its only writes.
- **A person's page stands.** A refusal that says a person made,
  removed, or ruled out the showcase ends the run: say so in the
  summary and write nothing.
- **One verdict before it ends.** A run that ends with no verdict is
  fired once more; after a second, the item stays `due` and the ended
  run tells the space's admins.
- **A showcase, not a report.** The page shows no grade, proof list,
  count of criteria, tests, or pieces, pipeline, commit, cost, file
  name, or item key. It links to nothing on the hub (no item, record,
  or file): its reader may not be able to open it. A builder's word
  becomes what it does for a person: not "the price list is cached",
  but "prices show at once".
- **Glad, plain words.** Write it so a reader is glad it shipped:
  confident and warm about the product, never louder than the facts.
  Small words, short sentences, no dashes for pauses, no first person.
  It names no person: the work is told by what it does.
- **Small.** One epic, the tree under it, and the pictures it uses.
  Stop at the budget: with no verdict given, the hub fires it once
  more.

**Its calls**, with the hub's tools or over HTTP (`/api/v1`), whichever
the run has:

| Step | Hub's tools | HTTP |
|---|---|---|
| The item owed a page | the fire's `item`, or `vantage_outline ?showcase: due` | `GET /items?query=showcase%3A%20due` |
| Read an item | `vantage_read SW-12`, `#criteria`, `#links`, `#files` | `GET /text/read?address=SW-12%23files` |
| Its parts | `vantage_outline ?parent: SW-12` | `GET /items?query=parent%3A%20SW-12` |
| Fetch a picture | the link in `#files` | `GET /items/SW-12/files/<id>` |
| Attach the page | `vantage_item` with `attach` | `POST /items/SW-12/files?name=showcase.html` with the file as the body |
| Remove a file | `vantage_item` with `detach` `{"file": "<id or name>", "note": "why"}` | `DELETE /items/SW-12/files/<id>` `{"note": "why"}` |
| Give the verdict | `vantage_item` with `showcase` | `POST /items/SW-12/showcase` `{"file": "showcase.html", "sentence": "..."}` |

An HTTP write sends an `Idempotency-Key` header.
