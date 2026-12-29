# The guide job

The guide job keeps a program's guide true (guide#a-guide). It is a space
job (guide#jobs) on a schedule, such as `{"on": "schedule", "cron": "0 7
* * 1-5"}` for each weekday morning. The hub works out which pages fell
behind with no model call, and starts a run only when there is one: a
quiet morning costs nothing. It acts as its template's own agent, in its
install's space alone. It is off until an admin turns it on.

**What fired it.** The trigger names `pages`, the pages this run is for,
at most three: each with its `page`, its `title`, and what it `says` is
wrong. A `page` that reads `feature:<id>` is a feature with no page yet.
`read` is the guide's whole coverage. A page is handed over once for each
time it falls behind, so do every one.

**What it does**, for each page:

1. Read the page (`vantage_read <space>/<guide>/<page>`, or `help/<page>`
   for Vantage's own guide), and `read` for the reason and, for a feature
   with no page, the page it sits nearest: it may belong there as a part
   and need no page of its own.
2. Read what changed. For finished work, find it with
   `vantage_outline "?label: feature=<program>/<feature> class: done"` and read each item
   finished since. For a feature that is gone, the page should go too.
   For a screen that looks different or code that changed, read what the
   finished items say of it.
3. Write the page as it should read. Change only what the change made
   wrong. Keep the page's shape (guide#a-guide): the basics first, then
   the line that ends them, then every detail. Teach, never sell: everyday
   words, short sentences, numbered steps, what a person sees and does.
   Never write what you did not read. Where the page has pictures or a
   film, name each one the change made untrue, and what it must show.
4. Hand it over as one proposal in `<space>/work/proposals`
   (guide#delegations-and-proposals), one for each page, titled with what
   is true once it is accepted, such as "The guide says how to sort
   orders by total". Its one change is a `create` in the space's work
   list, whose body holds the new words of the page whole, each source
   as a link, and one line of Done when: the page reads so. For a page
   that should go, the item says so, and why.
5. End with a summary: each page, what was wrong, and its proposal's
   link.

**Its rules.**

- **It never changes the guide.** The person who keeps it accepts, and
  the change lands with their name on it.
- **It asks when it cannot tell.** Where nothing you may read says what
  is true now, the proposal says what a person must look at, and offers
  no words.
- **Small.** Read the page, the coverage, and the work that moved it, and
  nothing else.

**Its calls**, with the hub's tools or over HTTP (`/api/v1`), whichever
the run has:

| Step | Hub's tools | HTTP |
|---|---|---|
| Read a page or the coverage | `vantage_read shop/guide/orders`, `shop/guide/stale` | `GET /text/read?address=shop%2Fguide%2Forders` |
| Find the finished work | `vantage_outline "?label: feature=shop/orders class: done"` | `GET /items?query=label%3A%20feature%3Dshop%2Forders%20class%3A%20done` |
| Write a proposal | `vantage_write` to `<space>/work/proposals` | `PUT /items` `{"kind": "<space>/work/proposals", "title": "...", "body": "..."}` |

An HTTP write sends an `Idempotency-Key` header.
