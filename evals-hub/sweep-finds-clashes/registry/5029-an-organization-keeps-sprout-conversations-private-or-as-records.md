---
record: VAN-5029
id: adr:01M94J3VTBDK5W4M3DDKW435E7
url: https://hub.example.com/w/vantage/decisions/VAN-5029
title: An organization keeps Sprout conversations private or as records
status: accepted
category: 5
decided: 2026-12-05
updated: 2026-12-05
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-06T02:14:50.438Z
related:
  - ORC-0063
  - ORC-0066
  - VAN-5025
amends:
  - VAN-5027
---

## Context

VAN-5027 point 3 says a conversation is the person's own. Nobody else reads it, admins included. The person deletes one at any time, and an admin sets how long the hub keeps them.

That is right for a household. A company has duties it cannot meet that way. It must be able to freeze records when a legal matter starts, keep them for a least time, and let a compliance officer search them. Today a delete is final, an admin may set the time kept to one day, and nothing says who looked at what. The bought assistant Sprout stands in for keeps prompts and answers under the company's own retention and holds.

## Decision

1. **An organization keeps conversations in one of two modes.** An admin sets it for the whole hub. A new hub starts private.
2. **Private is VAN-5027 point 3 as it stands.** Nobody else reads a conversation, and a delete is final.
3. **Records adds three things, and only these.**
   - **A floor on the time kept.** The organization sets the shortest time a conversation is kept. A person's delete takes it out of their list at once. The hub keeps it until the floor has passed.
   - **A legal hold.** An admin puts a person, or a span of time, on hold. Nothing under a hold is deleted until the hold is lifted.
   - **A compliance reader.** A named role, which an admin does not hold by being an admin, may search and read conversations. Every look is logged: who, which conversation, when, and why. The log is kept as long as the conversations are.
4. **In records mode a conversation is still the person's in daily use.** No admin, owner, or teammate reads it. Only the compliance reader does, and only on the log.
5. **People are told.** Sprout's own page says which mode the hub is in, in plain words.
6. **A change of mode looks forward.** A conversation written while the hub was private is never opened to a compliance reader by a later change to records.
7. **What Sprout read is part of the record.** A kept conversation holds each tool call and what it named, so a reader can tell what an answer rested on.

### What this means for the code

- `packages/hub/src/sprout`: the mode, the floor, holds, a delete that hides before it removes, the reader's role, and the log of looks.
- The web app: the mode on Sprout's page, and the admin's settings.
- Work: the item this record links.

## Consequences

### Benefits

- A company can use Sprout and still meet a legal hold and a retention rule.
- A household keeps the stronger promise it has today.
- Every look at another person's conversation leaves a line.

### Costs

- In records mode a person's delete is not final, and they must be told so.
- The hub holds more text for longer, some of it read from mail and files.
- A new role, and a log that must itself be kept safe.

## Alternatives considered

### Private for everyone

As VAN-5027 says. Rejected: a company that must freeze and search its records could not use Sprout.

### Records for everyone

Rejected: a household has no such duty, and it would lose a promise it relies on.

### Let admins read in records mode

Rejected: a compliance duty needs one named role and a log, not every admin.
