---
record: VAN-3114
id: adr:01M914AKE5KS4B7YT4Q99BCPA7
url: https://hub.example.com/w/vantage/decisions/VAN-3114
title: A person's grant at the runtime rides on their own visit, and a job's switch asks no one anything
status: accepted
category: 3
decided: 2026-12-04
updated: 2026-12-04
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-04T18:16:07.872Z
related:
  - GRF-5013
  - VAN-2009
amends:
  - VAN-3106
---

## Context

VAN-3106 lets each person turn their own personal job on, and lets an admin turn it on for anyone. A personal job that acts as its person needs the runtime to hold a grant from the sign-in provider for that person. Until now the hub sent whoever flipped the switch through the runtime's consent page.

Running it in a work estate on 2026-12-04 showed the faults GRF-5013 names: an admin's switch passed the admin and never the person, the page sat behind the runtime's own front door, and people were sent to a tool they do not know. GRF-5013 moved the pass to the person's own visit to the hub. This record is the hub's side of it.

## Decision

- **A switch is plain.** Turning a personal job on or off, by its person, their agent, or an admin, sends nobody anywhere and returns no page to pass. The consent hop on the switch, its seal, and its return route are removed.
- **The hub keeps one flag per person: whether the runtime holds their grant.** It is held, not held, or not known. The hub asks the runtime (`GET /v1/people/{person}/pass` beside its events address, with the same bearer token) when a job first needs the answer: when a personal job that acts as its person is turned on for them, and before each such job fires. A runtime that does not answer leaves the flag not known, and nothing changes for that person.
- **The visit passes.** When a signed-in person loads a hub page in their own browser and their flag says not held, the hub sends that page to the runtime's pass (`<pages>/api/consent?silent=1&person=<their address>&return=<the same page>`) and takes it back on the same page. `graft=granted` on the return sets the flag to held. A page load reads only the flag, never the runtime.
- **Once per sign-in session, never a loop.** The hub marks the browser when it sends it, so whatever comes back, or nothing, that browser is not sent again until it is closed. An agent, a token, an API call, and an admin viewing as someone are never sent.
- **A job with no grant waits and says so.** A fire for a person whose grant the runtime does not hold is held back with the reason, and the job's card says it starts after that person's next visit to the hub, so a help desk sees why. The next fire after the visit runs.

### What this means for the code

- `packages/hub/src/jobs/grant.ts`: the flag, the ask, and the waiting reason. `packages/hub/src/jobs/fire.ts` holds a fire on it; `install-write.ts` loses the consent hop.
- `packages/hub/src/web/visit-pass.ts`: the page-load check and the return.
- `packages/hub/src/web/jobs.ts`: the waiting line on a personal job.
- Work: VANR-277.

## Consequences

### Benefits

- Nobody approves anything, and nobody is sent to the runtime by a switch. An admin can turn a job on for anyone.
- A page load costs nothing more than the flag it already reads with the person.
- A hub beside a runtime that does not speak the pass behaves as before.

### Costs

- A person who never visits the hub never passes, and their job waits.
- The hub asks the runtime once before each personal fire.
- One page load per person takes a round trip through the sign-in provider.

## Alternatives considered

### Keep the hop on the switch

Not taken. An admin's switch passes the admin, which GRF-5013 rules out.

### Ask the runtime on every page load

Not taken. Every page would wait on another service, and a runtime that is down would slow the hub.

### Send every person through the pass on their first visit, whether or not a job names them

Not taken. The hub would have to ask the runtime about everyone, and a runtime that does not speak the pass could strand them. A person passes when something first needs their grant.
