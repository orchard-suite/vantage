## Decision records in a hub

Architecture decision records live in a hub beside the diagrams of the
systems they decide about. A registry is a numbered set of records held by
a workspace: an organization keeps one for decisions that apply across
programs, and each program keeps one in the workspace its diagrams live
in. A registry's prefix (`ORG`, `SHOP`) never changes and is unique in the
organization.

A record is cited three ways:

| Form | Where |
|---|---|
| `SHOP-2001` | everywhere: a box's `decisions`, a page, another registry's record |
| `ADR-2001` | only inside a record body, for a record in the same registry |
| `adr:01JD3K5Q9W8X2Y4Z6A7B8C9D0E` | the machine form, the record's ULID; it never changes |

Numbers are four digits. The first is the category from the registry's
scheme (by default 0 Governance, 1 Infrastructure, 2 Security, 3 Data, 4
Compute, 5 Development, 6 Operations); the last three run in order inside
the category. The next number follows the highest taken there. A number
is never reused while its record lives, nor after a move; only a record
discarded by its writer gives its number back.

A record holds a title, a status (Proposed, Accepted, Declined, Deprecated,
Superseded), the decision date, Last updated, its authors (who drafted
it), its owner (the one person whose authority it needs), the people who
decided (`deciders`: ask when you were not told; never guess),
Context, Decision, Consequences (benefits and costs), Alternatives
considered (each with why it was rejected), related records, an optional
position (the line it sets for its scope's standard, guide#standards),
and links to the boxes and views it governs. How a record stands against
another standard is said in its Context.

A record names every person (its authors, owner, and deciders) by an
address of theirs or the name the hub shows for them, and keeps each as
the address their account goes by, so a page shows one person by one
name. An address nobody holds yet is kept for the person who signs in
with it. A name that is nobody on the hub, or several people, is
refused, and the refusal names the people it may mean: write that
person's address, never a nickname.

A record is text at its citation. Its text form is a header of fields,
then its sections. A `title` is the rest of its line, colons and `#`
included, in a record and in an item alike; no quotes needed:

```markdown
---
title: Orders go through one API
status: accepted
category: 2
decided: 2026-11-01
authors: [avery@example.com]
owner: blake@example.com
deciders: [avery@example.com, Blake Example]
related: [SHOP-2002]
governs:
  - platform/shop box orders-api
---

## Context

## Decision

## Consequences

## Alternatives considered

### Shared database

Two writers drift.
```

A record you read also starts with `record:`, its citation, and `id:`, its
machine form (`adr:<ULID>`). Both are read-only: a write ignores them. The
`id` is what a record is known by outside the hub, for its whole life.
An accepted record also carries `accepted:`, kept by the hub: `by`, the
person whose write or ruling made it accepted, `via`, the agent that
wrote it for them, and `at`, when. A write ignores it too. It stays while
the record is deprecated or superseded, and goes when it is proposed or
declined again.

The record's outline also says who accepted it, the items that link it
(`items 2: SHOP-12 (doing), ...`), its history (`vantage_history`), and
how many comments are open on it. Its page shows the same: who accepted
it in its header, then its roadmap items, its history, and its comments
with their replies.

Relations have types. `related:` and `amends:` are lists of citations;
`inherits:` says how the record stands against the lines that reach its
scope (guide#standards); `supersedes:` and `superseded_by:` link a
replacement. The other record shows each one back as `amended_by:`,
`refined_by:`, `departed_by:`, or `superseded_by:`; only the record that
names the link changes it.

- Search first: `vantage_find` with `in: SHOP`, or `vantage_outline SHOP`
  for every record in a line each (`SHOP#3` for one category,
  `SHOP#accepted` for one status). One decision per record.
- Read one section: `vantage_read SHOP-2001#decision`. The record's
  outline lists its sections, what it governs, and what cites it.
- A refinement while the decision stands is a `vantage_patch`: one
  sentence swapped in place. Last updated moves to today in the hub's
  time zone; `minor: true`
  keeps it for a date or wording fix. The header is text too: swap
  `status: proposed` for `status: accepted`. Every revision is kept.
- A new record is a `vantage_write` to the registry (`SHOP`) with the text
  above. It takes the next number in its category, and the answer names
  it. `vantage_decision_next` says the number it would take.
- A reversal is `vantage_decision_supersede`: a new record that takes the
  next number and marks the old one Superseded by it. The old record keeps
  its body. A proposed successor marks nothing until it is accepted: the
  old record stands until then, and stays as it was if it is declined.
- A record belongs to the scope of its registry's workspace, and its
  `owner` is that scope's authority: a new record that names no owner
  takes the scope's steward (or the steward of the scope a steward
  names). `authors` defaults to you. Write `owner:` only when the
  authority is someone else; the author and the owner may differ.
- Who rules a record is its ruling policy (see Ruling policies below).
  With none, a proposed record with an owner waits on its owner alone,
  also before they have signed in; the owner may open it even where they
  cannot open its workspace. One with no owner waits on the people named
  in `deciders` who are on the hub (else its workspace's owner). It shows
  in their `@me` under Waits on you, with its link, and its text carries
  a read-only `waits_on:` naming its rulers, how many must accept, and
  who approved. A ruler accepts it or declines it with a note, on its page
  or with `POST /api/v1/decisions/<ref>/rule`. Tell your person it waits.
  A declined record keeps its body and number. Without `governs`, the new
  record governs what the old one did.
- To rule is to accept, decline, supersede, or deprecate a record, set the
  owner of a proposed one, or change an accepted record's Decision,
  Consequences, or position. The hub refuses each to anyone who does not
  rule the record, by any path: the rule act, a write that sets `status:`,
  a supersede, an import of ruled records. Write it `proposed` and say
  who it waits on. Writing a record `accepted` for your person records
  their decision, and works only where they rule it. An admin acting
  as a person, never through an agent, may write it ruled for its
  rulers; its history says `(by an admin, for ...)`.
- A change to an accepted record's Decision, Consequences, or position
  that you may not make alone waits as a proposed revision (VAN-3087):
  send the same `vantage_patch` or write with a `message` that says why.
  The answer says it waits, on whom, and gives the record's link. The
  record keeps its number, and the record in force, its line, and its
  editions stay as accepted until a ruler accepts it. Its text carries a
  read-only `revision:` block (who proposed it, through which agent,
  when, why, the fields it changes, `stale: true` once the record moved
  since, and a `diff` of `- ` and `+ ` lines), and its outline says the
  same. A record holds one revision at a time; you replace your own by
  writing again, and another writer's is refused until it is ruled.
- A revision changes content: the title, the sections, the links, the
  decision makers, and a position's `reach`, `topic`, `enforced_by`, and
  `checked_by`. A change to a position's `line`, `binding`, `binds`, or
  `locked`, or adding or taking away a position, is the rule itself and
  is refused: write a successor with `vantage_decision_supersede`. A
  status, an owner, or a supersede link in the same write is refused as
  any ruling is.
- Its rulers hear that it waits, and see the diff on its page and under
  Waits on you. One of them accepts it or declines it with a note: on
  its page, with `POST /api/v1/decisions/<ref>/rule`, or with
  `vantage_item` and the record as the item (`{"item": "SHOP-2001",
  "accept": true}`, or `"move": "declined"` with a `note`); an agent
  only where the ruling policy says `agents: true`. Accepting applies it
  in place as a new revision of the same record: Last updated moves and
  `accepted:` names the ruler who accepted it. A stale revision is
  refused; its proposer writes it again. A decline leaves the record as
  it was, and its history keeps the note.
- When the record that replaced it already exists, link the two with a
  patch of either header: `superseded_by: SHOP-2002` on the old record, or
  `supersedes: SHOP-2001` on its successor. The successor is in the same
  registry. The old record is Superseded with no successor named, or the
  same patch marks it: `status: superseded` with `superseded_by:`. The
  hub sets both ends and keeps a revision of each. A link once set never
  changes or comes off, and the refusal names the record it keeps.
- `vantage_decision_discard` takes back a record you wrote by mistake.
  It removes the record and frees its number, so the next record in its
  category takes it when it was the highest there. It works only while
  nothing points to the record: no document or other record cites it, no
  record names it in `related` or a supersede link, no item links it, no
  old citation of it still resolves, and every revision of it is yours.
  What it governs, its revisions, and its own citations go with it, and
  the audit log keeps its whole text. Anything that points to it makes it
  real: the discard is refused with the list of what points to it, and
  you retire the record instead, with `status: deprecated` or
  `vantage_decision_supersede`. Run `dryRun: true` first: it answers the
  same list, or that the record can be discarded.
- The record tools that are not text (`vantage_decision_supersede`,
  `vantage_decision_move`, `vantage_decision_discard`, `vantage_decision_import`,
  `vantage_decision_next`, `vantage_registries`) are called through
  `vantage_tool`.
- Link each record to what it governs with `governs`, one line each:
  `workspace/document box node-id` or `workspace/document view view-id`.
  The viewer shows a badge with the count on each governed box and lists
  the records in the box's panel.
- A box may also cite records in the YAML, and a page in its prose:

  ```yaml
  - name: Orders API
    type: api
    decisions: [SHOP-2001, ORG-0003]
  ```

  A save refuses a citation that names no record. Cite every record
  from the boxes and pages it is about: the hub indexes each citation, and
  the record's Cited by (on its page and in its outline) is built from
  them.
- `vantage_decision_move` renumbers a record (`number`), moves it to
  another category (`category`: it takes the next number there), or to
  another registry (`registry`). It keeps its `adr:<ULID>`, and its old
  citation stays an alias that still resolves; no other record ever takes
  that number. Every document and record that cites it is rewritten as a
  new version or revision by you, and an `ADR-NNNN` citation never changes
  meaning: a record that leaves its registry qualifies its own local
  citations. A source you cannot write keeps the old citation, which still
  works, and the answer lists it. Run `dryRun: true` first and read what
  it would rewrite and what it cannot. A save that cites an old number
  succeeds and names the citation to use now; switch to it.
- A move to a registry in another scope promotes the record, as when a
  rule a team drafted needs its department's or the organization's
  authority. It takes the new scope's steward as `owner`, or the person
  you name with `owner`. A proposed record moves at once and waits on its
  new owner. An accepted record stands where it is, with its line, and
  shows `promotion:` (read-only) until the new owner accepts the move on
  its page or under Waits on you; then it moves, its line binds from the
  new scope and every scope under it, and the owner is its accepter. A
  decline leaves it where it was. A record whose `inherits:` map is not
  empty is refused: take the map off, move it, and mark the lines again
  against the new scope's edition. A scope whose steward is no person
  (a team) needs `owner` on the move. A scope whose steward resolves to
  nobody (an organization with nobody named) takes a promotion only from
  an admin, who names the owner and keeps the people who decided in
  `deciders` (VAN-3100); anyone else is refused: ask an admin.
- An admin may act for an owner at any layer when the owner cannot or
  needs help: move or promote the record, set its owner, and accept or
  decline for them with `forOwner: true` on the ruling (a person's act,
  never an agent's). Every such act says in the record's history that an
  admin did it, and for whom.
- `vantage_decision_import` brings a repository's Markdown records in.
  On a machine with a disk give it `dir`, the folder that holds them; the
  files never pass through you. Each keeps its number, dates, status,
  decision makers, and supersede links; the answer lists every file with
  its new citation and link, and what it could not map. `dryRun: true`
  writes nothing.
- `vantage_registries` lists, creates, and renames registries and changes
  their category scheme.
- A record that replaces a name says so in `retires:`, one entry per
  name: `{ name: "people: true", use: "who: [people]" }`. The hub then
  finds the name, word for word, in older accepted records that still
  use it and do not name the retiring record.

### Conflicts between records

Two records that say things that cannot both hold are a conflict
(VAN-3072). The hub keeps them, compares them, and settles them; it reads
no meaning. Agents judge.

**Name what a record changes.** A registry's spine is the document
`spine` in its workspace. Its pages name the building blocks and seams:
each bullet that starts with a bold name (`- **Agents first.** ...`) and
each table row is a seam, and the records it cites sit on it. A new
record, or a change to what a record decides, touches the seams that cite
it or any record it cites. Each accepted record on those seams that the
write does not name in `amends`, `supersedes`, or `related` is handed
back, and the write is refused until it names those it changes. Add
`changes: none` to the header to say it changes none of the rest; it is
read for that write and never kept. A wording fix (`minor: true`) is not
checked. A clash you cannot settle by naming is a conflict.

**Say what it shakes.** A change to what a record decides, or its
acceptance, can move approved work that rests on it. The write is refused
until its header marks each such item you write, `touches: { SW-12:
holds }` or `reshape`, and it is read for that write and never kept
(guide#working-with-items).

**Stale references come on their own.** On every record write the hub's
`stale-reference` detector files an insight for each accepted record
that cites a superseded record in its prose, names a declined or
deprecated record in `related`, or still uses a name a later record
retired. It never flags the record that did the replacing, or a record
that names the old one on purpose in `supersedes`, `amends`, or
`related`; a card it no longer finds ends by itself on the next run. Its
body ends with `## Acts`, the two ways to end it: update the link (the
one `vantage_patch` edit, sent with `minor: true` so Last updated stays;
the insight ends by itself once the record no longer says it), or keep
it as is when the mention is history (move it to `dismissed` with a
note; it is not raised again until what the record says changes). A
person has the same two acts on the Desk and on the card's own
page, where the Desk shows a workspace's cards as one row that opens
them one by one.

**Sweep a registry as a fold.** `vantage_outline <PREFIX>#sweep` says how
many pages the hand-out holds, the open conflicts, and the pairs ruled not
a conflict, which are never raised again. `vantage_read <PREFIX>#sweep`
hands every accepted record, oldest first, each with its Decision (up to
what it means for the code) and the records it amends, is amended by,
supersedes, and names as related. Each page fits one read and ends with
the read that goes on (`<PREFIX>#sweep.2`). No grouping by seam, category,
or shared words keeps the two sides of every clash together, so read every
page before you compare, and keep it all in view. Then fold it one page
at a time, oldest first, one answer per page: for each record on the
page, which passage of an earlier one is no longer true once it holds?
Look through each lens: what an amendment changed that the amended
record still says; each "never", "only", "always", "every", or "first"
it breaks; what the system never sends, calls, or runs that it has the
system do; two orders, defaults, or counts for the same things; a rule
for all of something against an older special case it does not carve
out; and a name it replaces that an earlier record still uses. Write the
page's clashes out, check each against the code, and file them before
the next page. A name a record lists in its `retires`, and a citation of
a superseded record, are the `stale-reference` insight's, not a sweep's.

**File one** with a `vantage_write` to `conflicts`:

```markdown
---
records: [PAY-3001, PAY-3007]
passages:
  - record: PAY-3001
    quote: Every refund goes through the ledger.
  - record: PAY-3007
    quote: Small refunds are paid straight from the till.
pick:
  way: amend
  keep: PAY-3007
  amend: PAY-3001
  old: Every refund goes through the ledger.
  new: Every refund over the till limit goes through the ledger (PAY-3007).
  confidence: leaning
---

## Why

Why the passages cannot both hold.

## Evidence

What the code does today, and what cites each record.

## Pick

Why this way settles it.

## Against

The best case for another way.
```

- `records` names two or more records. Each `quote` is words its record
  says, as `vantage_read` shows them; the hub refuses a quote it cannot
  find.
- `pick.way` is one of three. `amend` keeps one record and swaps a
  passage of another: `old` is its exact words, once, in its Context,
  Decision, or Consequences, and `new` what it says instead. `blend` names
  in `by` a proposed record that supersedes one side (write it with
  `vantage_decision_supersede`); accepting it supersedes every side.
  `none` says they do not clash.
- `confidence` is `sure`, `leaning`, or `split`. `## Against` is never
  empty: give the best case for another way.
- A pair already open, or ruled not a conflict, is refused.

**Read and settle.** `vantage_outline conflicts` lists them, open first;
`vantage_read conflicts/<n>` reads one, with the people who rule it. An
open conflict shows under Waits on you for each person who rules every
one of its records, and its page on the hub compares the passages side
by side with the pick. Anyone who may author improves the pick with a
`vantage_patch` of its `pick:`, `## Pick`, `## Evidence`, or `## Against`.
A person who rules every one of its records settles it. Where the
ruling policy says `agents: true`, so does their agent in a session they
started, when they tell it to; a background run never settles. On its
page, with `POST
/api/v1/conflicts/<n>/rule`, or with a patch of its header adding
`ruling:` and `note:`:

- `accept` applies the pick in one act. Amend swaps the passage and names
  the record that stands in the changed record's `related`; blend accepts
  the blended record and marks every side superseded by it; none closes it.
- `none`, with a note, rules it not a conflict. That pair is never raised
  again.
- `decline`, with a note, keeps it open; an agent patches a better pick.

Each change a settlement makes to a record goes through that record's own
write and ruling, so whoever may not rule the record may not settle it.
Tell your person what waits on them, with its link.

### Ruling policies

Who rules records is a ruling policy, set on a layer and inherited down
the tree (VAN-2016). It is text at `policies`, read and changed with the
five verbs; a space's settings and the admin Governance page edit
the same thing.

```yaml
estate:
  needs: 1
kinds:
  program: {separate: true}     # every program's records
scopes:
  payments:                     # a scope by its id
    rulers: [team:payments-leads, steward]
    needs: 2
    escalate_days: 10
    lines: {rulers: [steward]}  # a record that sets a line in a standard
    locked: true                # every layer under it takes this policy
workspaces:
  side-project:                 # a team workspace by its slug
    rulers: [person:ana@example.com]
    agents: true
deputies:
  - {for: ana@example.com, deputy: ben@example.com, until: 2026-12-31}
```

- A record reads its registry's workspace, that workspace's owner scope
  and each scope above, the layer for the kind of its own scope, then
  `estate`. The nearest layer that sets a field wins, field by field. A
  `locked` layer holds for everything under it, and a write to a layer
  under it is refused. Where no layer names `rulers`, the default chain
  holds: the record's owner, else its decision makers, else the
  workspace's owner, else the admins.
- `rulers`: `person:<address>`, `team:<name>` (its members, read when they
  rule; a team may be an identity group), `steward` (of the workspace's
  owner scope), `owner` (the workspace's), `record-owner`, and `deciders`.
  A name the hub does not know is refused.
- `needs`: how many different rulers accept the same revision. Each accept
  is an approval until enough have; an edit to the proposal starts the
  count again, and one decline declines it. A write cannot accept such a
  record; it is ruled on.
- `separate`: whoever wrote a revision of the proposal does not rule on it.
- `agents`: an agent acting for a ruler may take the rule act, and a
  background run under a standing delegation whose policy lists `rule`.
  Without it, an agent only records its person's own decision by writing
  it, and a background run never rules. A delegation never stops an
  agent in a session from writing its person's decision accepted.
- `escalate_days`: after a proposal waits this long, the rulers of the
  layer above may rule on it too.
- `deputies`: a ruler names someone who rules in their place until a day;
  the history says it was for them. Each person names their own, an admin
  anyone's; an agent never does.
- An admin sets any layer; a scope's steward that scope; a workspace's
  owner that workspace. An agent in a session writes what its person may;
  a background run under a standing delegation changes no policy. Every save
  answers who gains and who loses the right to rule, one line per
  workspace, and `PUT /api/v1/policies` with `dryRun: true` answers that
  and saves nothing. Each change keeps an audit entry with what it was
  before.
- `governance` (admins) is the same picture for reading: who rules each
  workspace's records now, every layer and its lock, proposals waiting
  oldest first, recent changes, and findings: rulers who resolve to
  nobody, a team with no members, a disabled ruler or deputy, agents that
  rule, one ruler who may accept their own proposals, a proposal waiting
  past its time. Outline it, then read the section you need.
