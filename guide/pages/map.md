## Open the map

1. Press **Orchestrate** on the left.
2. Press the **Map** tab.

![The map, with a box for each program and a tile for each epic](pictures/map-page.webp)

Each large box is a program. Each tile in it is an epic. The more open work an epic has, the larger its tile. Work that belongs to no epic has a tile of its own, called **In no epic**.

Under **State**, blue shows where to start: up to three epics in each program that can start whole today. They are the same ones you see when you [open the program](#order).

The line at the foot of the map says what each color means. Under **State**:

| Color | What it means |
|---|---|
| Gray | **Not started** |
| Green | **Being built**: somebody works on it now |
| Brown | **Stopped**: someone started it, and now nobody works on it or it waits for your answer |
| Blue | **Start here**: it can start whole today |
| Brown with a blue edge | **Pick up again**: it stopped, and it is a good one to go on with now |

A tile with room for words says the same, such as **Pick up again: 5 parts, 1 stopped**.

## See what is in a tile

Press the tile. A card opens beside it, and nothing moves.

![The card of one epic, with what is in it and what you can do](pictures/map-tile.webp)

The card counts the work: how much needs you, how much is being built, how much has nobody on it, and how much has not started. Under that it says which plans the work is in.

| Press | What happens |
|---|---|
| **Look inside** | The epic takes the whole map, with a tile for each item |
| **See them as a list** | Opens the same items in [the work list](view:work-list) |
| **Make a plan from** them | Makes a new plan with the items that are in no plan |
| **Add** them **to a plan** | Puts those items in a plan you have |
| **Put this first** | Makes the other epics [wait for this one](#put-an-epic-first) |
| **Open its page** | Opens the epic |

## See what holds up what

Point at a tile. On a phone, press it.

![Lines from one tile to the work it frees](pictures/map-point.webp)

- **Red** lines come from the work it waits for.
- **Blue** lines go to the work it frees when it is done.

A tile with many blue lines is a good one to finish first.

---

## See the order of one program {#order}

Press the name of a program. Its epics are now in columns, in the order they can start.

![One program, with its epics from Start now to Last](pictures/map-order.webp)

- A blue epic, or one with a blue edge, can start whole today.
- Each column opens when the one before it has shipped.
- The small line in a tile says how many parts it has, and how much work waits behind it.

Press **All programs** at the top to go back.

## Put an epic first {#put-an-epic-first}

Do it here first. Then do it in your own space.

![Put an epic first](pictures/practices/put-an-epic-first.json)

1. Press its tile.
2. Press **Put this first**. The line under it says what would wait.

   ![The card of an epic, with Put this first marked](pictures/map-first.webp)

3. If you change your mind, press **Undo**.

The other epics of the program that nobody has started now wait for this one. What this epic needs itself does not wait.

## Color the map

Under **Color by**, choose what the color tells you.

![The map colored by how much of each epic is blocked](pictures/map-color.webp)

| Color by | What it shows | Use it to find |
|---|---|---|
| **State** | Where the work stands | What is moving and what is not |
| **Sitting** | How long since anything in the epic was finished | Epics everyone forgot |
| **Blocked** | How much of it waits for other work | Where to remove a blocker |
| **Friction** | How often agents hit a problem there in the last 30 days | Work that is unclear or broken |
| **Done by** | When its plan is likely done | What finishes this week, and what has no date |

The line at the foot of the map changes with your choice, and says what each color means. In every choice but **State**, a blue edge marks the epics to start.

Point at a choice's name to read what it shows.

The bar at the bottom of a tile is all its open work. Green is the part that somebody builds now. Blue is the part that is in a plan but has not started. The rest has no color.

## Look at part of it

| To see | Do this |
|---|---|
| [One program](#order) | Press its name. It takes the whole map |
| Only some work | Press **Filter** and choose, as in [the work list](view:work-list#filters) |
| Other people's work | Change **Mine** to **Ours** or **Everything** |

To go back, press **All programs** or the browser's Back button.

## Plan from the map

1. Tick the box in the corner of each tile you want.
2. Use the bar at the bottom, as in the work list. It counts every open item in the tiles you ticked.
3. Press **Plan these**.

An item that is already in another plan stays there. The bar says how many it left out.

## Compare teams

**By team**, at the bottom of the page, counts what each team has open and how much of it is being built. A department counts the teams under it.

Use it to see where the work is. It does not say who is slow, because it does not know how hard the work is.

```quiz
- ask: 'A brown tile on the map has a blue edge. What does it mean?'
  right: 'Work on it stopped, and it is a good one to pick up again'
  wrong:
    - 'It is late'
    - 'Somebody is building it now'
  why: 'Brown means someone started it and nobody works on it now. Blue marks where to start.'
  part: 'Open the map'
- ask: 'You point at a tile and see many blue lines. What does it tell you?'
  right: 'Much other work is free once it is done'
  wrong:
    - 'It waits for a lot of work'
    - 'It has many owners'
  why: 'Red lines come from the work it waits for. A tile with many blue lines is a good one to finish first.'
  part: 'See what holds up what'
- ask: 'You press "Put this first" on an epic. What changes?'
  right: 'The program''s epics that nobody has started wait for it'
  wrong:
    - 'It starts at once'
    - 'All other work stops'
  why: 'What this epic needs itself does not wait. Undo takes it back.'
  part: 'put an epic first'
- ask: 'How do you find the epics everyone forgot?'
  right: 'Color the map by Sitting'
  wrong:
    - 'Look for the smallest tiles'
    - 'Color the map by Done by'
  why: 'Sitting shows how long since anything in the epic was finished.'
  part: 'Color the map'
```
