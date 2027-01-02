## Start one item

Do it here first. Then do it in your own space.

![Start an item](pictures/practices/start-an-item.json)

1. Open the item.
2. Press **Start**. An agent takes it and begins.

   ![An item that is ready, with Start marked](pictures/start-press.webp)

The card says how long work like this usually takes. If something could go wrong, it says so before you press. For example, it warns you when another agent is working beside it.

If other work is in its way, the button starts that work too. [See each choice](view:items#start-in-order).

After you press Start:

1. The item says **Building** and who is on it.
2. If the agent needs you, a card comes to your [Inbox](view:inbox).
3. When the work is done, Vantage ticks every line it can prove and closes the item.
4. Anything that waited for it starts next.

Do you want it done, but not today? A card that asks you to start work also has **Start on a day**. The work is checked that morning and starts by itself. [See how](view:plans#start-on-a-day).

## Start an epic {#start-an-epic}

Open the epic and press **Start**. Its open parts start as one [plan](view:plans), with the same name as the epic. When all of them are done, you get a [review](view:plans#review-a-sprint-that-ended) with pictures of what changed.

If it needs work from other epics first, you see how much.

![An epic that needs six parts of two other epics before it can finish](pictures/start-epic.webp)

- **Start all** also starts the parts it needs, in the right order. This is usually what you want.
- **Only its** starts only the parts of this epic. Some of them then wait until somebody starts the rest.

If you already made a plan from this epic, **Start** runs that plan. Parts that are in a running plan stay there.

A part you add to the epic later does not start by itself. Press **Start** on the epic again, and it joins the plan.

## Start many items

| To start | Do this |
|---|---|
| A plan | Open it and press **Start** |
| A few items | Tick them in [the work list](view:work-list) and press **Start now** |

You do not have to work out which goes first. An item that waits for another starts when the other is done.

## See who is working {#at-work-now}

1. Press **Orchestrate**, then **Plans**.
2. Press **At work now**, at the top of the list.

![Every agent that is working, by plan](pictures/now-page.webp)

The box at the top names what to start next: a plan that is ready, or an epic that is in no plan.

Each row under it is one agent, with its item and how long it has worked. **Walk-ins** are items that were started one at a time, outside a plan. They get no review at the end.

Further down is **Needs you**. These have stopped, and no agent is on them.

![Work that has stopped until you answer](pictures/now-needs.webp)

The first row is the one that frees the most work. "3 wait on it" means three items start by themselves once you act.

| The row says | What to do |
|---|---|
| **Asks** and a question | Press **Answer**. The question opens in a panel beside the page, and you send your answer there |
| **Nobody started it** | Started work waits for this item, and it was left out. Press **Add it to the plan**. If your plan does not hold the work, the button is **Start** |
| **Its agent is open in T3 Code** | Press **Answer**. [You can answer here or there](#asks-in-its-app) |

This is the part of the page to look at every day.

## See how the work went {#pulse}

Open an item that an agent works on. The card at the top says what it does now. Under that is its pulse, oldest on the left: green where it worked, striped amber where it waited for a person, and a thin line where it was paused or waited for something to finish.

![An item's card with the pulse of its work](pictures/item-pulse.webp)

The words under it add up the time. When the agent is not at work, the pulse has the name **How it went**. Press the pulse to see each part with its time. Each thin bar in the green is about 5 minutes, and a taller bar means the agent took more steps, such as reading a file.

When the agent is not at work, the card says why, and who can move it on:

| The card says | Who acts |
|---|---|
| **Waits on you** | You. The button beside it opens what it needs |
| **Waiting on other work** | Nobody. It starts again by itself when that work is done |
| **Stuck behind other work** | You, on the other work. The button opens it |
| **Paused** | You. Nothing starts it again until you press **Resume** |
| **Stopped** | You. Read why, then press **Try again** |

## Write to an agent that waits on you {#agent-waits}

**Today's runs**, at the foot of the same page, has one line for each agent. A line that says **waits on you** has a blue button where the line for now is.

| The button | What it means | What to do |
|---|---|---|
| **Answer** | It asked you something | Press it, and answer the question in the panel |
| **Reply** | It stopped before it finished, and asked nothing | Press it, say what to do next, and press **Send** |

![The panel for writing to an agent that stopped](pictures/now-reply.webp)

It goes on in the same conversation, with everything it knew. If its computer is asleep, your message waits until it wakes.

Sometimes nothing can reach the agent, for example when its computer does not listen for Vantage. Then the panel says why. Press **Stop**, then press **Start** on the item to give the work to a new agent.

## Answer an agent on your own computer {#asks-in-its-app}

An agent in T3 Code, on your computer, can stop to ask you something. The same question opens for you in Vantage. You do not have to go back to that computer.

1. Under **Needs you**, press **Answer**.
2. Read the question. If it has a command, run it first.
3. Press one of its answers, or press **Say something else** and write your own.

![A question an agent asks in T3 Code, open in Vantage](pictures/now-ask.webp)

The agent goes on in up to half a minute, and the question closes in both places. If you answer in T3 Code first, it closes here.

| What you see | What it means |
|---|---|
| The computer **is asleep** | Answer now. Your answer waits here and goes when the computer wakes |
| **Your last answer did not reach it** | Press an answer again, or answer it in T3 Code |
| Several questions on one card, or a plan | Read them here. Answer them in T3 Code |
| **It needs a secret** | Type it in T3 Code only. Vantage never sees it |
| It is open in **a terminal** | Read it here. Answer it in the terminal |

## Change what an agent is doing

1. Open the item it works on.
2. Press the three dots, then **Steer the agent**.

   ![The box for telling the agent what to do differently](pictures/now-steer.webp)

3. Say what to do differently and press **Send to the agent**. It reads your message at its next step.

To end the work, press **Stop the agent**. Everything it saved is kept, and nothing starts the item again until you press Start. Stopping it in the app it runs in, on your own computer, does the same.

If an agent never began, press Start again. You get a fresh one, and the old one ends.

---

## Choose which agent does it

1. Open the item and press the three dots.
2. Pick one of the lines that begin with **Start on**.

![The menu behind the three dots, with other ways to start](pictures/start-on.webp)

| Choice | What happens |
|---|---|
| **Start** | The space's usual builder takes it |
| **Start on** and a name | That agent takes it. Some run in the cloud and some on [your own computer](view:connect-agents). If the item was paused somewhere else, that run ends and this one begins |
| **Shape this** | An agent works out how to do it and writes that down. It builds nothing |
| **I'm working on it** | Tells others you have it, with no agent |
| **Start by hand** | Moves it to the first working state, and you do it yourself |

## When it does not start {#will-not-start}

The item says what holds it.

| It says | What to do |
|---|---|
| It waits on another item | Start that one first. If the link is wrong, take it off |
| **Starts when a builder is free** | Nothing. It is in line, and starts by itself |
| **Starts when spend allows** | Wait for the new month, or ask an admin to raise the limit |
| **Starts when** your computer **is awake** | Wake the computer, or start it on an agent in the cloud |
| **Could not start** | Read the reason beside it, then press Start again |
| It waits on an answer or a step | Do each one on the card. The agent begins when none is left |
| It waits for a yes | You may not start agents in this space. Its owner has been asked |

In Vantage, an agent that is building an item is called a [builder](view:give-an-agent-an-item).

## Change how many may work at once {#the-limit}

1. In **At work now**, press **Change the limit**.

   ![The limit on how many may work at once](pictures/now-limit.webp)

2. Type a number and press **Save**. Leave it empty for no limit.

A lower number does not stop anyone. The next item waits until there is room.

## What the rest of the page shows

| Part | What it tells you |
|---|---|
| **Waiting** | Work that was started and waits for something. The row says what it starts after |
| **Up next** | Work that will start by itself, and about when. Press **Start now** to put one first |
| **Today's runs** | Each agent's work as a bar across the day. Point at a bar to see what it waited for and what it freed |

"No time yet" means nobody can say when it will start. Point at it to see why.

## When an agent stops without finishing

Vantage starts it once more by itself. If it stops a second time with nothing new done, the item asks you what to do:

- **Try it again** starts it fresh. Do this if you fixed what stopped it.
- **Let it go** leaves the item open with nobody on it.

Read the agent's last note before you choose. If it stopped at the same step twice, the item is often too large or unclear. Split it, or write what done means more plainly.

## Who can start work {#who-can-start}

The space's owner always can. The owner can give the right to others on the space's **Members** page.

If you can edit the space but do not have the right, press **Start** anyway. Your start goes to the owner as a question, and the work begins when they say yes. If you can only read the space, ask its owner.

```quiz
- ask: 'You start five items, and one waits for another. What do you do about the order?'
  right: 'Nothing. It starts when the other is done'
  wrong:
    - 'Start them one at a time'
    - 'Leave the last one out'
  why: 'You do not have to work out which goes first.'
  part: 'Start many items'
- ask: 'An agent goes the wrong way. How do you tell it?'
  right: 'The three dots, then Steer the agent'
  wrong:
    - 'Change the title and wait'
    - 'Stop it and make a new item'
  why: 'It reads your message at its next step.'
  part: 'Change what an agent is doing'
- ask: 'You pick "Shape this". What does the agent build?'
  right: 'Nothing. It works out how, and writes that down'
  wrong:
    - 'A first version you can try'
    - 'Everything but the last step'
  why: 'Read the plan it wrote, then start the work.'
  part: 'Choose which agent does it'
- ask: 'You press Start in a space where you may not start agents. What happens?'
  right: 'The owner is asked, and it begins when they say yes'
  wrong:
    - 'Nothing, and nobody is told'
    - 'It starts, with a warning'
  why: 'Your start goes to the owner as a question.'
  part: 'who can start'
```
