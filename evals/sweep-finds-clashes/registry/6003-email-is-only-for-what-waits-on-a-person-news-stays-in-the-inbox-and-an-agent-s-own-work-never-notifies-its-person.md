---
record: VAN-6003
id: adr:01M8RZ5GECXW1ZDCJ72FNK36GT
url: https://hub.example.com/w/vantage/decisions/VAN-6003
title: Email is only for what waits on a person, news stays in the inbox, and an agent's own work never notifies its person
status: accepted
category: 6
decided: 2026-12-01
updated: 2026-12-01
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-01T14:12:02.632Z
related:
  - VAN-3010
  - VAN-3024
  - VAN-2010
  - VAN-3032
amends:
  - VAN-6001
governs:
  - vantage/vantage box notify
amended_by:
  - VAN-6004
  - VAN-6006
---

## Context

Under VAN-6001 every kind of notice started on, and every notice a person heard went to Dispatch as an email. In one day one person got more than 70 mails from a work hub. About 50 were new insights on a scope they steward, one mail per insight from one detector pass. About 10 were their own agents giving them items, delegating, and noting, each mail titled with the agent acting for them. The rest were nightly workspace reviews, runs that stopped, and items moved by their proof.

None of these asked the person to do anything. The few that did were lost in the flood, which is notification fatigue: people stop reading the channel.

Tracker conventions point the same way. Linear puts every notice in an inbox and mails only what stays unread, and never notifies a person of their own act. GitHub splits participating from watching and mails only the first. Jira mails everything to reporter, assignee, and watchers by default, and is the standard example of a tracker people filter to the trash.

## Decision

- **Each kind reaches a person on one channel:** email (which also lands in the inbox), the inbox alone, or off. Every notice not turned off is stored for the person's Inbox and work page; only email sends it to Dispatch.
- **Email starts only for what waits on the person to act,** and stays waiting until they do: a move that waits on them (a review, an approval, a role), a question asked of them, a mention, an item of theirs that is overdue, and a failed publication.
- **Everything else is news and starts in the inbox:** being given an item, a delegation to their agents, an answer to their question, due soon, a run that stopped before it finished, a new insight, a move the hub made on proof, a status update, a workspace review, and an act refused under a standing delegation (VAN-2010). A refusal waits on nobody: the agent is told to propose, and its proposal is what waits on the person. A run's refusals under one delegation are told once. Drift still starts off.
- **An agent acts for its person, so its events are theirs.** A notice never goes to the person who made the event, whether they made it themselves or an agent made it for them. The one exception is an agent asking its own person to act: a move that waits on them, or a question.
- **A person changes any kind's channel** on the Account page, under What you hear, grouped as Asks you to act, News, and Starts off. Only a change from a kind's default is stored, so a person who changed nothing follows the defaults as they change.
- **A workspace's own notices** (review, status, failed publication) are always stored on the workspace; by default it sends to Dispatch only the kinds whose default channel is email. Its `kinds` setting still names others to send.
- **An owner is still told when an item moves or slips** (VAN-3024): in the Inbox, and by email when it is overdue or waits on them.
- **A pick saved under VAN-6001** keeps its meaning: a kind it left out is off, and drift turned on is email.

## Consequences

### Benefits

- A mail from Vantage means someone or something waits on the reader. The channel stays worth reading.
- A person who runs many agents is not told what they themselves did.
- Insights, reviews, and proof moves are still in the Inbox, where they are read when the person chooses.
- A person who wants more turns any kind up to email in one place.

### Costs

- A person learns they were given an item only from the Inbox, or from a waiting notice when the item needs them. An owner who never opens the Inbox misses news they might have wanted.
- A burst of notices that do ask for action (many questions from one run) still sends one mail each. Batching is not part of this decision.
- The Account page changes from checkboxes to a channel per kind, and `GET` and `PUT /me/notifications` change shape: `channels` in place of `kinds`.

## Alternatives considered

### Keep every kind on email and add a daily digest

A digest still mails news every day, and the person must open it to find the one thing that waits on them. It hides actionable notices inside news, which is the problem.

### Batch mails per item or per run within a window

Batching shortens the flood but keeps its contents. Most of the mails were news nobody had to act on; the fix is to stop mailing news, not to bundle it. Batching can come later for actionable bursts if they prove noisy.

### Mail being given an item

Assignment is the default email in Jira and Linear. Here agents assign all the time while they work, and an item that needs its owner already sends a waiting notice. Being given an item alone asks nothing yet.

### Let agents' events reach their person as before

The agent's person did not press the button, but they started the run and see its work in the session. Telling them again by mail is noise; only the agent's asks need them.
