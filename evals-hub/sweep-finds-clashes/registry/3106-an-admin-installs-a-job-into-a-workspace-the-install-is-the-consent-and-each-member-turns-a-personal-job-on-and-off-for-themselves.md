---
record: VAN-3106
id: adr:01M8WPV5SGDYTDGZ9FW5JPJW6V
url: https://hub.example.com/w/vantage/decisions/VAN-3106
title: An admin installs a job into a workspace, the install is the consent, and each member turns a personal job on and off for themselves
status: accepted
category: 3
decided: 2026-12-02
updated: 2026-12-03
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-03T01:03:33.156Z
related:
  - VAN-3054
  - VAN-3105
  - GRF-5009
  - GRF-5012
amends:
  - GRF-2009
  - VAN-2020
  - VAN-3082
amended_by:
  - ORC-0062
  - ORC-0067
  - VAN-3112
  - VAN-3114
  - VAN-3115
---

## Context

VAN-3082 gives a workspace jobs: everything ships off, an admin sets the organization's cap and which models may run, and a workspace owner turns each job on. Every job there acts as the workspace's standing delegation, so a job works on the workspace, never for one person in it.

Some jobs belong to a person. A goals job reads one person's journal each night and keeps that person's goals current: a manager's department goals, an individual's own goals, which roll up to their department (VAN-3105). Each member of a workspace wants their own, acting as them. Under VAN-2020 a background run needs a standing delegation the person grants, and under GRF-2009 each person consents once for each template at the sign-in provider. A person asked to grant and consent before a job helps them mostly never turns it on.

Admins still need control: not every job belongs in every workspace.

## Decision

- **A job is made from a template.** A template says what the job does, its instructions, its default model, its trigger, and its cost sheet (VAN-3082). The same template serves every workspace it is installed in.
- **An admin installs a template into one workspace, on request.** A team workspace or a personal one. Only an admin installs or removes one, at their discretion, after someone asks for it. Nothing is installed by default and nothing inherits down the organization's tree, so spend starts at nothing and grows only by request.
- **People shop in the catalog and ask.** Orrery lists each job template (Graft's `agent_template`) beside the estate's agent plugins; a field on it says how it runs: handed an item, a workspace job, or a personal job. No new blueprint. Asking for one files a request to IT naming the template, the workspace, and for a personal job the people; IT approving the request makes the install.
- **The install is the consent.** An install names its workspace and, for a personal job, the people it serves, and it authorizes only them. None of them grants a delegation or consents at the sign-in provider; the admin's consent at install covers them. Nobody else in the workspace becomes eligible.
- **Members turn jobs on and off for themselves.** A workspace job (VAN-3082) is turned on by the workspace's owner, as before. A personal job is turned on and off by each person its install names, for themselves, at any time, with no one's approval. An admin may turn any installed job on or off, for anyone it names, whenever they need to; the history says an admin did it, and for whom.
- **A personal job acts as its person.** It reads only what its person may read and changes only what they may change. Where the estate's sign-in provider gives each kind of agent an identity of its own, such as Entra's agent identities, the job runs as that identity on behalf of the person, so the history names the job and the person. A personal job never attests a goal (VAN-3105).
- **The model is a setting.** A template's model is a default. The install, and the workspace's owner for its workspace, pick another from the models the admin allows (VAN-3082). A change takes effect on the next run, with no new image and no new template version.
- **Every run is metered** to its workspace, its job, and for a personal job its person (VAN-3082).
- **A workspace job's agent reaches one workspace a run.** Its template's agent signs in with an automation token an admin makes with `workspace: installs`, which reaches every workspace the template is installed in. A call that names an install in `x-vantage-install` reaches that install's workspace alone, and one naming an install of another template, or a removed one, signs nothing in. The runtime names the run's install on every call (GRF-5012).

### What this means for the code

- `packages/hub`: job templates; installs by workspace, by admins only; a personal job's switch per member; a run as the member, under the install's authority.
- Viewer: an admin view to install and remove templates per workspace; each member's switch for the workspace's personal jobs, beside its meter.
- Graft: a template run for a person under an install, with the admin's consent standing in for each person's (GRF-2009 point 6).
- `packages/hub/src/auth/authenticate.ts`: an installs token narrowed to the install named in `INSTALL_HEADER` (`@vantage/mcp`).
- Work: VANR-150 (installs, personal jobs, the model setting), VANR-228 (the goals job).

## Consequences

### Benefits

- A person turns help on with one switch, and off the same way.
- Admins decide where each job may run, once per workspace.
- One template serves everyone: the goals job is the same for a head and for each person under them.
- A model change is a setting, so cost and quality are tuned without a release.

### Costs

- Every install is an admin's act on someone's request, so IT does each one by hand.
- The hub must hold authority to act for each member who turns a job on, without a per-person grant.
- Templates, installs, and per-member switches are new parts to build and show.

## Alternatives considered

### Each person grants a delegation and consents once per template

The current rule (VAN-2020, GRF-2009). Each person controls their own grant. But a job nobody can turn on without a consent step mostly stays off, and the admin's install already decided the job is fit for the workspace.

### Install at a level of the organization's tree

One install would cover a whole department and everyone under it. But a trial in one department would turn a job on for half the organization, and spend would jump from nothing to every person at once, to be pulled back by hand.

### Every member of an installed workspace may turn a personal job on

Less for IT to do. But one install in a large workspace makes everyone in it eligible, and spend grows without anyone asking.

### Workspace owners install jobs

Owners know their workspace. But admins would lose the line on which jobs exist where, and a job could spread to every workspace one owner at a time.

### Every job on in every workspace

No setup. But people get jobs they never wanted, and cost runs everywhere.
