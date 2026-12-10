---
record: VAN-2007
id: adr:01M847JDET9AB51JBS40NRTKEV
url: https://hub.example.com/w/vantage/decisions/VAN-2007
title: A GitHub Connector Signs In as a GitHub App, One Repository per Token
status: accepted
category: 2
decided: 2026-11-22
updated: 2026-11-22
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-23T12:54:51.070Z
related:
  - VAN-2002
  - VAN-3013
governs:
  - vantage/vantage box git-connector
---

## Context

| | |
|---|---|
| **Decision Date** | 2026-11-22 |
| **Decision Maker** | ada@example.com |
| **Last Updated** | 2026-11-22 |
| **Record Id** | ed6200cf-95c4-484d-8bd7-3e90040d6582 |

The `git` connector reads a repository's commits and diffs. It took only a
stored token. GitHub's fine-grained tokens are made by a person in the web
interface, last up to a year or never expire, and cover one owner each, so
an estate with repositories under two owners kept two long-lived tokens
that nobody could rotate on a schedule. The `github` connector could
already read as an app installation, but only with a fixed installation id
and with every permission the installation holds.

The platform standard (2026.1122.1851) gives every git and gh call a
one-hour token that reaches one repository
(`every-git-and-gh-call-gets-a-one-hour-token-scoped-to-one-re`). A
long-lived token departs from it.

## Decision

Both kinds take the same sign-in settings: `token` (a secret reference),
or `app` with the app's `id`, its `privateKey` as a secret reference, and
an optional `installation`. Never both.

As an app, each run signs a ten-minute JWT with the key. For each
repository it finds the installation on that repository's owner (once per
owner per run), unless `installation` names it, and mints an installation
token for that one repository with only the permissions the kind reads
with: `git` asks for contents and metadata, `github` for issues, pull
requests, and metadata. The token lasts an hour and is never stored.

`token` stays for an estate that has only a stored token.

### Alternatives

- **One token per run for the whole installation.** Rejected: it reaches
  every repository the installation covers, where one repository is
  enough.
- **An installation per connector, always named.** Rejected: one app
  installed on two owners would need a setting per owner, and the lookup
  is one call.
- **Drop `token`.** Rejected: a forge or an estate without an app would
  lose the kinds.

### Audience

Anyone setting up a `git` or `github` connector on a hub, or adding a
connector kind that reads GitHub.

### Purpose

Settles how a connector that reads GitHub gets its credential, so no hub
holds a long-lived GitHub token.

### What this means for the code

`packages/connectors/src/connectors/github/app.ts` holds the settings and
the signer; `git.ts` and `github.ts` name the permissions they ask for.
The hub's connector kinds list carries the settings as JSON Schema.

### Verification

`packages/connectors/src/connectors/github/app.test.ts`, and the app tests
in `git.test.ts` and `github.test.ts`.

### Related

- ADR-2002: A connector reads its secrets as its own app.
- ADR-3013: Evidence ties docs to code, and staleness is read, not stored.

## Consequences

- No GitHub credential on the hub needs rotating by hand. A leaked minted
  token reads one repository for at most an hour.
- The app's private key is the one secret, held in the vault and read by
  the connector's app as any other secret is (ADR-2002).
- Adding a repository is installing the app on it and saving a connector.
- A run costs one lookup per owner and one mint per repository, against
  GitHub's app rate limit.
- An installation that lacks a permission a kind asks for refuses the
  mint, and the run stops with that status.
