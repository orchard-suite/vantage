---
name: decide
description: "Write, change, supersede, or migrate decision records (ADRs) in Vantage, or sweep them for clashes. Use when a decision on how a system is built or run is made, changed, or reversed."
---

# Decide

A decision record says what was decided, why, and what it costs. In Vantage
it lives in a registry beside the diagrams it governs, and a box shows the
records that govern it. Read `guide#decision-records-in-a-hub` once per
session: it has the record's text form. A record is text at its citation
(`SHOP-2001`), read and changed with the five verbs; the record tools that
are not text are called through `vantage_tool`.

## 1. Read the estate's settings

Read the file named by `VANTAGE_DECISIONS_CONFIG`, else
`~/.config/vantage/decisions.yaml`. Where it has a rule, it wins over this
skill. It names:

- `categories`: the scheme a new registry gets, digit to name.
- `timezone`: the zone for dates you send.

With no file, use the defaults: categories 0 Governance, 1 Infrastructure,
2 Security, 3 Data, 4 Compute, 5 Development, 6 Operations; dates in the
local zone of the machine. A fictional example ships beside this skill as
`decisions.example.yaml`.

The file names no registries. Which registry owns a decision is the hub's
answer (step 2), and a copy kept anywhere else goes stale.

## 2. Pick the registry

- **Organization**: the decision applies across programs, or is department
  policy.
- **Program**: the decision is unique to one program. Use that program's
  registry, in the program's own space, where its diagrams live. A
  program with no space gets one first (`vantage_workspaces`), and a
  registry that sits elsewhere moves there with `vantage_move`.
- **Personal**: the decision is about the person alone: how their own
  agents treat them, their own delegation jobs and projects ("talk to me in
  short sentences"). Use the registry in their personal space (`~`);
  create one there when it has none (VAN-0008).

**Ask when the scope is not plain.** A person who leads a team or a
department decides mostly for it, and now and then for themselves. When
they may write records in more than one scope and the conversation does
not settle which, ask before you write: "Is this for yourself, or for
<scope>?", naming the scopes that fit. File to a program, team, or
department only when you are sure the decision is for it.

Before shaping a program's decision, read what is in flight there: the
session hook names each claimed item and the records it follows
(VAN-5023). A new record that touches the same ground names those
records in `related`, or changes them in place.

A decision is written once, in the registry of the narrowest scope it is
true for, and it stays there unless it needs a higher scope's authority:
then it is promoted (step 7), never copied. When a program's decision
must bind every program, write it in the organization registry and relate
the two records.

Read the layers from the hub, never from a copy, in one or two outlines.
A space's outline opens with its profile: its level, its audience,
its scope and the program it serves, then its registries. Outline the
space the decision is about; when you do not know which,
`vantage_outline scopes` names each scope's spaces. The registry of
the space whose owner or program is the narrowest scope the decision
is true for owns it. A repository you are working in names its registry in `vantage.yaml`
(`decisions`), and its hub and space come from the pointer (`sh
"${CLAUDE_PLUGIN_ROOT}/scripts/pointer.sh"`: `vantage.yaml`, else the
estate's `repos.yaml`). When it is not plain, ask, with the choices and
a one-line reason each. A space with no registry gets one with
`vantage_registries` (`action: create`), with the estate's categories,
before you write to it.

**Check the level.** A record goes only into a space at its level or
higher (`level:` in the profile: general, internal, restricted). A
record that must name a credential, a person's data, a security finding,
or a contract's terms belongs in a restricted space; when the
registry's space is lower, ask, and never write it there.

## 3. Search before you write

Call `vantage_find` with the decision's key words and `in:` the registry,
and read the section that matters of what comes back
(`vantage_read SHOP-2001#decision`). Read a whole record only when you
will rewrite most of it.

Search before anything else, even before you ask who decided: the
question is better with what the registry already holds. Then say what
you found: the record that already makes this decision, or that none
does, naming the related records and why they do not.

- **A decision changes in place unless its direction is abandoned
  outright, a 180 (VAN-3087).** Sharper, narrower, wider, a new tool, a
  new host, a part reversed while the rest stands: each is a
  `vantage_patch` to the record itself, under its own number, with its
  person's new words added to `said:`. Never write a new record that
  supersedes it for less. Last updated moves. Send
  `minor: true` only for a date or wording fix.
- The decision stands and you found a better way to carry it out:
  change its **Design** with `vantage_patch` and a `message` that says
  why the new way is better. That needs no ruling. Leave the Decision
  and `said:` as they are.
- You found a better way than the **Decision** itself: what its person
  decided no longer gets what they wanted. Never change it, and never
  work around it. **Challenge** it (step 6): the passage, the better
  way, and the evidence. Work to the record as it stands while its
  rulers decide.
- The decision stands, but you may not change it alone (its policy
  names other rulers, or, in a background run, your delegation does not
  let you rule): send the
  same patch with a `message` that says why. The hub keeps it as a
  **proposed revision** under the same number, and its rulers accept it
  in place or decline it. Tell your person it waits, with its link. A
  change to a position's line waits the same way.
- The direction is abandoned outright, a 180: **supersede** it with
  `vantage_decision_supersede`, and quote in `reverses:` the words of
  the old Decision the new record abandons. The hub refuses a successor
  with no `reverses:`, and one whose Decision mostly restates the old
  one: that is the old record changed. The old record keeps its body.
  When the record that replaced it already exists, patch the old
  record's header instead: `status: superseded`, `superseded_by:
  SHOP-2002`, and `reverses:`.
- The thing it governs is gone and nothing takes its place:
  **deprecate** it. A record superseded by one that never took its place
  is deprecated the same way, and the hub takes the link off. One that
  still holds, superseded by mistake, is set back to `status: accepted`,
  and the link comes off the same way.
- Two records hold one decision (one amends or restates the other):
  **fold** the newer into the older with `vantage_decision_fold`, a dry
  run first. The folded record's number becomes an alias of the one
  that stays and is never used again; every record, document, and item
  that named it now names the one that stays, which keeps both records'
  `said:`. A successor folded into the record it superseded gives it its
  body and status. Then patch the one that stays so its Decision reads as
  one decision that holds what both decided.
- Nothing covers it: **create** it with a `vantage_write` to the registry
  (`SHOP`), in the record's text form. It takes the next number in its
  category; `vantage_decision_next` shows which.

Where `vantage_checkout` is among your tools, several records at once are easier as files:
`vantage_checkout` the registry, edit or add files under
`decisions/<REGISTRY>/`, and `vantage_sync`.

One decision per record. Decisions made together that can change apart get
a record each.

## 4. Write it

- **Decision makers**: the real people who decide it, by name, in
  `deciders`. A decision already made ("we decided") names the people
  who made it, and only the conversation says who they are: never your
  own person, the owner of the thing, or the deciders of an older
  record in their place. A proposed record nobody has decided yet waits
  on its deciders, so name the person who holds the choice, never your
  own person by reflex: for a choice about one thing (a program, a
  workload), its owner in the catalog. If you do not know who decided,
  or who decides, ask before you write anything: after the search of
  step 3, and with the outline of the record you would write (its
  sections, category, and the boxes it governs). Never guess, and never
  put a role or a team where a name belongs.
- **The ask** (VAN-0024): a proposed record carries `ask`, what it asks
  the person it waits on, and the hub refuses your proposal without it.
  The whole question in everyday words, with an example from their world
  and then the question; two to four choices, each a `label` and a
  `line` that says what it does and what it costs; `decides: true` on
  the choice accepting the record decides; `pick: true` and `because` on
  yours. The shape and an example are at `guide#asking-for-a-ruling`.
  When you change a proposed record's Decision, send its ask again.
- **A fact is not a record.** A value about one thing, such as how
  critical a workload is or what data it holds, goes on that thing in
  the catalog, where its owner confirms it. Write a record only for a
  choice that departs from the standard for it.
- **A batch**: records drafted together, such as one per program from
  one template, each name the same `batch:` (a short name for the
  set). Their decider rules them on one page, ticking rows, and each is
  still its own record.
- **Authors and owner**: leave both out. The hub names the person you
  act for as author, and gives the record its scope's steward as
  `owner`, the one person whose approval accepts it. Write `owner:` only
  when your person told you the authority is someone else; never ask
  for it and never suggest a name. An owner never stands in for the
  decision makers.
- **Category**: the digit whose name fits the decision's domain.
- **Dates**: the decision date, and Last updated as `updatedOn`, both as
  the local date (`YYYY-MM-DD`) in the estate's zone.
- **Title**: the decision's first line, said short, in one sentence a
  person brand new to the program understands at once: real names, an example in place of an
  inside word, no key or code (`guide#writing-a-title`). The hub refuses
  a title with a key, code, or an inside word, and says the fix.
- **Formal, not the chat.** A record is a formal document about the
  decision. Every part gives the decision's own reasons in the terms of
  the systems and the organization: what it protects, records, costs,
  or stays consistent with. What your person told you to help you word
  it (who holds which role or access, who has or chose not to use their
  own account or credential, who said what, how they feel) is personal
  context and often security detail: it goes in no part of the record,
  not `said:`, and not a history `message`. Write the reason it stands
  for in the record's terms, or leave it out.
- **Context**: why a decision was needed. The forces and the facts.
- **Decision**: only what your person decided, as they meant it, in
  clean words of your own (`guide#a-records-two-parts`). It alone binds. A short ruling makes a
  short Decision: two lines said, two lines written. Put in it no
  number, name, default, order, or mechanism they did not say, however
  sure you are that it follows.
- **Said**: `said:` in the header, a list of the words of your person
  that state the decision: what they decided, as they said it, or the
  choice they picked as you put it to them. Never write words they did
  not say. Quote only the decision. Leave out their asking you to record
  it and where it goes, their reasons and feelings, and a plan for one
  piece of work (a backfill, a schedule, how long it takes). Only the
  people who decided it read `said:`, so never copy their words into any
  other part: write the Context, Design, and the item in your own words.
  The hub refuses eight of their words in a row anywhere else.
  The hub refuses an accepted Decision of yours with no `said:`, or with
  a figure `said:` does not state; on a record already accepted, such a
  change waits as a revision its person accepts (VAN-3087). A change that only carries in the
  Decision of a record that was in force (an old amendment written into
  the record it changed) names it in `carries:` instead, and owes no new
  words (VAN-0015).
- **Design**: under `## Design`, everything you worked out to make the
  Decision work: the mechanism, the names, the numbers, the order of the
  work. It is yours, it binds nobody, and a later agent that finds a
  better way changes it with a reason. When you are not sure which part
  a sentence belongs in, it is Design.
- **Consequences**: `### Benefits` and `### Costs`. Both, always.
- **Alternatives considered**: every option not taken, each with why it was
  rejected.
- **Related**: records this one leans on, as `SHOP-2001`, or `ADR-2001` for
  one in the same registry. A record whose text says `unproven:` has a
  Design nobody has run. Build on its Decision alone; a record that needs
  its Design stays `proposed` until work proves it.
- **What it rests on**: `rests_on:` in the header, one line for each
  reason the decision is right (`guide#claims-and-what-they-rest-on`): a
  quote or a measurement with its source, or an assumption by name. You
  write these; never ask your person for them. Name the part you rest on
  (`SHOP-2001#decision`), so the hub can say when a reason moved. Read
  `breaks/SHOP-2001` before you change or retire a record.
- **Governs**: the boxes and views it decides about, one line each:
  `workspace/document box node-id`. Find ids in the document's outline.
  Every record that governs a system links to its boxes.
- **Position**: when the record sets a rule its scope's people, agents,
  or systems must follow, give it a `position:` (the rule in one line, a
  binding word, who it binds; `guide#standards`). Build the line from
  the Decision alone, never from the Design. The hub builds the
  scope's standard from these and publishes it at once. A one-off choice
  has none. Say how it stands against another standard in its Context.
- **Domain or house**: when the space holds a topic (its outline
  names `holds topics`), ask the person whether the line binds everyone
  in that domain, across the organization, or only their own team. Name
  `topic:` in the position only for the first: a domain line binds every
  scope under the one that handed the domain out. Leave it out for the
  team's own practice, a house line. The record's outline says its reach
  in words (`reach if accepted`) while it is proposed; read it back to the
  person before it is accepted (`guide#topics`).
- **Inherits**: read `standard/<scope>` for the record's own scope, and
  mark each line there it touches in `inherits:` as `builds`, `refines`
  (a stricter line of its own), or `departs`, with the edition you read
  (`checkout@4`). A record that departs stays `proposed` until the line's
  steward grants an exception. Two lines that cannot both hold are a
  conflict: write it to `conflicts` (`guide#standards`).
- **What it changes**: a record never amends another. A change to what
  another record says is a patch to that record (the hub refuses
  `amends:`); a 180 is a supersede; a record it only touches goes in
  `related:`. Where the registry keeps a spine, the write's answer hands
  you the accepted records on the record's seams that it does not name.
  Read each one's Decision. Patch the ones it changes, and owe nothing
  for the rest. A clash you cannot settle by naming goes to `conflicts` (step 6, below). A record that replaces a name
  says so in `retires:` (`guide#decision-records-in-a-hub`).
- **What it shakes.** A change to what a record decides, or its
  acceptance, can make work that rests on it wrong: approved work, and
  planned work when an accepted record supersedes the record it rests
  on. Your read of the record ends with those items, each with its
  link, and the read that lists every one (`?rests-on: SHOP-2001 state:
  open`). A write that marks none saves, and that work goes stale until
  you answer for it. Read each one's card and body before you write. Mark each in the header of
  the write that changes the record, the first time:
  `touches: { SW-12: holds }` when it still holds, or `reshape` to send
  it back to be shaped. Tell your person what you
  marked, each item as its link.
- **What it holds.** A proposed record holds the open work that rests on
  what it would change until it is ruled, and the write's answer lists
  it (guide#a-decision-holds-its-ground). Read each; one that stands
  however it is ruled leaves the hold with the item tool's `holds`
  action, naming the record.
- **Cite it where it applies.** Add the record to the `decisions:` list of
  each box it is about, and cite it in the pages that explain those parts
  (`[[decision:SHOP-2001]]`). The hub indexes these citations: they are
  the record's Cited by, and they are what a later move rewrites. A
  record nothing cites is one nobody finds.

Fill every section. Plain words, short sentences. No em dashes or en
dashes. Never name a person anywhere but the decision makers.

## 5. File the work it owes

Work your person told you to build, or agreed to, is built in this
conversation. A new feature gets its item first, linked to the record,
and your commits name it; the hub keeps the rest of its books (VAN-3193).
Work that waits goes on a roadmap, in the same pass as the record. In a conversation your person opened, their word to build a feature is their word to file its item, and you file it (guide#what-work-needs-an-item); file, promote, or split any other work item only when they tell you to. When you work by yourself (a run that was handed its work, a building job, a background run, a delegation), the hub refuses it, so write a note on the item you serve or one proposal (VAN-3201). Without your person's
word, the one item of step 3 is one proposal to `<space>/work/proposals`
(guide#delegations-and-proposals).

1. **Ask what it owes.** Something to build, change, take out, or play,
   now or later. A record that only writes down what already stands owes
   nothing; say so in your answer. What this conversation builds now
   goes in the work type, never the roadmap, when it is a feature
   (`guide#what-work-needs-an-item`).
2. **Find the roadmap.** The program's `vantage.yaml` names its types:
   `roadmap` (epics, such as `SHOPR`) and `work` (parts of them, such
   as `SHOPW`). Where it names neither, the estate's settings or the
   program's own records say where its work is tracked; file it there.
3. **Find or file one item.** `vantage_find` both types for the work
   first, and widen an item that covers it rather than add a second.
   With none, file one item on the roadmap type for the whole of what
   the decision owes: a `vantage_write` to the type, with what done
   looks like, written as `guide#writing-an-item` and
   `guide#writing-a-title` say. File no parts
   under it: its parts are shaped when someone takes it up.
4. **Link both ways.** Link the item to the record
   (`vantage_item`, `link: {rel: decision}`), and the boxes it adds,
   changes, or retires. Name the item in the record's text, where it
   says what the decision means for the code. While the record is
   proposed, link an item that must not start before its ruling
   `waits-on` the record too (guide#waiting-on-a-record); never file a
   task that asks its ruler to rule it. When the item must be done after
   another item, link it `waits-on` that item in the same pass, with
   why: what comes first lives on the hub, never only in what you tell
   your person (VAN-3218).

## 6. Find and file conflicts

Records that say things that cannot both hold are a conflict
(`guide#conflicts-between-records`). You find them two ways: when a write
hands you the records on its seams, and when you sweep a registry. The
hub judges nothing; you do. A clash you are sure of settles when you
file it, and a person settles the rest (VAN-3190).

**Sweep a registry** when your person asks, or when a program agent's
delegation job says to:

1. `vantage_outline <PREFIX>#sweep`: how many pages the order holds,
   the open conflicts, and the pairs ruled not a conflict. Never file
   one of those pairs again.
2. Read the order one page per call, oldest first: `vantage_read
   <PREFIX>#sweep`, then `<PREFIX>#sweep.2` and on. The order is every
   accepted record, each with what it decides and the records it names;
   each page ends with its step and the read that goes on. Fold each
   page in the answer right after you read it: one turn per page, never
   the whole registry in one answer, because a page at a time finds what
   one long look skips. Keep every page in view; never boil it down to
   notes, because a clash hides in one sentence. For each record on the
   page, which passage of an earlier record, on this page or any before
   it, is no longer true once it holds? It changes, narrows, widens,
   renames, retires, or reorders it, or adds a case the earlier passage
   says cannot exist.
3. Look through every lens:
   - **Changes in place.** A record it changed: do the older one's own
     words still say what the change replaced?
   - **Absolute words.** A "never", "only", "no", "nothing", "always",
     "every", "first", "by default" that another record breaks.
   - **What the system does itself.** A record that says what never
     leaves the system, never calls out, never runs on its own, or
     never reads meaning into a value: does another make it send, call,
     run, or act on that meaning?
   - **Orders, defaults, and counts.** Two records that give the same
     things a different order ("X first, then Y"), default, or number.
   - **Rules and special cases.** A rule for all of something ("a write
     names its version") against an older special case of it ("a patch
     needs none") that the rule does not carve out, and the reverse.
   - **Definitions.** A record that says one thing is not another ("a
     list is not a data set"), against a record that uses it as that
     other thing.
   - **Names.** A name, type, field, or kind one record replaces or
     retires: every other record that still uses it.
   A newer record that names the older one, even one that says "this
   replaces that", is still a clash while the older record's own words
   say the old thing: an agent that reads only the older record is sent
   the wrong way. Never drop a candidate because the newer record
   already knows. A passage that several records break is one clash:
   find every record that breaks it, never only the first, and name
   them all in one conflict, so its amend makes the passage true
   against each.
4. Write the page's candidates out in your reply, one line each: the
   records and their passages. A comparison you only run in your head
   finds half of what it finds on the page. Keep only real clashes,
   passages that cannot all be true today, and file the page's clashes
   (below) before the next read. A page with none says so in one line.
5. After the last page, cast five nets with `vantage_find` over the
   registry (`in: <PREFIX>`, `regex: true`). A net finds the passages a
   fold misses because the clash is plain only from the older side.
   Read every line a net returns, and follow each with the find it
   names. A hit answers its sentence whole, wrapped lines joined: judge
   it on every word, because the one that makes the clash is often the
   last.
   - orders: `\bfirst\b[^.]*\bthen\b`. Two lines that name the same
     things in another order clash, even when they belong to two
     features: whoever builds reads one "first" and the program can
     build only one thing first.
   - replaced names: `replaced by|replaces|is retired|retires|renamed|no longer|instead of`.
     A line that replaces a thing an earlier record it names still
     says ("X (PAY-3001) is replaced by Y") is a clash with that
     record: read it, and file it while its words still say X. For
     each other old name, find it: every record that still uses it.
   - definitions: `\b(is|are) not an? \w+`. For "A is not B", find
     the place B goes (what a B feeds, such as a slide or a report)
     and read each line that puts A, or what holds A, there.
   - meaning the system never reads: `depends on what|never understood|never reads|no rule`.
     Find the thing named: every record that makes a rule of it.
   - special cases: `\bneeds? no\b|\bexcept\b`. Each line carves
     something out; a record that sets a rule for all of that thing
     with no such carve-out clashes with it.
   Each hit is a clash, and all of one passage's are one conflict.
   Compare what the nets return with what you filed, and file the rest.
   Last, list every candidate you dropped, one line each with why.
   "The newer record names it", "two features", and "minor" are no
   reason: file each one dropped for them.
6. Before you file a page's clashes, check each against the code: what
   does the code do now, and what cites each record (`vantage_outline
   <ref>`). Drop one the code settles. With no code to read, file it on
   the records' words and say so in its evidence.
7. A citation of a record a later one superseded, and a name a later
   record lists in its `retires`, are not yours to file: the hub's
   `stale-reference` insight carries their fix. A name a later record
   replaces in its prose, with no `retires`, is yours: no code sees it.

**File each clash** you kept, every one, never a sample, with
`vantage_write` to `conflicts`, many in one call, in the text form of
`guide#conflicts-between-records`:

- `passages`: the exact words of each record, as `vantage_read` shows
  them.
- `pick`: the way you would settle it. `amend` keeps the record the code
  and the newer decision follow and swaps the other's passage (`old`, its
  exact words; `new`, what it should say, naming the kept record).
  `blend` names a proposed record you wrote with
  `vantage_decision_supersede` that says both. `none` when they only
  seem to clash.
- `confidence`: `sure`, `leaning`, or `split`. With `sure` or `leaning`
  on an `amend` or a `none`, the hub settles it at once, with no
  person's yes, and its rulers may undo it: so be honest. Say `split` when the code
  and the records point different ways.
- `## Against`: the best case for another way, never empty.

**Challenge one record** when you see a better way than its Decision
(`guide#challenging-a-record`). Read its open challenges first: its text
lists them as `challenges:`. Then `vantage_write` to `conflicts` with
the one record:

- `passages`: the words of its Decision you challenge, exactly, every
  passage the better way changes.
- `pick`: the whole better way, in one challenge. `amend` with `old`
  (the passage) and `new` (what it should say); for several passages,
  `changes:`, a list of `old` and `new` pairs. Or `blend` with `by`, a
  proposed record you wrote with `vantage_decision_supersede`, when the
  better way replaces the record. Never one challenge for each
  sentence: its rulers would rule once for each.
- `## Why`: what its person wanted, and why the record no longer gets
  it. `## Evidence`: what you saw, never what you suppose. `## Against`:
  the best case for the record as it stands.

Keep working to the record while the challenge waits; stop only when the
work would be thrown away, and then ask on the item. Tell your person
what you challenged, as links. Words its rulers ruled to stand are not
challenged again: the hub refuses with their ruling, and you work to the
record. A record that was replaced is not challenged, and the challenges
it had close by themselves: never ask your person to close one.

**A clash you were sure of is settled already.** The write's answer says
so. Tell your person what changed, in a line, with the conflict's link;
only they undo it, on its page.

**Settle one that waits only when your person tells you to.** A split
pick, a blend, a challenge, and a declined pick wait. Settling one is a ruling:
a person who rules every record accepts the pick, rules it not a
conflict, or declines it, on the conflict's page. Where the ruling
policy says `agents: true`, you settle it for them in their session, with
a patch of its header adding `ruling:` (and `note:`); never on your own,
and never in a background run. When the settlement changes what a record
decides, `note:` is what your person said, in their words. When they
rule on every open challenge to one record, add `all: true` beside
`ruling:` and rule once. When they decline, read their note and patch a
better pick. A ruling is never a step: the hub refuses a step that
names a conflict, and hands you its link to give your person. Tell your person what the hub settled and what waits, each conflict as its link.

## 7. Refactor

Renumber a record, move it to another category, or move it to another
registry, when a registry is cleaned up or reorganized, or when a
decision needs a higher scope's authority. A move to a registry in
another scope promotes it: it takes that scope's steward as owner (or the
`owner` you name). A proposed record moves at once and waits on the new
owner; an accepted one stays put, its line in force, until the new owner
accepts the move. Clear its `inherits:` map first. The record keeps
its id; its old citation stays an alias that resolves, and the number is
never handed out again.

1. **Read what cites it.** The record's outline ends with cited by:
   every document (with its boxes and pages) and record that cites it,
   and a count of places you cannot open.
2. **Dry run.** Call `vantage_decision_move` with the record, the target
   (a `number`, a `category` for the next number there, a `registry`, or
   a mix), and `dryRun: true`. Read the new citation, what it would rewrite, and
   what it cannot.
3. **Move** with the same arguments and a `message` saying why. Every
   citation it can write is rewritten to the new citation, as a version or
   revision by you.
4. **Read the report.** For each place it could not rewrite, tell its
   owner the new citation. The old one keeps working until they change it.
   Repoint links outside the hub (repositories, docs) the same way.

To reorganize many records at once (a category redefined, a registry
split), draft one plan instead of many moves: `vantage_move` with `plan`
(each step a record and its `number`, `category`, or `registry`; a
document and its `to`, `slug`, or `folder`) and `dryRun: true`. Give the report to
your person, or apply it yourself if they granted their agents
`reorganize` once: a plan applies as one act that rewrites every
source once and keeps its inverse, so `vantage_move` with `undo: <id>`
puts it all back. A move to another scope is a promotion and goes alone
through `vantage_decision_move`.

## 8. Migrate a repository

Move a repository's in-repo records into its program's registry, in one
commit.

1. **Find them.** At each project root (the repository root, and every
   `projects/*/`), look in `docs/decisions/`, `docs/adr/`, `adr/`,
   `docs/architecture/decisions/`, `records/adr/`, and `projects/*/adr/`.
2. **Pick the registry**: the one the repository's `vantage.yaml` names, or
   the registry of the space its pointer maps it to, by that
   space's profile (step 2); ask when neither does. A monorepo with projects for several programs maps
   each project root on its own.
3. **Dry run.** Call `vantage_decision_import` with `dir`, the absolute
   path of the folder, and `dryRun: true`. The tool reads the files;
   never read them yourself to send their text. Read what it could not map. Where a record names no
   decision makers, or names a role or a team there, ask who decided
   before you import, and set the names after it, or report it.
4. **Import** with the same `dir`. Each record keeps its number, dates,
   status, decision makers, and supersede links, and every word the
   author wrote: lead text and a status note go into Context, Related
   prose and References keep their own headings. The answer lists each
   file with its new citation and link.
5. **Repoint links.** Search the repository for links to each moved file
   (by path, relative path, and file name) and replace them with the
   record's link from the answer. Repoint `AGENTS.md`, `README.md`, docs,
   and code comments alike.
6. **Remove the folder entirely.** Leave nothing in it: no README, no
   pointer file. A folder left behind keeps the repository flagged.
7. **Point to the registry** in `vantage.yaml` at the repository root:
   add `decisions: <PREFIX>`, or write the file with that line when there
   is none. The hub and space stay where the pointer already finds
   them; when nothing maps them, add the repository to the estate's
   `repos.yaml` the way `vantage-onboard` does, never to a `vantage.yaml`
   other estates read. `AGENTS.md` names the pointer and never restates a
   record.
8. **Commit** steps 5 to 7 together, as one commit, with the repository's
   own commit rules.
9. **Report** what moved (file to citation), what was already there, what
   was skipped, and everything the import could not map.

## Rules

- Words that reached a record by mistake (personal context, a secret,
  a name) leave it and its history: `vantage_patch` them out with a
  `message` that does not repeat them, then `vantage_strike`
  each passage exactly as `vantage_history` shows it, in its lines, its
  earlier revisions, and `said:`. Those who rule the record strike
  anything; you strike words your own revisions alone wrote.
- Discard a record only when you wrote it by mistake and nothing points
  to it yet: `vantage_decision_discard` with `dryRun: true`, then without.
  It removes the record and frees its number. It is refused once a
  document or record cites it, a record names it in related or a
  supersede link, an item links it, an old citation of it resolves, or
  anyone else has changed it. Then it is real.
- A real record is never deleted and its number is never reused, not
  even after a move or a fold. To retire a decision that was made, set
  its status to `deprecated`; to reverse it outright, supersede it; to
  join a record that restates another, fold it.
- Who rules a record is its registry's ruling policy, which the hub
  holds (`vantage_outline policies`; a record's `waits_on:` names its
  rulers). Where your person rules it and decided it with you, write it
  `accepted` at once, in a session whatever delegation you hold: that
  records their decision, and a later change of mind changes it in place.
  A change of mind is ruled where it is made: put the change to them in
  plain words with your pick, then patch the record with their words in
  `said:` and `touches`, or, for a 180 only, supersede it with
  `reverses:`. Never write it proposed and
  send them to the hub to rule it again.
  Write only what your person decided in the conversation; never a
  decision they did not make. Where they do not rule it, or
  the policy needs more than one ruler, write it `proposed` and tell your
  person who it waits on, with its link. Only where the policy says
  `agents: true` do you take the rule act yourself: accept, decline,
  supersede, or deprecate as your person decides, and settle a clash by
  superseding. The hub refuses anything else and says who rules. A
  proposed successor supersedes the old record only once it is accepted.
- Discuss a record on the record: `vantage_comment` with `record:` (and
  `reply_to:` to answer a comment), through `vantage_tool`. Read what
  people said with `vantage_comments` and `record:` before you change it.
- Read a record before you change it, and change only what the decision
  changed.
- Cite records as `SHOP-2001` in diagrams and pages: a box's `decisions:`
  list, `[[decision:SHOP-2001]]` in prose.
