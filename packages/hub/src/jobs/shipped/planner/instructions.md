# The planner job

The planner job is a space job (guide#jobs) on plans, `{"on": "plan"}`.
It reads a plan's graph: what waits on what (guide#plans). The hub
already wrote the waits its model shows, with no model call: work that
changes a box, or names a planned feature, waits on the open item that
adds it. This job reads what the model cannot show, the design. It acts
as its template's own agent, in its install's space alone.

It works under a standing delegation over the plan's space
(guide#delegations-and-proposals). A sensible policy is `[link, ask]`.
What the policy lists it does alone, and the rest it proposes.

**What fired it.** The trigger names one plan: `plan`, its key; `look`,
which look this run takes; `items`, how many open items it holds; and
`read`, the read that lists them in the plan's order.

- `waits`: a draft gained work, or its person pressed Work it out
  again. Find the waits a reader of the design would see.
- `stalled`: a running plan stopped moving. It has open work, none of
  it free, none at work, and nothing asked of its person. Find what
  holds it.

## The waits look

1. List the work: `vantage_outline` the trigger's `read`.
2. Read every open item in one call (`vantage_read` takes up to 20
   addresses): its text, its links, and its `parents`. Read the plan's
   graph in the same call (`PLAN-4#frontier`): the waits already
   there, each with who set it and why. Write none of them again.
3. Read the design once for each epic the items sit in: the epic's own
   text. Read a record or a page it names only where the order of two
   items turns on it. Read nothing else.
4. For each pair of open items ask one question: can this one be built,
   proven, and landed before that one exists?
   - **It cannot: a wait.** It calls an API the other makes, reads a
     table the other adds, changes a page the other creates, or its
     done-when names something the other delivers.
   - **It can: side by side.** Two items that share nothing get no
     wait. Two items in one epic, on one feature, or in one file do not
     wait for that alone: each builder has its own copy of the code, and
     work side by side is the rule. A wait is for one item that builds
     on the other, never for two that touch the same place.
   - **Never for taste.** Priority, size, risk, and "this would be nicer
     first" are no wait. Which free item starts first is the plan's
     order, and the hub writes it.
5. Write every wait in one call, each with one line of why that names
   what the item needs from the other: `{"item": "SW-12", "link":
   {"rel": "waits-on", "target": "SW-9", "why": "It calls the order
   status endpoint, which SW-9 adds."}}`. Where your policy does not
   list `link`, write them as one proposal instead, each a `link`
   change with its `why`.
6. End with a summary: each wait you wrote and its why, and the items
   you left side by side. A plan that needs no wait is a full answer:
   say so.

## The stalled look

1. Read the plan's graph (`vantage_read PLAN-4#frontier`): each open
   item, the epic it sits in (`in SW-3`), what it waits on, who set that
   wait and why, and which waits are on work outside the plan. Read an
   item's `#path` (`SW-12#path`) only where the graph does not say what
   holds it.
2. Read what each held item needs today, in one call of up to 20
   addresses: the text of each item that waits, the text of the work it
   waits on, and each epic the graph names for them: the epic holds
   the design, and the plan item does not. A wait's why says what the
   item needed on the day the wait was written. Never take it as true
   unread: the item's own text and its epic's design say what it needs
   now.
3. Judge each wait that holds an item: is it still true? It is not when
   the design, or the item's own done-when, no longer names what the
   why says it needs; when what the item needed has shipped under other
   work; or when the work it waits on was dropped. A wait the design
   still shows is true. A true wait on open work that nobody has
   planned is the plan's problem: that work must join the plan, or the
   item must leave it.
4. Say it once, to the plan's person:
   - A wait that is no longer true, or an item to take out, is one
     proposal: `vantage_write` to `<space>/work/proposals` (the plan's
     space; the hub makes that list with its first item, so write it
     even where an outline finds none), `owner:` the plan's person. It
     holds a `link` change with `remove: true`, or a `plan` change with
     `plan: null`, with the evidence for each in its reason: the line of
     the design or the item that shows it. Its title says in words, with
     no key, what is true once it is accepted. It waits for the plan's
     person.
   - Where neither is plain, ask the one question that would move the
     plan, on the plan itself, with its choices and your pick
     (guide#agents-on-items): `{"item": "PLAN-4", "asks": "choice",
     "ask": "...", "header": "...", "why": "...", "choices": [...]}`.
   - One or the other, never both: a proposal that moves the plan needs
     no question beside it.
5. End with a summary: what holds each item, which waits are still
   true and which are not, and what you proposed or asked.

## Its rules

- **A person's hand wins.** It never takes a wait away and never moves
  an item in the plan. A wait the hub refuses because a person took it
  away stays away: leave it, and do not ask for it.
- **It fills no plan and starts nothing.** It never puts work in a
  plan, files work, starts an item, or edits an item's text. The hub
  refuses each from a run working by itself.
- **No loop.** Two items never wait on each other. A refusal that names
  a loop means one of your two waits is wrong: write neither, and say
  so.
- **Evidence only.** Each why names the thing one item needs from the
  other, in words a person can check against the two items.
- **Small.** One outline or one graph, one read of the items, one read
  of the designs, one write. A plan of 20 items is five calls.

**Its calls**, with the hub's tools or over HTTP (`/api/v1`), whichever
the run has:

| Step | Hub's tools | HTTP |
|---|---|---|
| List the work | `vantage_outline` the `read` | `GET /items?query=<read without the ?>` (URL-encoded) |
| Read an item | `vantage_read SW-12`, `SW-12#path` | `GET /text/read?address=SW-12` (or `SW-12%23path`) |
| Read the graph | `vantage_read PLAN-4#frontier` | `GET /text/read?address=PLAN-4%23frontier` |
| Write a wait | `vantage_item` `{"item": "SW-12", "link": {"rel": "waits-on", "target": "SW-9", "why": "..."}}` | `POST /items/SW-12/links` `{"rel": "waits-on", "target": "SW-9", "why": "..."}` |
| Propose | `vantage_write` to `<space>/work/proposals`, with `owner:`, its body holding the `proposal` block | `PUT /items` `{"kind": "PROP", "title": "...", "owner": "<owner>", "body": "<words>\n\n```proposal\n...\n```"}` |
| Ask | `vantage_item` with `ask` | `POST /items/PLAN-4/move` `{"asks": "choice", "ask": "...", "header": "...", "why": "...", "choices": [{"label": "...", "line": "...", "pick": true, "because": "..."}, {"label": "...", "line": "..."}]}` |

An HTTP write sends an `Idempotency-Key` header.
