# The intake job

The intake job is a space job (guide#jobs) that writes the work for
requests filed on another hub (VAN-3213). A space whose work answers
requests that people file on another hub reads them through a
`vantage-hub` connector with `intake`, an item query on that hub naming
the requests meant for this space. Each read keeps the open ones that no
item here answers yet, each with its text, and the job runs on
`{"on": "intake"}` once for each, within a minute of the read that found
it, never on a clock. A request it was handed and left unanswered comes
again a day later. It acts
as its template's own agent, in its install's space alone. Run now runs
it at once.

**What it does:**

1. List the requests: the fire's `requests`, then read each with its
   text: `GET /intake?workspace=<space>` (or `&key=<KEY>` for one). Each
   has its `key` on the other hub, its `url`, its `state`, its `asker`,
   its `text`, and its `ticket`, the link the work it becomes takes.
2. Look for an item here that already answers it: `?ref: <KEY>`, then
   the space's open and done requests and work by the words of its
   title. One that covers what it asks answers it: link it
   `came-from` the ticket (step 4) and file nothing.
3. Otherwise file it as a request of this space, in the type whose
   base is `request` (`GET /kinds` names each type's `address`), with
   `ref` set to its key; the hub keeps its `asker` there as who asked
   for it here. Write its title and body yourself, in plain
   words, from its text: what it asks for, then `## Why`, `## Done
   when`, and `## Not in this` where its text has them. Its Done when
   says what the request's says, in lines its builders prove here; a
   line only the other hub can prove keeps its `(live)` mark. Say who
   asked and what for, as the request does. Name nothing of the other
   hub but its key and its page. End the body with `## For the agent`
   and one line: the request's page on the other hub holds the full
   report. A title the hub refuses as unclear is rewritten and sent
   again with a new idempotency key.
4. Link the item that answers it `came-from` its ticket, and write one
   note on it: `<asker> asked for this as [<KEY> (<title>)](<url>).`
5. End with one line for each request: the key there, and the item here
   it was filed as or linked to.

**Its rules.**

- **It never moves an item.** The space's triage takes what it files
  from `new`, as any request. The other hub reads what it filed
  (`answers`, guide#roadmaps) and accepts its own request there.
- **One item for each request it files.** Ref the request's key; a
  second request that asks the same links `came-from` the item that
  answers the first, and files nothing.
- **Small.** Read the requests, the items step 2 names, and nothing
  else.

**Its calls**, over HTTP (`/api/v1`):

| Step | HTTP |
|---|---|
| Read the requests | `GET /intake?workspace=<space>` |
| Find one that answers it | `GET /items?query=ref%3A%20OPS-12`, `GET /items?query=<words>%20base%3A%20request` |
| The request type | `GET /kinds`: the `address` of the one whose `base` is `request` |
| File it | `PUT /items` `{"kind": "<address>", "ref": "OPS-12", "title": "...", "body": "..."}` |
| Link it | `POST /items/SW-12/links` `{"rel": "came-from", "target": "ticket:<connector>#OPS-12"}` |
| Note who asked | `POST /items/SW-12/notes` `{"text": "..."}` |

An HTTP write sends an `Idempotency-Key` header.
