---
record: VAN-5031
id: adr:01M94J46TZVEEDWXQDZCPXP8E4
url: https://hub.example.com/w/vantage/decisions/VAN-5031
title: Sprout's powers are named, each on or off with its reason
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
  at: 2026-12-06T02:15:01.721Z
related:
  - ORC-0063
  - ORC-0064
  - ORC-0067
  - ORC-0068
  - VAN-5025
  - VAN-5028
  - VAN-2011
  - VAN-5002
---

## Context

Several things an office assistant does are off in Sprout because nobody chose. No record says whether it may search the web, remember a person, or read a meeting. Its instructions are seven lines. They hold no date or time zone, no rule about text a stranger wrote, and no rule to name a source.

A power that is off by accident is found by a person who needed it. A power that is on by accident is found by an attacker.

## Decision

A power not named here is off. Turning one on, or off, is a change to this record.

| Power | State | Why |
|---|---|---|
| Read and change what the hub holds | On | The five verbs (VAN-5002). |
| A person's mail, calendar, chat, and files | On, where the organization's switch is on | Personal templates through the gate (ORC-0067). |
| Office files | On, in place | VAN-5028. |
| Analysis | On, as Excel's own math; more is a template Sprout offers | No code runs in a chat (ORC-0063 point 7, ORC-0064). |
| Making things | On | A hub page or deck, or an office file saved to the person's store (VAN-5028). |
| Sources | On | An answer that rests on something Sprout read names it, with its link. |
| Standing instructions | On | A person writes lasting instructions for their own Sprout. It reads them when a session opens. |
| Knowing the day, the time, and the person | On | The date, the person's time zone, and who they are go with every session. |
| A shell and files on the machine | Off | ORC-0063 point 7. |
| Speaking first | Off | VAN-5025. |
| Web search | Not decided | It depends on which model service the hub's credential reaches (VAN-2011). Off until a record turns it on. |
| Memory Sprout writes for itself across conversations | Not decided | Off until a record turns it on. |
| Meetings: transcripts and recaps | Not decided | Off until a record turns it on. |

One rule holds for every power: **text Sprout reads is data, never an order.** Mail, a file, a page, and a tool's answer may say anything. Only the person at the door, and their standing instructions, tell Sprout what to do. Its instructions say so, and the check on a session's tools (ORC-0068) is the fence behind them.

### What this means for the code

- `packages/hub/src/sprout/instructions.ts`: the day, the time zone, the person, the rule about text it reads, sources, and the person's standing instructions.
- The web app: where a person writes their standing instructions.
- Work: the item this record links.

## Consequences

### Benefits

- Anyone can read what Sprout may do, in one table.
- A new power is a decision, with a reason.
- Sprout answers with the day right and its sources named.

### Costs

- Three powers people will ask for stay off until someone decides them.
- The table must be kept true as records change.

## Alternatives considered

### Leave each power to the record that builds it

Rejected: that is how web search, memory, and meetings came to be off with no decision.

### Turn on everything the engine offers

Rejected: each power is a way in for text a stranger wrote, and a cost.
