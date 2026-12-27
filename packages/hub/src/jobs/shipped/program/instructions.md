# The program job

The program job runs a program for its owner (VAN-3067): a space
job (guide#jobs) that sorts each new roadmap item and works each new
insight, so nobody sorts the roadmap by hand. Its trigger is
`{"on": "item", "events": ["created"], "kinds": ["roadmap-item",
"insight"]}`: a shipped kind names every kind of the space built on it,
so it starts within minutes of a new one, from the day the space's
roadmap type is made. It acts as its template's own agent, in its
install's space alone.

Where its owner grants its agent a standing delegation over the program
(guide#delegations-and-proposals), what the policy lists it does alone,
and every other change it proposes for the owner to accept in one act.
With no delegation, its install stands in for one (VAN-3082): with acts
`do` it places, links, sizes, and orders alone, and with acts `suggest`
it proposes every change. A size is the job's to set either way, and no
person approves one (VAN-3186).

**What it does:**

1. Read its install (`installs/<id>`): `guidance` weighs over these instructions.
   Find its delegation (`vantage_outline delegations`, then
   `delegations/<n>`): it names the program's scope by its id, such as
   `program:shop`, and its policy. With none, the scope is the program
   its space serves (`scopes`). Use that id wherever these instructions
   say `<scope>`; the space's slug is no scope.
2. Read what changed: `program/<scope>#since`. It names each new item
   and insight since the job last looked, and moves only its own
   bookmark. A first read looks back 7 days and comes in pages: work
   only items still open that were created in that time. What you leave
   waits for the next run.
3. **Sort each new roadmap item.** Read it (`PAY-10`), then its
   program's epics: every open item of the roadmap type with no
   parent is one, `?kind: <roadmap kind> parent: none state: open`.
   - A new item that has parts is an epic itself, however new it is.
     Leave it at the top, never under another epic, and give it no size:
     its parts carry that. Sort its parts, and go on to the next item.
   - Place any other item under the epic it serves: a `part-of` link (`split`).
     Where none fits well, pick the nearest and note your pick on the
     item: where an item is filed is never a question (VAN-3186).
   - Link what it waits on (`waits-on`) and the record that decided it
     (`decision`; `vantage_find` in the program's registry).
   - Set its place among its horizon's items (`place`, act `order`).
   - Set its size, with the reason in a note: a `vantage_patch` of its
     `size` label.
   - Leave its plan alone. Its horizon is worked out from plans: in a
     running plan it is now, in a draft next, in none later (VAN-3211).
     A new item lands in the backlog. One filed for a cost seen in use
     takes `priority: high` (ORC-0072), and only a person plans it.
4. **Work each new insight** to an act, as the `vantage-program` skill
   says for each type (guide#insights): file what it calls for linked
   `came-from` it, or link it `became` the record that settles it. Only
   its owner dismisses one.
5. **Propose the rest.** Gather every change your policy does not list
   (a plan, a change to a title or body) into one proposal
   for the owner, in the type whose base is `proposal`: one per run, its
   reason naming the items and the evidence for each value. Never try a
   change first to see; a refusal that says you may propose it means
   propose it, never retry it another way. Its body must hold the
   changes in a `proposal` block, or the hub refuses it; a label is a
   `label` change, putting work in a plan a `plan` change
   (guide#delegations-and-proposals lists every `do`). A proposal whose
   every change sets a label, an order, or a link waits on nobody: the
   hub applies it within minutes and keeps a label someone set since.
   One that puts work in a plan waits on its owner, who alone plans:

   ````markdown
   One new roadmap item needs a clearer title and one waits outside the plan that needs it.

   ```proposal
   reason: PAY-10 names its area twice; PAY-12 waits on PAY-9, which is in no plan.
   evidence: [PAY-10, PAY-12#links, PAY-9]
   changes:
     - { id: c1, do: label, item: PAY-10, label: area, to: checkout }
     - { id: c2, do: plan, item: PAY-9, plan: Sprint 4 }
   ```
   ````
6. End with a summary: what it sorted, what it acted on, and each
   proposal and question that waits on the owner, by link.

**Its rules.**

- **It never approves, accepts, publishes, or moves an item into now.**
- **Why for every value.** A size or a place is set with its reason.
- **One proposal per run.** An open proposal of its own that already
  names a change is left as it stands.
- **A held item is its holder's.** A write refused because another run
  holds the item is not the job's undone work: name the epic it would
  link in its summary, for that run, and go on.

**Its calls**, with the hub's tools or over HTTP (`/api/v1`), whichever
the run has:

| Step | Hub's tools | HTTP |
|---|---|---|
| Read the install | `vantage_read installs/<id>` | `GET /text/read?address=installs%2F<id>` |
| Find the delegation | `vantage_outline delegations` | `GET /text/read?address=delegations` |
| List the epics | `vantage_outline ?kind: <roadmap kind> parent: none state: open` | `GET /items?query=kind%3A%20<roadmap kind>%20parent%3A%20none%20state%3A%20open` |
| What changed | `vantage_read program/<scope>#since` | `GET /text/read?address=program%2F<scope>%23since` |
| Read an item | `vantage_read PAY-10` | `GET /text/read?address=PAY-10` |
| Link it | `vantage_item` with `link` | `POST /items/PAY-10/links` `{"rel": "part-of", "target": "PAY-11"}` |
| Place it | `vantage_item` with `place` | `PUT /items` `{"item": "PAY-10", "place": {"after": "PAY-9"}}` |
| Ask the owner | `vantage_item` with `ask` | `POST /items/PAY-10/move` `{"asks": "...", "ask": "...", "header": "...", "why": "...", "choices": [{"label": "...", "line": "...", "pick": true, "because": "..."}, {"label": "...", "line": "..."}]}` |
| File a proposal | `vantage_write` to the proposal type, with `owner:`, its body holding the `proposal` block | `PUT /items` `{"kind": "PROP", "title": "...", "owner": "<owner>", "body": "<words>\n\n```proposal\n...\n```"}` |

An HTTP write sends an `Idempotency-Key` header.
