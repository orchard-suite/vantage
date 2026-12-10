---
record: VAN-3102
id: adr:01M8W369DF4B8PPX0DHSD4YY0S
url: https://hub.example.com/w/vantage/decisions/VAN-3102
title: Who Acted Is What the Credential Proves
status: accepted
category: 3
decided: 2026-12-02
updated: 2026-12-02
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-02T19:20:05.803Z
related:
  - VAN-2009
  - VAN-3027
  - VAN-3007
amends:
  - VAN-3006
governs:
  - vantage/vantage box event-fold
  - vantage/vantage box tracking
---

## Context

Every item event records who made it: a person, an agent, an app, or the
hub. The hub called a write a person's whenever it could not prove an
agent made it. A script, a service, or an agent holding a plain key with
no agent behind it was counted as a person.

On one hub this made an import of about 330 tickets and their history,
over a thousand events written in fourteen minutes, read as a person's
own work. The admin Overview, shipped credit, and the Floor's news all
read that label. Truth in the data is the first requirement: a count of
what people did must hold only what people did.

The import verb already knew each of those writes was an import. The
credential already said each came from a key and not a sign-in. The
label threw both facts away. Every write still commits in one place
(VAN-3007); only the label it records changes.

## Decision

Who acted is what the credential proves, never a guess.

- **person**: a person's own sign-in, in the browser, or through another
  app's named client.
- **agent**: a token or grant that names an agent, or the MCP door
  (VAN-2009).
- **token**: a key with no agent behind it, or an issuer bearer from no
  named client. A script holds one as easily as a person, so it is never
  counted as a person.
- **import**: a write the import verb makes (VAN-3027), and a call the
  importer marks as part of the import, such as a ticket's files. The
  history it brings already happened; the caller only ran it.
- **app**: a connector or a module. **system**: the hub itself.

Every event keeps the id of the key it came through, so any act traces
to one key.

A wrong label on past events may be fixed once, by a migration that
relabels only events whose own fields prove the new label, and writes one
audit entry per organization with the counts. Only the actor label
changes; what an event set, its time, and its order never do. This
amends VAN-3006 for the actor label alone, by the owner's ruling.

### What this means for the code

- `actorOf` in `packages/hub/src/tracking/write.ts` derives the kind from
  the principal; the import verb and the import header mark an import.
- `item_events.token_id` holds the key; the change feed shows it.
- Migration `0097_actor_truth.sql` relabels the past: events an import's
  marks prove (a created event that carries `imported`, a note or
  tracked change that carries `said` on such an item, the came-from link
  written with it, a file sent with an import key) become `import`; a
  person's write through the API or CLI with no agent and no client
  becomes `token`.
- Readers that meant "a person or the person behind a key" read both
  kinds; the admin Overview counts each kind apart.

## Consequences

### Benefits

- A count of what people did holds only what people did.
- Imports and scripts are visible as what they are, and each traces to
  its key.
- The fix of the past needs no guess: every relabel rests on a field the
  event already holds.

### Costs

- A person who works by hand through a plain key is counted as a token.
  Giving their client an agent or a sign-in makes them a person again.
- Writes an import made with no mark of their own (its link pass) can
  only be relabeled as token, not as import.
- The append-only rule now has one exception, which a later fix must
  also justify with proof and an audit entry.

## Alternatives considered

### Keep the guess and fix only the Overview

Rejected: shipped credit, news, and every other reader would still carry
the wrong label.

### Append correction events and leave old events untouched

Rejected by the owner: every reader that counts actors would have to fold
corrections forever, a permanent cost for a one-time fix.

### Relabel by a time window around the import

Rejected: a window is a guess, and a person's real work inside it would
be relabeled.
