---
record: VAN-5039
id: adr:01M993SATXB4EYEWYY1HM4VT71
url: https://hub.example.com/w/vantage/decisions/VAN-5039
title: The Desk is where a person decides and talks, and a card says who is on the other end and what each act causes
status: accepted
category: 5
decided: 2026-12-06
updated: 2026-12-07
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-07T20:40:37.463Z
related:
  - VAN-5021
  - VAN-5019
  - VAN-5022
  - VAN-3065
  - VAN-3129
  - VAN-0006
  - ORC-1019
  - VAN-3054
  - VAN-3082
  - VAN-3064
  - VAN-2011
amends:
  - VAN-5017
  - VAN-5024
governs:
  - vantage/vantage box pages
---

## Context

The Desk was built for deciding (VAN-5017). A row waits on its reader, and the reader approves, answers, or rules on it. Earlier work made its words plain (VAN-0006) and said whether an asking agent still works (VAN-5024).

On 2026-12-06 the owner read a question card on a phone and did not trust it enough to type into it. He left the hub, opened an agent session somewhere else, and asked it what the item wanted. In his words: "As a user, I don't know what's about to happen. I don't know what I can do, and I don't know what doing anything causes to happen."

The card said "Nothing works on it until you answer." That was half true. The item had no holder, and no standing delegation or routine covered it, so nothing would work on it after the answer either. The card had one box, for the answer, and no place to ask what the question meant without moving the item. It was also long on a phone: the ask, a warning box, the agent's whole last note, the item, and its history, all open before the answer box.

The hub already knows each fact the card left out. It knows who holds the item and whether a run is live (VAN-3065), whether a routine or a delegation would start a run on the next event (VAN-3054, VAN-3129), and what an item waits on (ORC-1019). Sprout is the hub's one agent surface, and one conversation can be tied to a thing (VAN-5021).

## Decision

1. **The Desk is where a person decides and talks.** It takes questions and conversation, not only answers and rulings. A person who does not understand a card asks about it from the card, and never needs another app to learn what it wants.
2. **A card says who is on the other end, first.** In its first lines: who asked, and where that work is now. Running in a session; waiting for this answer in a run that holds the item; stopped and let go; ended; or nobody. The words come from the hub's facts about the item's holder, its claim, and its runs, never from fixed text. This widens VAN-5024's line on a question row to every card about an item.
3. **Each act says what it will cause, before it is pressed.** One read in the hub, the act's outcome, says it for every door: the answer reaches the live run that waits; it starts a new run, through which routine and on which runtime; it goes to the queue of the agents acting for the owner, for their next session; or it is kept with nobody to read it. When nothing will start, the card says so and says what would: hold it yourself, delegate it, or turn on a routine. A note box says the same before a note is sent.
4. **A card says why an act the reader expects is not there.** When the gate closes a move to the reader (approve is closed to the item's own asker, and neither the lane nor the workspace allows self approval), the card names the move and the rule that closes it, from the gate's own refusal, never from fixed text.
5. **After an act, the card says what happened**, with the run's link when one started.
6. **Ask sits beside the answer.** Ask opens Sprout in a conversation tied to the card's thing (VAN-5021), with the item, its question, and its last note already in it. Asking moves nothing and wakes nothing, and the card says so.
7. **From that conversation, the answer is one step.** The person tells Sprout the answer, or the change, and Sprout makes the same call the Desk would make, as the person, at once (VAN-5019). Sprout then says what it caused, from the same outcome read the card shows. A ruling stays an act on the Desk or the thing's own page (VAN-5019): Sprout explains a proposed record or an approval, and never accepts one.
8. **A job's run on the Desk has the same Ask** (VAN-5022). It opens Sprout with the run's summary and what the run changed, so a person corrects it or rules on what it raised, as themselves.
9. **On a phone, the first screen holds the ask, who asked, and the acts.** The last note, the item, and how it got here fold, each behind one line that says what is inside.

This amends VAN-5017: the Desk's queue stays sorted by what the reader must do, and each card now also says who is on the other end and opens a conversation. It amends VAN-5024: "needs your answer" and "stopped" become two of the states every item card names. Approval stays a state with a queue, never a chat turn.

### The platform's questions

- Who uses it: every person with a Desk, most often on a phone.
- What is already here: the item's holder, claim, and runs; routines and delegations; Sprout's conversations tied to a thing and its held acts. Each is reused.
- Authority: the person acts as themselves. Ask reads, and an answer from the conversation is the person's own press.
- What bounds a mistake: the outcome read only says what the hub will do; it decides nothing. A wrong answer is undone the way any answer is.
- How it gets there: the repository's landing.
- How it is proven: tests on the outcome read for each case (live run, routine, delegation, nobody), the card's first lines, and Ask's hand-off; and a live check on the home hub from a phone.
- How we know it is healthy: Asks opened from the Desk, and answers sent from a conversation, in the hub's telemetry.
- Cost: one read per card, from facts the hub already holds.
- Size: every Desk card.
- Where it is recorded: here, with its work in VANR-381.
- How it ends: the Ask button and the outcome line are one switch each; the Desk goes back to deciding only.

### What this means for the code

- `packages/hub/src/desk/`: the outcome read for an act on an item, and who is on the other end, on the stage.
- `packages/hub/src/sprout/`: a conversation started from a thing, seeded with what the card shows.
- `packages/app/src/views/`: the card's first lines, each act's outcome, the folds, and Ask.
- Work: VANR-381, with VANR-260 and VANR-378 beside it.

## Consequences

### Benefits

- A person knows what a press will do before they press it, and why a move they expected is not offered.
- A person who does not understand a card asks on the spot, and answers from the same place.
- The Desk stops saying things that are not true, such as "nothing works on it until you answer" when nothing will work on it after either.
- Most people meet Sprout first from a card, on the thing they already care about.

### Costs

- One more read per card, and its cases must stay true as routines and runtimes change.
- The phone card needs folds, and Ask needs a hand-off from the Desk to Sprout on a small screen.
- Sprout must know which call answers a card. It reads the same outcome the Desk shows, and its call passes the same gate.

## Alternatives considered

### Keep the Desk for decisions, and send questions to a separate chat page

A person would have to find the item again in another place, and the chat would not know which card they meant. It is the gap the owner hit.

### Fixed words per card form

Cheaper, and false the moment the facts differ: "Nothing works on it until you answer" was fixed text.

### Hold the answer for a Send press in the conversation

A Send press is for an act that reaches outside the hub (ORC-0068). An answer is the person's own ask on a thing they may write, which applies at once with its history (VAN-5019). A second press would make the conversation slower than the card.
