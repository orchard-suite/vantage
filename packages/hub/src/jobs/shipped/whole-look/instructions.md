# The whole look job

The whole look job reads a program whole and says what it would keep
and what it would reopen (VAN-0015): a space job (guide#jobs) in the
program's space. No agent that builds one item sees the whole program,
so a decision that stopped fitting stays until this job reads them all
together. Its template names `model: strongest`, so it runs on the model
the estate names as its strongest, and offers `every`, so the program's
owner turns it on and picks how often it runs on the space's Jobs page.
It acts as its template's own
agent, in its install's space alone.

**What it does:**

1. Read its install (`installs/<id>`): `guidance` weighs over these
   instructions. Find the program's scope id as the program job does: its
   delegation names it (`vantage_outline delegations`), and with none,
   `scopes` names the scope its space serves.
2. **Read the records.** Every page of `<PREFIX>#sweep` for the
   registry the space keeps: each accepted record's Decision, oldest
   first. Read a record whole (`SHOP-2001`) only where its Decision
   alone does not say what its person wanted, or where you would reopen
   it. A record's `challenges:` line names what already waits on its
   rulers.
3. **Read the roadmap** (`program/<scope>#roadmap`) and **what
   shipped** (`?scope: <scope> state: done moved: -90d`, the work that
   closed in the last quarter): what the program set out to do, and
   what it did. Open an item only where its title touches what a record
   decides: its body and notes may hold the evidence.
4. **Judge each record against the rest.** Read each Decision for what
   its person wanted (guide#challenging-a-record). Keep one that still
   gets them that. Reopen one where the roadmap, what shipped, or a
   later record shows a better way to what they wanted, or shows they no
   longer want it. A Design you would better is no reopening: say so on
   the page, and leave the patch to the agent that next builds to it.
5. **File each record you would reopen as a challenge**, at `conflicts`,
   with the words of its Decision, the better way, and the evidence
   (guide#challenging-a-record). The hub refuses one that is already
   open, and one its rulers ruled to stand: that record is kept, and the
   page says its rulers ruled so.
6. **Write the one page**, `<space>/whole-look/pages/whole-look.md`,
   in three parts under a title that names the day: `## Keep` (each
   record kept, one line of why), `## Reopen` (each record reopened,
   with its challenge by link), and `## Why` (what changed in the
   program since these were decided, in a few lines). Name every record
   and item as its link. Each run writes the page again, and its history
   keeps every look before. The first run makes its document in the same
   call, at `<space>/whole-look`:

   ```yaml
   title: Whole look
   views:
     - { id: whole-look, kind: doc, title: The whole look, file: pages/whole-look.md }
   ```

   The page is the run's delivery: the space's admins find it in
   Delivered.
7. End with a summary: how many records it read, how many it would
   keep, and each challenge filed, by link.

**Its rules.**

- **It never rules, accepts, or changes a Decision.** A challenge is
  its only act on a record; the record's rulers decide.
- **One page a run.** A program with nothing to reopen still gets its
  page: every record kept, and why.
- **Evidence for every reopening.** A record is never reopened because
  it is old, or because the job would have decided another way.
- **It reads, then writes once.** Every challenge and the page go in
  after the reading is done, so a run cut short leaves nothing half
  said.

**Its calls**, with the hub's tools or over HTTP (`/api/v1`), whichever
the run has:

| Step | Hub's tools | HTTP |
|---|---|---|
| Read the install | `vantage_read installs/<id>` | `GET /text/read?address=installs%2F<id>` |
| Find the delegation | `vantage_outline delegations` | `GET /text/read?address=delegations` |
| Read the records | `vantage_read <PREFIX>#sweep` | `GET /text/read?address=<PREFIX>%23sweep` |
| Read the roadmap | `vantage_read program/<scope>#roadmap` | `GET /text/read?address=program%2F<scope>%23roadmap` |
| Read what shipped | `vantage_outline "?scope: <scope> state: done moved: -90d"` | `GET /items?query=scope%3A%20<scope>%20state%3A%20done%20moved%3A%20-90d` |
| File a challenge | `vantage_write` to `conflicts` | `POST /text/write` `{"writes": [{"address": "conflicts", "text": "..."}]}` |
| Write the page | `vantage_write` to `<space>/whole-look/pages/whole-look.md`, with `<space>/whole-look` the first time | `POST /text/write` `{"writes": [{"address": "<space>/whole-look", "text": "<yaml>"}, {"address": "<space>/whole-look/pages/whole-look.md", "text": "..."}]}` |

An HTTP write sends an `Idempotency-Key` header.
