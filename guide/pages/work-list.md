## Open the list

1. Press **Orchestrate** on the left.
2. Press the **Work** tab.

![The work list, with views on the left and items on the right](pictures/work-page.webp)

Each row is one open item. Press its title to open it. The line under a title says who started it, and who has to act next.

## Start the next epic {#start-here}

**Start here** names the epic to do next, and says why.

![Start here, above the list, with the button that starts the whole epic](pictures/work-start.webp)

Press **Start epic** to give out all of its parts. A part that has to wait starts by itself later. The arrow folds this box to one line.

## Choose a view {#views}

A view is a list with its filters already set. Press one on the left.

| View | What it shows |
|---|---|
| **Everything open** | All open work |
| **Needs you** | Work that has stopped until you act |
| **Just came free** | Work whose blocker has just been removed |
| **Started, nobody on it** | Work someone began and nobody is doing now |
| **In no plan** | Work you have not planned yet |
| **Bugs** | Items of the type Bug |
| **No type yet** | Items nobody sorted |
| **Requests** | What other people asked for |

## Narrow the list {#filters}

1. Press **Filter** and pick what to filter by, such as **Type**.

   ![The Filter menu, with the types and how many items have each](pictures/work-filter.webp)

2. Tick one or more choices. The number beside each says how many items have it.
3. Add another filter to narrow it more.

An item has to match every filter you add. If you tick two choices in one filter, it has to match either of them. To take a filter off, press the cross on it.

## Act on many items at once {#many}

1. Tick the box beside each item. A bar opens at the bottom.

   ![Two items ticked, and the bar at the bottom](pictures/work-pick.webp)

2. Press what you want to do.

| Button | What it does |
|---|---|
| **Plan these** | Makes a new [plan](view:plans) with them |
| **Add to a plan** | Puts them in a plan you have |
| **Start now** | [Starts an agent](view:start-work) on each one |
| **Set** | Changes one thing on all of them |
| [Ask my chief of staff](view:chief-of-staff) | Opens a chat about them |

To tick a whole run of items, tick the first, hold Shift, and tick the last.

![Pick items from the list, plan them, and start the plan](films/plan-a-batch.mp4)

---

## Change one thing on many items

1. Tick the items and press **Set**.
2. Choose what to change: **State**, **Type**, **Priority**, **Size**, **Tag**, **Assign to**, **Hand to agents**, **Set aside**, or **Lineup**.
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

## Choose the columns

1. Press **Columns** and tick what you want to see.

   ![The Columns menu](pictures/work-columns.webp)

2. Press a column's heading to sort by it. Press it again to turn the order around.

| Column | What it holds |
|---|---|
| **Key** and **Title** | The item's short code and its name |
| **Ref** | Its number in another tool, such as Jira |
| **Type**, **Priority**, **Size**, **Tags** | What people set on it |
| **State** | What is happening to it now |
| **Built by** | Who does it: an agent or a person |
| **In plan** | The plan it is in |
| **Program**, **Epic** | Where it belongs |
| **Asked by** | Who asked for it |
| **Waits on**, **Frees** | What must finish first, and what it holds up |
| **Lineup** | Its place in the [order of the roadmap](view:roadmap) |
| **Changed**, **Filed** | When it last changed, and when it was made |

**Group** gathers the rows under headings by program, epic, state, plan, when it is planned, or type. Grouped by epic, the epics stand in the order they can start.

## Save a view

1. Filter the list the way you want it.
2. Press **+ Save this view** and give it a name.
3. To make plans from it later, tick **Show it in Plans**.

It appears under **Yours**. A view you show in **Plans** offers its next items there, and one press turns them into a plan.

## What the State column says {#states}

| State | What it means |
|---|---|
| **Ready** | Nothing blocks it |
| **Waiting** | It needs other work first, or a free agent |
| **Needs you** | It has stopped until you act |
| **Building** | A person or an agent is on it |

## Find work that is out of the way

**Set aside** holds work a person put down on purpose. It is not ready until someone picks it up again. **Found by machines** holds things automatic checks noticed that nobody has looked at. Neither counts in the other views.

Finished work is not on this page. Look in the space's **Work**, or in a finished plan.
