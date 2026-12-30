## Open the work of a space

Open the space and press **Work** in its menu.

![The work of a space, as a list of what can start](pictures/lists-list.webp)

It opens on **What can start**. The rows are in groups: what can start now, what is blocked, and what is in progress. Press a row to open the item beside the list.

This is [the work list](view:work-list) you know from Orchestrate, with the work of this one space.

## Switch what you see

The names at the left are ready-made lists. On a phone, press the name at the top.

| List | What is in it |
|---|---|
| What can start | Open work, grouped by whether anything is in its way |
| Incoming | What was added in the last seven days |
| Mine | What you hold |
| Everything, with finished | All of it, with finished work too |

[The work list](view:work-list#views) explains the others.

## Narrow the list

Do it here first. Then do it in your own space.

![See the work of one person](pictures/practices/see-one-persons-work.json)

1. Press **Filter**, then pick what to filter by, such as **Owner**.
2. Tick one or more. The number beside each says how many items it leaves.

   ![The Filter menu on Owner, with a count beside each name](pictures/lists-filter.webp)

3. The choice shows above the list. Press the small cross on it to take it off.

To find words in a title, type them in the box at the top of the same menu.

## See it as a board

Press **Board** at the top right. Each column is a stage. Drag a card to the next column to move it.

![The same work as a board](pictures/lists-board.webp)

Some moves ask for something first, such as a client or a note. A small form opens when you drop the card. Fill it in and send it, and the card moves. Close it, and the card stays where it was. [Ask for fields on a move](view:kinds#ask-for-fields-on-a-move) shows one.

If the item may not go there yet, the card goes back and tells you what is missing. A card can only reach Done with its [proof](view:proof).

---

## Show more or less in each row

Above the list, **Group** gathers rows, for example by owner. **Display** picks which row comes first, how tall the rows are, and which facts you see.

![The Display menu, open over the list](pictures/lists-display.webp)

These choices are for you alone. If you may write in the space, **Set this for everyone in the space** makes your choice the first one that others see.

## Change what a board shows

A board has its own controls above the columns.

- Press a word such as **Owner** to filter, or type in the search box.
- **S**, **M**, and **L** set how much each card shows.
- **Display** picks which facts the cards show.
- **Lanes** splits the cards into rows, for example one for each person.

## Change many items at once

1. Point at a row and tick the box at its left. On a phone, press **Pick** first.
2. Use the bar that comes up at the foot.

   ![Two items ticked, with the bar that acts on both](pictures/lists-tick.webp)

You can put them in a plan, start them, set one thing on all of them, or set them aside. Vantage changes the ones it can, and says which it could not and why.

## Keep a list you use often

1. Narrow the list the way you want it.
2. Press **+ Save this view**, type a name, and pick who sees it: **Just me** or **Everyone in the space**.

   ![A list being saved under a name](pictures/lists-save.webp)

3. Press **Save**. It shows under **Yours** from now on.

Views that the whole space sees are made by its leads. If you are not one, your view is sent to them as a suggestion.

## Type a filter

The box at the top of the **Filter** menu takes exact filters. Write a name, a colon, and a value, then press Enter. Put several next to each other to combine them. On a board, use the search box.

| Type | You get |
|---|---|
| `owner: me state: open` | Your open items |
| `is: blocked` | Work that waits for something |
| `due: soon` | Work with a date coming up |
| `type: bug size: S` | Small bugs |
| `updated: -7d` | What changed this week |
| `tag: security` | Items with that tag |
| `-owner: me` | Everything that is not yours. A minus sign means "not". |
| `owner: none or size: none` | Either one |

The same words work in the search at the top of every page, on dashboards, and in a page that shows a list.

## Tags

A tag is a word for something that cuts across all work, such as `security`. The space's leads keep the list of tags. Press a tag on an item to put it on or take it off. Then filter with `tag:`.

## The lineup

**Lineup**, at the top right, is the same list in the order people and agents take the work. Drag a row to change its place. [The roadmap](view:roadmap#change-what-comes-first) explains it.

![The lineup of a space](pictures/lists-lineup.webp)

```quiz
- ask: 'What does a minus sign do in a filter, as in `-owner: me`?'
  right: 'It means not'
  wrong:
    - 'It sorts from low to high'
    - 'It takes the item off the list for good'
  why: 'That filter shows everything that is not yours.'
  part: 'Type a filter'
- ask: 'You drag a card to the next column, and it goes back. Why?'
  right: 'Something is missing for that step'
  wrong:
    - 'Only an admin may drag'
    - 'The board is full'
  why: 'The card tells you what is missing. It reaches Done only with its proof.'
  part: 'See it as a board'
- ask: 'You use the same filter every day. What do you press?'
  right: 'Save this view'
  wrong:
    - 'Pin to a dashboard'
    - 'Set aside'
  why: 'It shows under Yours from then on.'
  part: 'Keep a list you use often'
- ask: 'You want to give ten items one owner. What is the quick way?'
  right: 'Tick them, and use the bar at the foot'
  wrong:
    - 'Open each one'
    - 'Make them one item'
  why: 'Vantage changes the ones it can, and says which it could not and why.'
  part: 'Change many items at once'
```
