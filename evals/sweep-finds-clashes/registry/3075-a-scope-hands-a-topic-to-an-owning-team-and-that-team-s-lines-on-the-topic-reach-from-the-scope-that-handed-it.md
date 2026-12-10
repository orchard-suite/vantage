---
record: VAN-3075
id: adr:01M8PN0ZRXAQKV3VKTYZ4ZBSAV
url: https://hub.example.com/w/vantage/decisions/VAN-3075
title: A scope hands a topic to an owning team, and that team's lines on the topic reach from the scope that handed it
status: accepted
category: 3
decided: 2026-11-30
updated: 2026-11-30
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-30T16:36:19.861Z
related:
  - VAN-3017
  - VAN-3018
  - VAN-3019
  - VAN-3020
  - VAN-3021
governs:
  - vantage/vantage box decisions
  - vantage/vantage box hub
amended_by:
  - VAN-3091
  - VAN-3092
---

## Context

A line belongs to the scope of its registry's workspace and reaches that scope and the scopes below it (VAN-3018). That ties a team's authority to where the team sits in the tree. A platform team sits on its own department, yet the platform rules it writes are meant for the whole company: how every workload deploys, how secrets are kept, how logs are shipped. Today such a line either reaches only the team's department, or the team must keep its records in a workspace that sits at the top of the tree, which puts its own ways of working (how it plans, how it reviews) on everyone. Facets (VAN-3019) do not fit either: a facet reaches scopes that carry a tag, not a whole subtree, and it says nothing about who may set the rule.

Authority over an area is something a scope grants, so the grant belongs in the tree, beside the steward and the facets. A second team, such as security, will later need the same for its own area, and that must not need a new design.

## Decision

- **A scope hands a topic to an owner.** A topic is an area of authority in the estate's own words, such as platform, security, or data. A scope's entry in the tree names the topics it delegates: `topics: { platform: { owner: <scope>, steward: <person> } }`, or `{ workspace: <slug>, steward: <person> }` to hand it to one workspace. A topic handed to a scope is held by every workspace that scope or a scope below it owns. The steward is who rules for the topic; with none named, the delegating scope's steward does. The topics live in the same tree text for both sources: a tree kept in the hub states them, and a tree read from the catalog maps them from one field of the scope's entry, named by `catalog.topics`.
- **A line names its topic.** A position may carry `topic: <name>`. The topic is not the line's area: an area is a category of one registry's numbering, and one team's records hold platform rules and team practice in the same categories, while a topic is a name the whole tree shares. Areas still group the lines of an edition.
- **A topic line reaches from the scope that handed the topic.** When the line's workspace holds its topic at a scope, the line belongs to that scope: it is in that scope's edition and, unless `below: false`, every edition below, and its facets reach as before. A workspace that holds the topic at several scopes reaches from each. When the workspace's own scope is outside every such subtree, the line stays at its own scope too. A line with no topic, or whose topic its workspace no longer holds, reaches only its workspace's own scope, as before; its edition says the topic is not held.
- **The hub refuses a line that claims a topic its workspace does not hold.** A record write whose position names a topic the tree hands its workspace nowhere is refused, and the answer says where the topic is held and by whom.
- **Everything that follows a line follows its reach.** A topic line's own scope, for exceptions, conflicts, and checks, is the scope that handed the topic. Its exceptions are granted by the topic's steward. A conflict goes, as before, to the steward of the nearest scope at or above both lines' scopes; when both lines carry the same topic held at that scope, the topic's steward rules, and a clash between lines of different topics goes to the delegating scope's steward through the conflict flow VAN-3019 set. The check for a newly accepted line is filed in the delegating scope's edition. With the steward gate on, a topic line waits in the delegating scope's pending edition, for that scope's steward or an admin to publish.
- **The outlines say who holds what, and why a line is there.** The tree's outline names each scope's topics with their owner and steward; a workspace's outline names the topics it holds and where; each line of an edition names its topic and the scope it reaches from (`topic platform from acme, held by platform-engineering`); a scope's read lists the topics it hands out. Each line pushed to the catalog carries its topic.

The work is VANR-126.

## Consequences

### Benefits

- A team writes estate-wide rules on its topic from its own workspace, and its own ways of working stay on its own scope.
- A second owning team is one more entry under `topics:`, with no change to the model.
- Who may set a rule for an area is written in the tree, beside the steward, so it is read, outlined, and audited like the rest of the tree.

### Costs

- A line no longer always belongs to its workspace's scope; every reader of `from` must take it as the scope a line reaches from.
- A catalog that keeps the tree must add a field for the delegations.
- An author tags each line that is meant to reach widely; a missing tag keeps the line on the team's own scope until it is added.

## Alternatives considered

### The team's workspace sits at the top of the tree

No model change, but the team's own practices then bind everyone, and the tree no longer says where the team sits.

### A position names the scope it reaches

Any author could aim a line at any scope, and the hub would need a second rule to say who may. The grant in the tree is that rule.

### The topic is the record's category

Categories are numbering schemes per registry, and a team's categories mix its platform rules with its own practice. Mapping categories to topics would make each registry keep a second list that must agree with the tree.

### A facet on every scope

A facet reaches scopes that carry a tag and grants no authority; tagging every scope of a company to reach it all is a list that drifts.
