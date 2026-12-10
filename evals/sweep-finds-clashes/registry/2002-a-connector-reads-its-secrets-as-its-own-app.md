---
record: VAN-2002
id: adr:01M847JDECBAKK2VMC0GMQYHGV
url: https://hub.example.com/w/vantage/decisions/VAN-2002
title: A Connector Reads Its Secrets as Its Own App
status: accepted
category: 2
decided: 2026-11-19
updated: 2026-11-19
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-23T12:54:51.070Z
related:
  - VAN-4001
governs:
  - vantage/vantage box runner
---

## Context

| | |
|---|---|
| **Decision Date** | 2026-11-19 |
| **Decision Maker** | ada@example.com |
| **Last Updated** | 2026-11-19 |
| **Record Id** | 5075f8fc-996d-40f8-acd3-7364080f730b |

A connector names its secrets by reference (the Orrery `token`). A runner
of its own read them from its own environment, filled from a Kubernetes
secret. In the shared pool (ADR-4001) one environment serves every
connector, so any connector's settings could name any other's variable and
send it wherever its settings point.

## Decision

A secret a pool connector names is a Key Vault secret URL, read with a
token for the connector's own app. The pool reads no environment variable
for a connector. A runner of its own may still read its environment.

### Alternatives

- **Secrets in the hub's sealed store.** Rejected: the hub would hold a
  credential for every connector.
- **One environment per connector in the pool.** Rejected: it brings back a
  deployment change per connector.

### Audience

Anyone adding a connector kind that needs a secret, or granting a
connector's app its reads.

### Purpose

Settles where a connector's secret comes from once many connectors share
one runner.

### What this means for the code

`packages/connectors/src/secrets.ts` resolves a reference; the runner hands
every run the connector app as its `identity`, which a kind such as Azure
Resource Graph also reads with.

### Verification

`packages/connectors/src/secrets.test.ts`.

### Related

- ADR-4001: Connectors run in a shared pool.

## Consequences

Each connector app gets Key Vault Secrets User on its own secrets and
nothing more, so a connector can read only what was granted to it.
