## Open the list

1. Press **Orchestrate** on the left.
2. Press the **Work** tab.

![The work list, with views on the left and items on the right](pictures/work-page.webp)

Each row is one open item. The rows stand in groups: what needs you, what can start now, what is blocked, and what is in progress. The end of a row says what you can do with it now, or what it waits for.

Press a row to open the item beside the list. Press the button at the end to act on it, such as **Start**.

A space's **Work** page is this same list, for that space alone.

## Start the next epic {#start-here}

Press **Start here**, above the list. It names the epics to do next: the first ones in your order that wait on no other work.

![Start here, open: two epics that can run side by side](pictures/work-start.webp)

Press the blue button to give out all of their parts. A part that has to wait starts by itself later. To start only some of them, press **Pick**. When only one epic can start, the box says why it is first, and the button says **Start epic**.

## Choose a view {#views}

A view is a list with its filters already set. Press one on the left.

| View | What it shows |
|---|---|
| **What can start** | All open work, in groups by what can happen to it now |
| **Needs you** | Work that has stopped until you act |
| **Just came free** | Work whose blocker has just been removed |
| **Started, nobody on it** | Work someone began and nobody is doing now |
| **Incoming** | What was added in the last seven days, day by day |
| **In no plan** | Work you have not planned yet |
| **Bugs** | Items of the type Bug |
| **No type yet** | Items nobody sorted |
| **Requests** | What other people asked for, with [the one to answer first](view:work-the-desk#queue) at the top |
| **Requests that need a look** | Requests from an email where [something is still blank](view:work-the-desk#needs-a-look) |
| **Everything open** | All open work, newest first |
| **Everything, with finished** | All of it, with finished work too |

The arrow beside **Views** folds the views away. In a space, you also get **Mine**: the work you hold there.

## Narrow the list {#filters}

Do it here first. Then do it in your own space.

![Find the work of one size](pictures/practices/find-one-size.json)

1. Press **Filter**, or the **/** key.
2. Pick what to filter by on the left, such as **Type**.

   ![The Filter menu, with the types and how many items have each](pictures/work-filter.webp)

3. Tick one or more choices on the right. The number beside each says how many items it leaves.
4. Pick another line on the left to narrow it more.

An item has to match every filter you add. If you tick two choices in one filter, it has to match either of them. To take a filter off, press the cross on it.

To look for a word in the titles, type it in the box at the top of the menu. The same box takes a [typed filter](view:lists#type-a-filter).

## Act on many items at once {#many}

1. Point at a row and tick the box that shows at its left. A bar opens at the bottom.

   ![Two items ticked, and the bar at the bottom](pictures/work-pick.webp)

2. Press what you want to do.

| Button | What it does |
|---|---|
| **Plan these** | Makes a new [plan](view:plans) with them |
| **Add to a plan** | Puts them in a plan you have |
| **Start** | [Starts an agent](view:start-work) on each one that can start |
| **Set** | Changes one thing on all of them, or [asks your chief of staff](view:chief-of-staff) about them |
| **Set aside** | Puts them out of the way until you bring them back |

To tick a whole run of items, tick the first, hold Shift, and tick the last.

![Pick items from the list, plan them, and start the plan](films/plan-a-batch.mp4)

---

## Change one thing on many items

1. Tick the items and press **Set**.
2. Choose what to change: **State**, **Type**, **Priority**, **Size**, **Owner**, **Tag**, **Lineup**, **Hand to my agents**, or **Another label**.
3. Choose the new value.

![The Set menu, with the states it can set](pictures/work-set.webp)

Vantage changes the items it can and tells you which it could not, and why. For example, it does not close an item whose proof is missing.

## Choose whose work you see

![The menu that says whose work to show](pictures/work-whose.webp)

| Choice | What you see |
|---|---|
| **Mine** | Work that names you: you own it, asked for it, work on it, or have to act on it |
| **Ours** | All open work in the spaces you are a member of |
| **Everything** | All open work in every space you can open |

Beside it, **All programs** narrows the page to one program. Both choices also apply to **Plans** and **Map**.

## How Vantage picks the next epic {#next-epic}

An epic is named only when it can start today. All it needs is inside it, already shipped, or being built. Of those, the one that the most other work waits for comes first.

If several can start, you see up to three. Press **Start both** or **Start all** to begin them together, or **Pick** to choose.

To choose the order yourself, [put an epic first](view:map#put-an-epic-first) on the map.

If you see **Check order**, more than half of the parts do not say what they wait for, so the order may be wrong. Press it, and your [chief of staff](view:chief-of-staff) reads the work and adds the links that are missing.

## Choose how the list looks

**Group** picks how the rows are gathered, for example by epic, by plan, or by the day they were added. Grouped by epic, the epics stand in the order they can start.

**Display** holds the rest.

![The Display menu, with the order, the row size, and the columns](pictures/work-display.webp)

- **Sort by** picks which row comes first. With **Lineup** you can also drag the rows into [the order of the roadmap](view:roadmap).
- **Row size** makes the rows taller.
- **Columns** picks which facts each row shows. On a wide list, press a column's name over the rows to sort by it, and press it again to turn the order around.

| Column | What it holds |
|---|---|
| **Type**, **Priority**, **Size**, **Tags** | What people set on it |
| **State** | What is happening to it now |
| **In plan**, **Epic**, **Program** | Where it belongs |
| **Filed by**, **Filed** | Who added it, and when |
| **Updated**, **Since it moved** | When it last changed, and how long it has stood where it is |
| **Waits on**, **Frees** | What must finish first, and how many items it holds up |
| **Asker group**, **Time left** | For a request: which group the person is in, and [how long the team has](view:set-up-a-desk#promises) |
| **Due**, **Forecast** | The date it is promised for, and the date it will probably be done |

Vantage remembers what you choose for each view. **Back to how it came** undoes it.

## Save a view

1. Filter the list the way you want it.
2. Press **+ Save this view** and give it a name.

   ![A view being saved, with who sees it](pictures/work-save.webp)

3. In a space, pick who sees it: **Just me** or **Everyone in the space**.
4. In **Orchestrate**, tick **Show it in Plans** to make plans from it later.
5. Press **Save**.

It appears under **Yours**. A view you show in **Plans** offers its next items there, and one press turns them into a plan.

## What the groups mean {#states}

| Group | What it means |
|---|---|
| **Needs you** | It has stopped until you act |
| **Can start now** | Nothing blocks it. Press **Start** to give it to an agent |
| **Blocked** | It needs something first. The end of the row names the item it comes after |
| **In progress** | A person or an agent is on it, or it waits for its turn |
| **New requests** | Someone asked for it, and nobody has answered yet |
| **Set aside** | Someone put it down on purpose |

## Find work that is out of the way

**Set aside** holds work a person put down on purpose. It is not ready until someone picks it up again. **Found by machines** holds things automatic checks noticed that nobody has looked at. Neither counts in the other views.

To see finished work, press **Everything, with finished**.

```quiz
- ask: 'The end of a row says Start. What does that tell you?'
  right: 'Nothing is in its way'
  wrong:
    - 'Someone is on it now'
    - 'It is late'
  why: 'The end of a row says what you can do with it now, or what it waits for.'
  part: 'Open the list'
- ask: 'You tick two choices in one filter. Which items do you see?'
  right: 'Those that match either of them'
  wrong:
    - 'Only those that match both'
    - 'None'
  why: 'An item has to match every filter you add, and any one of the choices in it.'
  part: 'filters'
- ask: 'How do you tick a whole run of items?'
  right: 'Tick the first, hold Shift, and tick the last'
  wrong:
    - 'Press the name of the group twice'
    - 'Drag the bar at the foot'
  why: 'Then use the bar to act on all of them.'
  part: 'many'
- ask: 'The view "Started, nobody on it" is not empty. What is in it?'
  right: 'Work someone began and nobody is doing now'
  wrong:
    - 'Work that has no owner yet'
    - 'Work that waits for an answer'
  why: 'It is a good list to read when something has gone quiet.'
  part: 'views'
```
