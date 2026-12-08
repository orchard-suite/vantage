---
record: VAN-3062
id: adr:01M8M4WXSKBG48MHDWFC8EHEC9
url: https://hub.example.com/w/vantage/decisions/VAN-3062
title: A program sets up how its work flows from a drawn path in the hub, and the editor writes the kind's own file
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-11-29
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T17:16:00.687Z
related:
  - VAN-3015
  - VAN-3059
  - VAN-2013
  - VAN-3021
governs:
  - vantage/vantage box kinds
  - vantage/vantage box pages
---

## Context

A kind and its lifecycle are a document (VAN-3015). Until now the only way to make or change one was to write its YAML. The person who sets up how a program's work flows is usually its owner or a lead, not someone who writes YAML. With delivery paths (VAN-3059) and the new approval rule (VAN-2013), there is more to set up: which evidence moves each stage, where a person must approve, who approves, and whether a person may approve their own submission. The admin pages showed kinds, connectors, and proof in the old model only.

## Decision

- **The hub draws a kind's flow as a picture**: its stages in order, the evidence that moves each one, the gates with who approves, and how a send back returns work.
- **A person sets it up from that picture.** They start from a template (expedited or gated), pick each stage's evidence (a branch, a release tag, or a deployment to an environment from the catalog's list), add or remove a test gate, name approvers, and say whether a person may approve their own submission.
- **The editor writes the kind's own document.** It saves the same `kind` block and lifecycle view the hub already enforces, through the same save path and checks, so the picture can never go stale and a refused save shows why. There is no second store of workflow settings.
- **Admin views show the new model.** Every view of kinds, lifecycles, approvals, connectors, and proof shows delivery paths, evidence stages, the Orrery deployment connector, and the approval rule of VAN-2013.

### What this means for the code

- `packages/hub/src/web/`: a flow page per kind with the picture and its editor, reached from the Work tab and the admin pages; the admin and connector views read delivery paths and deployments.
- The editor builds the kind document from the picture's choices and saves it as a version, so history and refusals are the document's.
- Work: VANR-86.

## Consequences

### Benefits

- Setting up a program's flow takes no YAML.
- What people see is what the gate enforces, because both read one document.

### Costs

- The editor must keep up with every lifecycle field; a field it does not know stays as written in the YAML.

## Alternatives considered

### Keep YAML as the only way

It locks out the people who own a program's flow.

### Store workflow settings apart from the kind

Two sources would drift, and the gate would enforce one while the page showed the other.
