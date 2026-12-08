---
record: VAN-2011
id: adr:01M8HP8MXZPCYPJG3GTW2ZYCX9
url: https://hub.example.com/w/vantage/decisions/VAN-2011
title: A hub holds one AI credential for all its people, and Vantage meters each person's use
status: accepted
category: 2
decided: 2026-11-28
updated: 2026-11-28
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T18:21:47.313Z
related:
  - VAN-2009
  - VAN-2002
amended_by:
  - ORC-0063
---

## Context

Vantage will carry a chat panel where a person talks to an agent beside the page they are on (VANR-52). The agent needs a model provider and a credential to call it. An estate may reach its models through a public provider with one subscription, or through a company AI gateway where API management hands out subscription keys and bills each key. The estate still has to know what AI in Vantage costs, and who used it.

## Decision

Each Vantage deployment holds one AI credential for the whole hub, set once by an admin as a secret reference, with the provider, its endpoint, and its model. Every person's chat uses that one credential. On a gateway, Vantage gets one subscription key of its own, so the gateway bills all of Vantage's use to Vantage.

Vantage meters use itself. Every chat turn records the person who asked, the model, the tokens in and out, and the cost. An admin reads each person's use by month and exports it as CSV. The provider sits behind an interface, like a connector, so an estate picks its provider by setting and no code names an estate.

## Consequences

### Benefits

- One key to issue, rotate, and revoke per deployment. A rotating subscription token is read from its secret at use, so rotation needs no restart.
- The gateway's bill for the key is the total cost of Vantage AI; the hub's report splits it by person.
- A person needs no key and no setup to start a chat.

### Costs

- The gateway cannot attribute use to a person; only Vantage's own report can. The report must be right, and its totals should match the gateway's bill.
- One person can spend the whole deployment's quota. A per-person monthly limit, if one is needed, is Vantage's to enforce.
- The chat agent always acts for the signed-in person (VAN-2009), so a shared credential never widens what a person can see or change.

## Alternatives considered

### Each person's own gateway key

Vantage would look up each signed-in person's API management subscription key and call the gateway with it, so the gateway bills each person. Rejected: Vantage would need rights to read every employee's key, keys are issued per person outside Vantage's control, and a person without one could not chat. The same split by person comes from Vantage's own metering with far less to run.

### Bring your own subscription

Each person pastes their own key or signs in to their own provider account. Rejected: it adds setup to every person, and the estate loses one place to see and cap what Vantage AI costs.
