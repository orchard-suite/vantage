## The nine words

You will see these words on every screen. Read the list once. You can come back to it.

| Word | What it is | An example |
|---|---|---|
| **Space** | The place where a team, a program, or one person keeps things | The shop team's space |
| **Program** | A product or an effort that lasts | The online shop |
| **Domain** | One lasting part of a program | Shipping |
| **Feature** | One thing a person can do in a domain | Print a label |
| **Item** | One piece of work. It ends | Labels print in the right order |
| **Epic** | A larger piece of work, made of items. It ends too | Every store prints its own labels |
| **Request** | An ask from someone, in their own words | "Our labels come out backwards" |
| **Plan** | A set of items you chose to do, in an order | The work for the next two weeks |
| **Sprout** | The agent inside Vantage. It reads, writes, and works for you | |

The slides show how they join. Press the arrows to step through them.

![Every piece on one page](view:slides-the-pieces)

## Find the pieces on an item

Open any item. Its top says where it belongs.

![The top of an item, with its key, its epic, and its owner numbered](pictures/start-pieces.webp)

1. Its **key** is at the end of the line at the very top, after the spaces it is in and its kind. `BCN-38` is item 38 of the space whose code is BCN.
2. **Epic** names the larger piece of work it belongs to. Each small square beside it is one more item of that epic: green is shipped, blue is under way, and an outline is still to do.
3. **Owner** is the one person who answers for it.

## Follow one piece of work through

This is how the words join in practice:

1. A clerk sends a **request**: "Our labels come out backwards."
2. The team says yes, and the request becomes an **item**. It names the **feature** it changes, which is Print a label.
3. The item goes under an **epic**, because it is one part of a larger change.
4. Someone adds the item to a **plan**, so it has a place in the order.
5. A person or an agent does the work.
6. If they need an answer from you, a card shows in your **Inbox**. It holds everything that waits for you.

---

## What lasts and what ends

Ask one question to pick the right word: will this ever be finished?

| It ends | It lasts |
|---|---|
| Item, epic, request, plan | Space, program, domain, feature |

A shop always has shipping, so shipping is a domain. "Every store prints its own labels" is finished one day, so it is an epic. [Epics, domains, and features](view:epics) shows how to use them together.

## Bugs, stories, and tasks

These are all items. An item has a **type**, and the type changes only its mark and a few of its fields. [Items](view:items) lists the types.

## Your own space

You have a space from your first day. It holds your [journal](view:journal), your drafts, and anything your agents make for you alone. Your manager can read your [goals](view:goals) there, and [ask you for something](view:requests#ask-a-person).

## Agents

Sprout is one agent. You can also connect an agent that runs on your own computer, such as Claude Code. Both work as you: they can open only what you can open, and what they do is marked as done by an agent for you. [Connect your agents](view:connect-agents) shows how.

```quiz
- word: space
  means: 'The place where a team, a program, or one person keeps things'
- word: program
  means: 'A product or an effort that lasts'
- word: domain
  means: 'One lasting part of a program'
- word: feature
  means: 'One thing a person can do in a domain'
- word: item
  means: 'One piece of work. It ends'
- word: epic
  means: 'A larger piece of work, made of items. It ends too'
- word: request
  means: 'An ask from someone, in their own words'
- word: plan
  means: 'A set of items you chose to do, in an order'
- word: Sprout
  means: 'The agent inside Vantage. It reads, writes, and works for you'
- word: Inbox
  means: 'The one place that holds everything that waits for you'
- ask: 'A shop will always ship parcels. What is "Shipping" in Vantage?'
  right: 'A domain'
  wrong:
    - 'An epic'
    - 'An item'
  why: 'Ask if it will ever be finished. Shipping lasts as long as the shop does, so it is a domain.'
  part: 'What lasts and what ends'
- ask: 'A clerk writes "Our labels come out backwards". What is that, before the team says yes?'
  right: 'A request'
  wrong:
    - 'A plan'
    - 'A feature'
  why: 'A request is an ask in someone''s own words. It becomes an item when the team says yes.'
  part: 'Follow one piece of work through'
- ask: 'What does the number in BCN-38 tell you?'
  right: 'It is item 38 of the space whose code is BCN'
  wrong:
    - 'It has 38 parts'
    - 'It is 38 days old'
  why: 'A key is the code of the space, then the number of the item in it.'
  part: 'Find the pieces on an item'
- ask: 'Your own agent, such as Claude Code, works for you in Vantage. What can it open?'
  right: 'Only what you can open'
  wrong:
    - 'Everything in the organization'
    - 'Only its own notes'
  why: 'An agent works as you. What it does is marked as done by an agent for you.'
  part: 'Agents'
```
