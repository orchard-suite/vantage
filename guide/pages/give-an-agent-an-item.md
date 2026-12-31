An agent that takes an item and builds it is called a **builder**. This page follows one item from start to end.

## Get the item ready

A builder knows only what the item says. Read it as if you had never heard of the work.

1. The title says what will be true when it is done.
2. The body says why it is needed, and where to look.
3. **Done when** has a line for each thing you will check. [Say what done means](view:proof) shows how to write them.

If you do not know how it should be done, press the three dots and then **Shape this**. An agent works it out and writes it in the item. It builds nothing. You read the plan first.

## Start it

Press **Start**.

![The Start button on an item](pictures/give-start.webp)

The item says **Building**. A builder has it now, and nobody else can take it by accident.

## Watch it, or do not

You can close the page. The builder does not need you there. If it needs something, a card comes to your [Inbox](view:inbox).

To look at how it goes, open the item. The card shows what the builder is doing now.

![A builder at work on an item](pictures/give-now.webp)

If it goes the wrong way, tell it.

![Tell an agent to do it differently](pictures/practices/steer-an-agent.json)

1. Press the three dots, then **Steer the agent**.
2. Say what to do differently.

   ![The box for a message to the builder](pictures/give-steer.webp)

3. Press **Send to the agent**. It reads this at its next step.

## Check the result

When the item is done, check two things.

1. Look at **Done when**. Each line has a tick, and beside it the proof: a test, a picture, or a link.
2. Try the thing itself.

If it is not right, press **Something is wrong** on the item and say what. The item opens again, and a builder can take it.

---

## Read what a builder did {#what-it-did}

Everything a builder does for one item is called a run. Press **Watch it work** on the item while the builder is on it, or press **Agent work** under **Notes**, then the run.

![A run, with its steps and what it changed](pictures/give-run.webp)

| Part | What it tells you |
|---|---|
| **Steps** | Each thing it did, in order, with the time |
| **What it changed** | Each item it touched, and where that item stands |
| **Results** | What is finished |
| **Details** | Which agent, on which computer, and for whom |

**See the agent's work**, on a card in your Inbox or on a row of the day's runs, opens this same page.

## When a builder stops early

The run says how it ended and what is left.

![A run that ended before the work was done](pictures/give-ended.webp)

| Why it stopped | What to do |
|---|---|
| It has a question | Answer the card in your Inbox, or press **Answer** on [At work now](view:start-work#agent-waits). It goes on by itself |
| It stopped and asked nothing | Press **Reply** on [At work now](view:start-work#agent-waits) and say what to do next |
| Its session closed | Press **Start** on the item. A new builder reads what the last one left |
| It ran out of money | Raise the limit, or wait. See [Start work](view:start-work#will-not-start) |
| You stopped it | Press **Start** when you want it to go on |

Nothing is lost. The work it saved is there, and so are its notes on the item.

## Undo what it changed

Open your Inbox, then **Updates**, then **Delivered**. Press **Undo what it did** beside the run. You see a list of what will go back before you say yes. [The Inbox](view:inbox#check-what-an-agent-made-and-undo-it) shows it.

Undo works for things in Vantage. It does not take back code that has already shipped. For that, make a new item.

## Choose who builds it

The three dots have more ways to start.

![The other ways to start an item](pictures/give-on.webp)

[Start work](view:start-work#choose-which-agent-does-it) explains each one. It also shows how to start many items at once.

## Get better results

| If this happens | Try this |
|---|---|
| It builds more than you asked | Add a line to the body: what is **not** part of this |
| It asks many questions | Shape the item first |
| It builds the wrong thing | Write **Done when** lines you could check with your eyes |
| It takes days | Split the item. One item is one thing you can check |
| It breaks a rule of your team | Write the rule down as a [decision](view:decisions), and link it to the item |

A builder follows the decisions that are linked to an item. It also follows the [instructions](view:instructions) of the space.

```quiz
- word: builder
  means: 'An agent that takes an item and builds it'
- ask: 'What does a builder know about the work when it starts?'
  right: 'Only what the item says'
  wrong:
    - 'What you have in mind'
    - 'All that was said in your chats'
  why: 'Read the item as if you had never heard of the work.'
  part: 'Get the item ready'
- ask: 'You start an item and close the page. What does the builder do?'
  right: 'It goes on'
  wrong:
    - 'It stops'
    - 'It waits for you to come back'
  why: 'If it needs something, a card comes to your Inbox.'
  part: 'Watch it, or do not'
- ask: 'The item is done. What do you do besides reading the ticks?'
  right: 'Try the thing itself'
  wrong:
    - 'Close the item by hand'
    - 'Read all that the builder said'
  why: 'If it is not right, press Something is wrong and say what.'
  part: 'Check the result'
- ask: 'It built more than you asked. What helps next time?'
  right: 'Say in the item what is not part of it'
  wrong:
    - 'Write a longer title'
    - 'Start it twice'
  why: 'A builder follows what is written, so write the edges down too.'
  part: 'Get better results'
```
