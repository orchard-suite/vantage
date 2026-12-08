### The showcase job

The showcase job is a workspace job (guide#jobs) that writes a done
item's showcase from what the hub holds (VAN-3143, guide#showcases). It
runs on `{"on": "showcase"}`: once for each item owed a page, 30
minutes after the work under it comes to rest. One run makes one page
for one item. An estate's runtime runs it from a short template that
points here and says how its sandbox renders a page, so this topic is
the job's whole instruction. It acts as its template's own agent, in
its install's workspace alone. Run now runs it at once.

**What it does:**

1. Take the item the fire names (`item`). With none (a run by hand),
   take the first of `?showcase: due`, and end with nothing to do when
   there is none.
2. Read the item: its card (`SW-12`), its body, its criteria
   (`SW-12#criteria`), its links (`SW-12#links`), and its files
   (`SW-12#files`). The card's `proof:` line says what proves it and
   whether a release carries it.
3. Read its direct pieces: `?parent: SW-12`, and each item its links
   name as `proof`. For each piece read its card, its criteria, and its
   files. A piece whose card says `showcase: made` is one line in the
   page with that link; never retell it.
4. Pick the pictures: files whose line says `picture:`, the item's own
   first and then its pieces'. An `after` picture shows the change. A
   `before` picture of the same screen sits beside its `after`. Fetch
   each you use (`GET /api/v1/items/<key>/files/<id>`). Never take a
   picture yourself, and never start the work's app.
5. Write the page, in this order: one sentence that says what a person
   can do now that they could not before; the pictures, each with what
   it shows and the data it was taken on; what changed, one short line
   for each piece; the proof (the release, and how many criteria are
   met with what met them); the grade, in words (`certified`: every
   line is met by proof; `attested`: done on a person's word, with what
   proof it still waits for); what is still to come (each open piece,
   by its title and link); and the cost, when the item's runs name one.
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
  number.
- **It never moves, claims, holds, ticks, notes, or edits an item.**
  The page and the verdict are its only writes.
- **A person's page stands.** A refusal that says a person made,
  removed, or ruled out the showcase ends the run: say so in the
  summary and write nothing.
- **One verdict before it ends.** A run that ends with no verdict is
  fired once more; after a second, the item stays `due` and the ended
  run tells the workspace's admins.
- **Plain words.** Small words, short sentences, no dashes for pauses.
  It names no person: the work is told by what changed.
- **Small.** One item, its direct pieces, and the pictures it uses.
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
| Give the verdict | `vantage_item` with `showcase` | `POST /items/SW-12/showcase` `{"file": "showcase.html", "sentence": "..."}` |

An HTTP write sends an `Idempotency-Key` header.
