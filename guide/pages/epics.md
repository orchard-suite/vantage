![The product and the work](view:slides-epics-and-domains)

## Tell an epic from a domain

Ask: will this ever be finished?

- **Yes.** It is an epic. "Ship with the new postal service" is finished the day it works.
- **No.** It is a domain. "Shipping" is there as long as the shop is.

People often keep an epic called "Shipping improvements" open for years. It never ends, so it tells you nothing. "Shipping" is the domain. Open an epic for each thing you want to finish in it.

## Read an epic

![An epic: the epics before it, this one, and the epics after it](pictures/epic-page.webp)

The line across the top is the epic's **route**. This epic stands in the middle. What has to come first is on its left, and what waits for it is on its right. Press any of them to open it.

Each small square is one part, which is an item of its own. Green is shipped, blue is being worked on, and gray is still to do. So a big epic looks big, and you see at once how far it is. Vantage counts this from the parts, so nobody has to type it.

The line between two epics tells you about the wait:

- **Green**: the wait is over.
- **Blue dots**: something there is still waited for. Point at the epic to read which parts.

Under the route, **Before it can finish** names the work of other epics that must ship first.

### See where it fits {#where-it-fits}

![The same epic among every epic of its program](pictures/epic-program.webp)

Under the card, choose how far out you want to look:

1. **This epic** lists its parts, in the order they will be done.
2. **Neighbors** shows the epics right before it and right after it, with their parts grouped by the part of the product they change.
3. **Program** shows every epic of this program at once.
4. **All programs** shows every epic in every program you can open.

This epic stays marked at every step. Point at a square to read its name, or press it to go there.

## Split a large piece of work

An item that needs more than six hours is too large. Give it parts, and it becomes an epic.

![Add a part to an epic](pictures/practices/add-a-part.json)

1. [Make an item](view:items) for each part.
2. Open the large one and press **+ Add a part**.

   ![Adding a part to an epic by its key](pictures/epic-add.webp)

3. Type the key of the part and press **Add part**.

It is quicker to ask Sprout: "Split this into parts, and show me before you make them."

### When the large piece is already in an epic {#already-in-an-epic}

An epic never sits inside another epic. So an item in an epic can hold small tasks, and nothing bigger. If you file a feature or a bug under it, Vantage says no and tells you which epic to use.

- **Most of the time**, put the new work in the same epic, beside the large item.
- **If the large item is really an epic of its own**, take it out of its epic first. Then link the old epic to it with **Blocked by**, so Vantage does not finish the old one before it.

---

## Split it well

- Each part should be useful by itself when it is done.
- If one part has to come first, link the others to it with **Blocked by**.
- Do not make a part for "testing" or "cleaning up". Those belong in each part's **Done when**.
- An epic can touch more than one domain. That is normal.

## Take a part out

Press the three dots beside the part, then **Detach**. The part stays as an item. It only stops being counted here.

## Split it between teams {#teams}

An epic that several teams work on can say how much of it each team should take.

1. Open the epic and find **Teams**, under its parts.
2. Press **Set shares**. If only one team works on it, press **+ Split it between teams**.
3. Type a percent for each team. Together they can be 100 at most.
4. Press **Save shares**.

![The teams on an epic, with what each was given and what it spent](pictures/epic-teams.webp)

The bar shows how much of the agents' time went to that team so far. The mark on it is the share you planned. The bar turns red when the team has spent more than its share.

Shares are only a plan. They do not stop anyone, and they do not start anything. When an item moves to another team, the hours already spent stay with the team that spent them.

Under each bar, the page says how many parts that team still has, and what their [forecast](view:forecasts) is based on.

## When every part was dropped

An epic whose parts were all dropped is not finished, because nothing came of it. It stays open, and its owner gets a question in the Inbox: drop it, keep it open, or say it is done. If you want to keep it, add the parts it still needs.

## Join work to a feature

A feature is one thing a person can do in your product, such as "Reprint a label". When items name the feature they change, you can see every open bug in it at once.

1. Open the item and press **More details**.
2. Press **Name its feature** and pick one or more.

   ![Picking the feature that an item changes](pictures/epic-feature.webp)

3. If no feature fits, press the name of a domain under the list.

The list of domains and features comes from your code. The people who build the product keep it in a file beside the code. When a feature is taken out of the product, it leaves the list too.

An epic names no feature. Its domains are read from its parts.

## Set a date that many things work toward

A **milestone** is a day that matters, such as the start of the holiday sale.

![A milestone, with the work that has to be done for it](pictures/milestone-page.webp)

Items and epics can work toward it. They are listed at the right. If one of them will be too late, the milestone is marked at risk, and you are told early.

To make one, ask Sprout: "Make a milestone called Holiday sale for November 20, and link the label work to it." The space's [Overview](view:spaces) shows the milestones that are at risk.

## Start the same work again

If you do the same set of steps each time, such as opening a store, open the finished epic, press the three dots, and press **Start one like this**. You get a copy with all of its parts, as new work.

```quiz
- word: milestone
  means: 'A day that matters, which work can aim at'
- ask: 'Which of these is an epic?'
  right: 'Ship with the new postal service'
  wrong:
    - 'Shipping'
    - 'Shipping improvements, for good'
  why: 'An epic is finished one day. What lasts is a domain.'
  part: 'Tell an epic from a domain'
- ask: 'An item will take more than six hours. What do you do?'
  right: 'Give it parts, so it becomes an epic'
  wrong:
    - 'Give it the size XL twice'
    - 'Start it early'
  why: 'Ask Sprout to split it, and to show you first.'
  part: 'Split a large piece of work'
- ask: 'Who says how far an epic is?'
  right: 'It is counted from its parts'
  wrong:
    - 'Its owner types it'
    - 'A lead, once a week'
  why: 'Each small square is one part. A green one has shipped.'
  part: 'Read an epic'
- ask: 'Where does "testing" belong when you split an epic?'
  right: 'In the Done when list of each part'
  wrong:
    - 'In a part of its own, at the end'
    - 'In the title of the epic'
  why: 'Each part should be useful by itself when it is done.'
  part: 'Split it well'
```
