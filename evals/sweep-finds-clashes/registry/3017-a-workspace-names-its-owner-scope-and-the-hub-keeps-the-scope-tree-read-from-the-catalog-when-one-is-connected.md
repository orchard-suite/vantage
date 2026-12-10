---
record: VAN-3017
id: adr:01M8F1HW4NB7WJKZWCMRWYWFC6
url: https://hub.example.com/w/vantage/decisions/VAN-3017
title: A workspace names its owner scope, and the hub keeps the scope tree, read from the catalog when one is connected
status: accepted
category: 3
decided: 2026-11-27
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-27T17:41:20.655Z
related:
  - ORC-4008
  - VAN-3001
governs:
  - vantage/vantage box connector-kinds
  - vantage/vantage box hub
---

## Context

A rule binds part of an organization: everyone, one department, one team, one program. Workspaces have no parent today, so nothing can say which records a program inherits from the department above it. Organizations also differ: one has divisions and departments, another has only teams, and a household has none of them. The suite already decided that an estate's unit of ownership is a scope, named by its record in the catalog, and that empty means the whole estate (ORC-1003).

## Decision

- **A scope is an owner in the organization's tree.** It has one parent, a kind (the estate's own word: organization, division, department, team, program), a steward (the owner the catalog names for it), and facets (the tags that let rules from elsewhere reach it, such as "moves money"). A facet is at most 100 characters, on a scope and in a line's reach alike, which holds a role prefix and a 40 character catalog key; a catalog facet past that is kept aside, logged, and named in the tree's outline, never kept where no line can name it.
- **A workspace names one owner scope, and may name the program it serves.** The owner is where the workspace sits in the organization's tree: its registry, its documents, and its standard belong to that scope, and the owner's chain gives it every line that reaches the owner. The program is a second axis, not a second parent: the program's own lines (its registry's positions, and lines aimed at the program scope itself) and its profile bind every workspace that serves it, whatever that workspace's owner, but the program's ancestors in the tree add nothing through it. The tree's text names the link under `workspaces:` as `slug: { owner: <scope>, program: <scope> }`, and the plain `slug: <scope>` still names an owner alone; the workspace's outline shows the program and its profile beside the owner's. So a program whose parts have different owners keeps them apart: its infrastructure, owned by a platform team, and its software, owned by a development team, each take their own department's standard and share the program's own lines. A line from the program that clashes with a line from the owner's chain is a conflict for both stewards (VAN-3019). A workspace with no scope belongs to the whole estate, so a small estate changes nothing.
- **The tree comes from the catalog when one is connected.** The existing catalog connector reads the organization's core kinds, their parents, owners, and facets into the hub, and the hub refuses edits to that copy. With no catalog, an author keeps the tree in the hub. Which source an estate uses is a setting.
- **The hub never invents levels.** Scope kinds and how deep the tree goes are the estate's data. The hub only follows parents.
- **A scope carries its profile.** The estate names, in a setting, which fields of a scope's catalog entry are its profile (for example its description, mission, and north star). The read copy keeps them beside the tree, and the workspace that names the scope shows them. Profile fields are optional: a scope states them when they apply, and a scope that leaves one empty shows its nearest ancestor's, marked as inherited. The description is the exception: it says what that one scope is, so it is never inherited, and a scope without its own shows none. Nothing requires them. The fields themselves are the catalog's: the estate adds them to its own kinds, and Vantage never keeps a second copy to edit. With no catalog, the profile fields are kept on the hub's own scopes. The setting is `profile:` in the tree's text, a list of field names (`description` by default), and each value is text. One scope reads at its own address, `scopes/<id>`: its place in the tree, its steward, facets, and workspaces, then one section per profile field, where a field it leaves empty, save the description, shows its nearest ancestor's value and names that scope. The workspace's outline and its page show the same profile. The address is read-only: a field changes in the tree or in the catalog.
- **A scope may hand a topic to an owner** (VAN-3075). Beside its steward and facets, a scope's entry names the topics it delegates, `topics: { platform: { owner: <scope>, steward: <person> } }` or `{ workspace: <slug>, steward: <person> }`, and a tree read from the catalog maps them from the field `catalog.topics` names. A topic handed to a scope is held by every workspace that scope or a scope below it owns. The grant gives authority, not a second parent: the workspace still sits where its owner is, and only its lines on that topic reach from the scope that handed it.
- **One owner per scope.** A thing that two departments care about has one owning parent. Where they own different parts of one program, each part is its own workspace with its own owner, serving the same program. Other departments reach a thing they do not own by facet (VAN-3019), never by a second parent.

This is Vantage's part of ORCR-72: the optional owner on each thing it holds. A token narrowed to scopes stays that item's own work.

## Consequences

### Benefits

- Inheritance has a tree to follow, shaped by each organization, not by Vantage.
- The organization's structure has one owner, the catalog, and Vantage cannot drift from it.

### Costs

- A schema change: a scope table, a scope on each workspace, and the connector's new reads.
- An estate with no catalog must keep its tree by hand in the hub.

## Alternatives considered

### Workspaces nest inside workspaces

That copies the organization's tree into Vantage, where it drifts from the catalog, and it ties a document's home to an org chart that changes.

### A program's parts all take the program's parent

A program's parts are often owned by different teams: a platform team runs its infrastructure and a development team writes its software. One parent for the whole program puts one team's parts under the other department's standard, and a facet on the program reaches every part of it, so it cannot keep them apart either.

### A program has several parents

Each extra parent is a link someone forgets on the next program, and ranking parents brings back hidden precedence. Facets reach the same programs from the rules themselves.
