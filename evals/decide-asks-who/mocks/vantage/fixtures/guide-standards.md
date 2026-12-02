## Standards

A scope's standard is built from its records, never written by hand. A
record that sets a rule for its scope carries a `position:` in its header;
a one-off choice carries none.

```yaml
position:
  line: Every secret lives in the vault.   # the rule, at most 200 characters
  binding: must                            # from the estate's list: must, should, may
  binds: [people, agents]                  # from the estate's list: people, agents, systems
  locked: true                             # optional: no departures
  reach: { below: false, facets: [moves-money], paths: [infra/] }  # optional
  topic: platform                          # optional: reaches from the scope that hands this topic to the workspace
  enforced_by: [policy:deny-public-keys]   # optional: what enforces it
  checked_by: [secrets.vault-only]         # optional: the judge's rules, pack.rule
```

- The line belongs to the scope of its registry's workspace, or to the
  whole estate when the workspace names none. A line with a `topic` its
  workspace holds belongs to the scope that handed the topic (see Topics).
  Only an accepted record in a team workspace brings its line in.
- It reaches its own scope and, unless `below: false`, every scope below.
  `facets` reach every scope elsewhere in the tree that carries one.
- `vantage_read standard/<scope>` reads the scope's newest edition: a
  header (its name, `owner` (the scope above it, or a workspace's owner
  where a program binds it too), `program` when one does, `steward`,
  edition, hash, what it built on), then `## Profile` with a `###` part
  for each profile field the estate names (an inherited one says where
  from) and `## Program profile` for a program, then one `##` section per
  area (the record's category), a line each with its record and how it
  got here (`own`, `from payments < acme`, `by facet moves-money from
  finance`), then `## Packs`, `## Procedures` (the pages that cite its
  lines), and what changed. `standard/estate` is the whole estate's.
  `standard/<scope>#security` reads one area; `standard/<scope>@3` reads
  edition 3. Hold the version you read and send it as `held`: an edition
  that has not changed answers one line.
- On a laptop, read it from disk. In a repository its estate maps to a
  hub and workspace, the session starts with one line: how many lines
  bind the work, and the path of the copy in the cache
  (`~/.cache/vantage/standards/<hub>/<workspace>/standard/<scope>.md`).
  Read that file with your own tools. Its header ends with `held` (the
  version it holds) and `fetched` (when the hub last said it is current).
  Before a step that writes (a commit, a record, an apply), send
  `vantage_read standard/<scope>` with `held` set to that version: one
  line while it is current, the new edition when it is not. When the hub
  does not answer, the session line and the read both say how long ago
  the copy was fetched: treat it as stale. The gate checks every change
  against the current edition, so a stale copy costs a redo, never a
  breach. `vantage_checkout standard/<scope>` writes the same copy into
  any folder; it is never sent back.
- `vantage_outline standard` lists every scope's edition and any that
  wait or were refused; `vantage_outline standard/<scope>` lists its areas
  and its editions.
- Every write that changes what reaches a scope publishes its next
  edition at once. The machine gate refuses an edition whose binding word
  or binds are off the estate's lists, whose `checked_by` names a pack
  that does not reach the scope, that adopts a pack twice, or that holds a
  withheld word; the outline says why, and the last edition stays in
  force. Fix the record or the settings and the next write publishes.
- The settings are YAML at `standard`: `bindings`, `binds`,
  `steward_gate`, and `withhold` are an admin's; `packs.<scope>` (or
  `packs.estate`) is that scope's steward's. A pack is a pin the judge
  installs, never its body:

  ```yaml
  packs:
    acme:
      - pack: secrets
        version: 1.0.0
        hash: sha256:<64 hex>
        origin: starter      # a judge's built-in set, adopted; estate for the estate's own
        parameters: { days: 30 }
        on: true
      - pack: azure-policy
        origin: source       # a pack a judge's source brings each pass
        source: azure_policy # the name of that source in the judge's settings
        on: true
  ```

  A `source` pin has no version, hash, or parameters: the source makes
  the pack from another engine's rules each pass. A line's `checked_by`
  may name it or its rules, such as `azure-policy.azure.<definition>`.

- With `steward_gate: true`, a scope's own change waits as a pending
  edition; the outline names it. A scope whose steward resolves to
  nobody, and `standard/estate`, always hold their own changes that way,
  and only an admin publishes them (VAN-3100). Read it at `standard/<scope>@<n>`, and the
  scope's steward or an admin publishes it with
  `vantage_standard_publish` (through `vantage_tool`). A change from
  above publishes at once.
- `standard/<scope>` is never written: change the record's position, or
  the packs at `standard`.

### Inherited lines, departures, and conflicts

Every line that reaches a scope applies at once: its own, every ancestor's,
and every line whose facets it carries. No chain outranks another, so a
local line never overrides a wider one.

- A record says how it stands against each inherited line it touches, with
  the edition that binds its workspace (its owner's, or
  `<owner>+<program>` when it serves a program; its outline says which):

  ```yaml
  inherits:
    - { line: ORG-2001, stance: builds, edition: checkout@4 }   # built to it
    - { line: FIN-3001, stance: refines, edition: checkout@4 }  # a stricter line of its own
    - { line: PAY-3001, stance: departs, edition: checkout@4 }  # needs an exception
  ```

  The line must be in that edition. A refinement carries a position whose
  binding word is at least as strict (no later in `bindings`); a weaker
  one is a departure. Both lines stay in force.
- A record that departs may be proposed. It is accepted only with an
  exception in force from that line's steward (see Exceptions below);
  until then the hub refuses the acceptance and says so. The machine gate refuses an edition whose
  line departs with no exception.
- Two lines that reach one scope and cannot both hold are a conflict;
  any other records that clash are a conflict between records
  (guide#conflicts-between-records). Flag
  it with a `vantage_write` to `conflicts`:

  ```markdown
  ---
  lines: [PAY-3001, FIN-3001]
  scope: payments
  ---

  A weekly settlement cannot be reconciled daily.
  ```

  The hub names the nearest scope at or above both lines' own scopes and
  its steward; for two lines of one topic handed out there, the topic's
  steward. In an `<owner>+<program>` edition, a clash between a line
  that came through the program and one that came through the owner goes
  to the steward of each line's own scope, and either rules. `vantage_outline conflicts` lists them, open first;
  `vantage_read conflicts/<n>` reads one. That steward or an admin rules
  with a `vantage_patch` of its header: add `ruling:` (`change`, `narrow`,
  or `exception`, with `exception:` naming it) and `note:`. A ruled
  conflict closes; nothing else of a conflict changes.
- Until the ruling, the setting `clash` at `standard` decides: `hold` (the
  default) keeps both lines, and a record of that scope or below that
  marks either line waits as proposed; `stricter` holds the line with the
  earlier binding word; `ranked` holds the line whose own scope or an
  ancestor of it comes first in `ranked:`. A line held back reads `held
  back by conflicts/<n>`, and the edition lists its open conflicts under
  `## Conflicts`.
- The hub files the checking when `checks:` at `standard` names a kind
  (built on `work-item`): an item for each record whose `inherits` marks a
  line its scope's new edition changed or took out, one for each line
  newly accepted, to check against the lines that reach the same scopes
  and facets, and one for each conflict, held by its steward. Take them
  from the queue; close one when the line holds, or flag a conflict.

### Who reads a standard

Every signed-in person reads a scope's domain lines (those that reach by a
topic) and the estate's own lines. House lines, packs, procedure pages, and
the reason, safeguard, and things of an exception read only to the scope's
members (its groups and the groups below, the authors of its workspaces,
its steward and the stewards above), org readers, and admins. A reader
outside the scope gets the rest, with a line that says what is withheld;
an exception on a line they cannot read answers as no such exception. The
web, the API, and these tools answer the same.

- **A department's home** (VAN-3093). `homes:` in `scopes` names the kinds
  of scope that get a home workspace. An admin binds one the scope owns
  with `home: <slug>` under the scope, or the hub makes one for a scope
  that has none (Make its home on the Governance screen, or `POST
  /api/v1/governance/domains/homes`). Its people reach it from the tree
  as any workspace's do. `scopes/<id>` names its `home` and `front`.
- **The front page**, `/scopes/<scope>` (`GET /api/v1/scopes/<scope>/front`),
  opens to every signed-in person: the domains the scope holds with their
  lines, its people, its programs, and the names of its workspaces, and
  nothing else. Its work, documents, and house lines keep the workspace's
  level and grants.
- **The standards library**, `/standards` (`GET /api/v1/library/standards`
  and `/standards/<scope>`), lists every scope; for one, each line that
  binds it, why (its own, inherited, or by a domain), and every scope it
  reaches, under the same rule as every other read. `vantage_outline
  standard` is its text form.

### Exceptions

An exception lets a line bend in one place, for a while, with a reason and
a safeguard. Only the line's steward grants it: the steward of the line's
own scope, or the topic's steward for a line that reaches by its topic.

- Ask with a `vantage_write` to `exceptions`:

  ```markdown
  ---
  line: PAY-3001
  rules: [payments.vault-only]   # optional: the rules it bends, each from the line's checked_by; none bends them all
  covers:
    scope: checkout        # where it stands, and every scope below; owner+program or estate too
    records: [CHK-2003]    # optional: the departing records it lets stand; none is any record there
    things: [cloud:/accounts/acme/vaults/build]   # optional: what an engine exempts
  safeguard: What stands in for the line while the exception holds.
  ends: 2027-03-31         # the last day it is in force
  ---

  Why the line cannot hold here, for now.
  ```

  The answer names who grants it: the steward of the line's own scope.
  With `checks:` set, the hub files them an item.
- A line can be checked by several rules. Name the ones the exception
  bends in `rules`, each exactly as the line's `checked_by` lists it; the
  hub refuses any other. With no `rules`, it bends every rule that checks
  the line. If the line later drops a rule an exception names, the hub
  keeps the name, shows it under `stale_rules` and in the list, bends it
  nowhere, and files the steward an item to set it right.
- The steward grants with a `vantage_patch` of its header, `state: granted`,
  or refuses or withdraws it with `state: revoked`. They renew it by moving
  `ends` later. `vantage_read exceptions/<n>` shows its `steward:` line, who
  asked, who granted it, and its lasting `id` (`exception:<ULID>`).
- The rules are `exceptions` at `standard`, per kind of the line's scope
  (`rules.<kind>`, or `rules.default`): `longest_days` (365), `renews`
  (true), `separate` (true: the one who grants did not ask), `grantors`
  (people, or `scope:<id>` stewards, who may grant beside the steward).
  A locked line takes one only from the steward of `locked_by`; with none
  named, it takes no exception.
- Who rules on a proposed record is its ruling policy at `policies`
  (Ruling policies, under Decision records in a hub), not a setting here.
- In force means granted and not past its end. Then a record that departs
  from the line in that scope may be accepted, the edition carries it
  under `## Exceptions`, and each line says how many bend it. At the start
  of the day after `ends`, the hub ends it, files its steward an item to
  renew it or let the line hold, and files a re-check for each record
  that departed under it. A revoke does the same.
- `vantage_outline exceptions` lists them, newest first, with how many
  are in force on each line. Bring in another store's (a waiver file, a
  policy engine's exemptions, a catalog list) with
  `vantage_exceptions_import` through `vantage_tool`: read the store, then
  send one entry per exception, with `rules` when the store says which
  rules it bends. One with an owner, a reason, and an end arrives
  granted; one without arrives `incomplete`, for its steward. An entry
  seen before is skipped, but takes the `rules` it names.
- The code that deploys policy reads `GET /api/v1/exceptions?inForce=true`:
  each with its id, the line with its `enforcedBy` and `checkedBy`, its
  `rules` (empty is every rule in `checkedBy`) and `staleRules`, the
  covered things, and its end. Write an engine's exemption from one, with
  the same end, named by its id; a judge counts no exemption without one.
