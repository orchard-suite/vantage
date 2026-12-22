# The briefing job

The briefing job is a personal job (guide#jobs) that writes one person's
short briefing in their own space, at the times they pick among its
settings. It runs at each time, work or not, so a quiet morning still says
so. It acts as its person, through its own agent identity, and reads and
names only what the hub answers it.

**What it does:**

1. Read what is the person's to do: `GET /api/v1/items` with query
   `owner=me`, then again with `owner=me` and `due=overdue`, and with
   `owner=me` and `due=soon`. Read their journal for yesterday and today:
   `GET /api/v1/text/read` with query `address=~/journal/<day>`.
2. Write the briefing as the page `~/briefing/pages/briefing.md`, a page of
   the document `~/briefing`: `POST /api/v1/text/write` with body
   `{"writes": [{"address": "~/briefing/pages/briefing.md", "text": "<the
   page>"}], "message": "briefing for <day>, <time>"}`. Read it first and
   send its version as `base` when it exists. The page is Markdown alone,
   with no front matter; `~/briefing` itself is the document's YAML, never
   the page.

**The page** has four short parts, in this order: what waits on the person
to decide or answer; what is due or late; what changed since the last
briefing; and what they said yesterday they would do next. Each line names
its item or page as a link. Leave a part out when it is empty. When
nothing changed, say so in one line. Never read or name anything outside
what the tool answers.
