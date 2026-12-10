---
record: VAN-2027
id: adr:01M91EH7NNK24P5WZC8JA61CXF
url: https://hub.example.com/w/vantage/decisions/VAN-2027
title: A space names who files requests into it, with a filer grant
status: accepted
category: 2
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
  at: 2026-12-04T21:14:30.959Z
related:
  - VAN-2008
  - VAN-3103
  - VAN-3076
  - VAN-2010
  - VAN-3071
amends:
  - VAN-3029
governs:
  - vantage/vantage box tracking
---

## Context

A space's request kind is its front door (VAN-3029, VAN-3103). The record says anyone who can see a scope files a request. The code lets anyone in the organization file into any space's request kind, through one exception in the item write. Neither lets a space say who may file.

A department wants to name the people and teams outside it who may file: a manager in another department, through a plugin, say. It wants everyone else kept out. It wants its triage agent to know whether the person who filed is one of its own.

A kind's roles name who makes a move on an item (VAN-2008). Who may file has no item yet, and a space has only one request kind (VAN-3103), so who may file is a fact about the space. A space already says who it lets in with grants: to a person, a team, a sign-in group, or the whole organization, set by its members call and its Members page (VAN-3076).

## Decision

- **A space has a third role, filer, below viewer.** The roles rank filer, viewer, author. A filer files into the space's request kind, with a title and a body, and does nothing else there. Filers are a roster of their own, beside the grants that open a space, so a filer is in no list, search, index, mention, readers list, or count of the space, and the scope tree's sync never meets one. A subject holds one role in a space: naming a filer takes their grant away, and granting a member takes their filer row away. A filer sees the requests they asked, as their asker (VAN-2008).
- **Members file.** A viewer and an author file, as before; so do the space's owner and org admins.
- **The open door is a filer row.** "Anyone in the organization" is the organization as a filer. A space gets it when its first request kind is saved, and a later save does not bring it back. Its owner closes the door to the organization by removing that row on the Members page, and opens it again by naming the organization a filer. A space that has a request kind gets the row when this ships, so nobody's door changes until its owner changes it.
- **Filers are set like members.** A person by email (an invite when they have not signed in yet), a team, a sign-in group, or the organization; through the members call, the grants route, and the space's Members page. An invite never lowers a role someone holds.
- **Every way in asks the same question.** The request page, a put, an agent acting for a person, and the event desk, where the asker an app names must be someone who files into the space. A refusal names the space's owner to ask.
- **A request says how its asker stands.** Worked out when it is read, never stored: `asker stands: member`, `filer`, or `neither` (their way in was taken away after they filed). A triage agent routes on it: a member's request may go straight to work; a filer's is shaped against the space's standards first.
- **A delegated triage agent holds its grantor's role.** A background run under a standing delegation that an item's owner granted holds the owner's role on that item, whoever the run signs in as, so a workspace job sorts its owner's inbox as VAN-3071 says. Its policy still judges each act, and an approval stays with people.
- **This amends VAN-3029:** who files a request is whoever the space lets file, not anyone who can see the scope.

### What this means for the code

- `packages/hub/migrations/0124_filers.sql`: the `filers` table, `filer` in the invites' role check, and the organization's row on each space that holds a request kind.
- `packages/hub/src/filers.ts`: the roster, how a person stands, and `requireFiles`, the one check. `packages/hub/src/tracking/write.ts` calls it in place of the request exception, for a person, an agent, and an app's asker. `packages/hub/src/tracking/register.ts`: the organization's row when a space's first request kind is saved.
- `packages/hub/src/workspace-members.ts` (`setRole`), `api/workspaces.ts`, `library/invites.ts`, `scopes/access.ts`, and the Members page: the filer role beside the grants.
- `packages/hub/src/tracking/access.ts` and `gate.ts`: a delegation the owner granted holds the owner's role.
- Work: VANR-289.
- `packages/hub/src/web/work-routes.ts`: the request page refuses who may not file, and names whom to ask.
- The item read: the asker's standing on a request.
- `docs/agent-guide.md`, `docs/spec.md`, and `packages/hub/kinds/request.vantage.yaml`: who files.

### Verification

`packages/hub/src/filers.test.ts`: a filer files through a put and the request page, and a person with neither role is refused with whom to ask; a filer reaches the space through no list, readers list, or index, and reads only their own request; a viewer files; removing the organization's row closes the door, a later save of the kind does not reopen it, and naming the organization a filer does; a filer and a grant replace each other, and an invite never lowers a role; the request read names its asker as a member, a filer, or neither. `packages/hub/src/events/door.test.ts`: an app files only for an asker who files into the space. `packages/hub/src/tracking/standing.test.ts`: an agent run as another person, under the owner's delegation, accepts out of the inbox only once the policy lists triage, never approves, and gets nothing of an item someone else owns; it fails without the change.

## Consequences

### Benefits

- A space says who may file, with the same tools that say who may read and write it.
- A space's whole reach shows in one place: the Members page, the workspace's API answer, and its profile list the people who may file beside the people who may read.
- The triage agent knows who it is shaping for, from a fact, not a guess.
- Teams, sign-in groups, and invites work for filers through the members call they already use.
- No reader of grants changes: a filer can never open a space by a grant query that forgot them.

### Costs

- A second table beside the grants, and every place that lists a space's roster reads both.
- A write tool's schema changes (the members call takes filer), so each person approves that tool again.
- A request filed by someone whose filer row was later removed stays, and reads as neither.

## Alternatives considered

### A filer role in the request kind's file

A kind's roles name who moves an item, not who reaches a space. The list would sit outside the Members page and every access review, and "no list means everyone" would be a rule of its own.

### Filer as a role on the grants table

One table, but grants allow one row for each subject in a space, and the scope tree's sync leaves a hand-set row alone. The organization's open door, a hand-set filer grant, would then keep the tree from ever granting the organization viewer, and a filer grant the tree replaced would close the door when the tree took it back. More than twenty readers of grants would also each have to leave filers out, the search index's access list among them.

### A submitter role that reads the space

A person outside a department who may file should not read its work. Viewer already covers someone who reads and files.

### Keep the door open to everyone

A department cannot keep its front door to the people it serves, and its triage agent cannot tell its own people from others.
