## Open the roadmap

1. Press **Spaces** and choose your program's space.
2. Press **Overview**.

   ![The space's menu, with Overview marked](pictures/road-open.webp)

The **roadmap** is the **Lineup** panel on the right side of the page. It has three groups:

![The Lineup panel with its three groups numbered](pictures/road-panel.webp)

1. **Now** is the open work in the [sprint](view:plans#sprints) that is running. Items that need you come first.
2. **Next** is the work in a [sprint](view:plans#sprints) that is planned but not started.
3. **Later** is all other open work. The highest priority comes first.

Each group shows its first four items. Press an item to open it. Press **Orchestrate** to see all of them.

## How an item gets into a group

You do not pick the group on the item. Vantage reads it from [the plan](view:plans) the item is in, so you move an item by changing its plan.

| The item is in | It shows under |
|---|---|
| A plan that is running | **Now** |
| A plan that has not started | **Next** |
| No plan | **Later** |

## Move work from Later to Next

1. In the space, press **Orchestrate**, then the **Work** tab.
2. Tick the box beside each item you want to move. A bar opens at the bottom of the page.
3. Press **Add to a plan**.

   ![The work list with one item ticked and Add to a plan marked](pictures/road-pick.webp)

4. Choose a plan that says **Ready to start**. To make one, choose **New plan**.

   ![The menu of plans, with Sprint 4 marked](pictures/road-add.webp)

The item now shows under **Next**.

## Move work from Next to Now

The items in a plan move to **Now** together, when you start the plan.

1. In **Orchestrate**, press the **Plans** tab and open the plan.
2. Press **Refresh**. An agent checks each item and says what to change.
3. Press **Start**. The button says **Start anyway** until you have refreshed the plan.

![A plan that has not started, with Refresh and Start anyway marked](pictures/plan-draft.webp)

To move one item to **Now** without starting another plan, add it to the plan that is already **Running**.

## Change what comes first

People and agents take work from the top of the list. To change the order:

1. In the space, press **Work**, then **Lineup**.
2. Drag a card up or down in its column.

   ![A card being dragged above another in the To do column](pictures/road-drag.webp)

To do this without dragging, press the card. Then press **Move up** or **Move down**.

![The card's panel with Move up marked](pictures/road-sheet.webp)

---

## What the word beside an item means

Each row in the Lineup panel ends with a word. The word depends on the group.

| Group | Word | What it means |
|---|---|---|
| Now | **needs you** | The work has stopped until you answer or approve something |
| Now | **building** | A person or an agent is working on it |
| Now | **ready** | Nothing blocks it. It can start |
| Now | **waiting** | It waits for something else, such as another item |
| Next | **size S**, **M**, or **L** | How big the work is |
| Later | a priority | The priority set on the item, or **no priority** |

## See where one item is planned

Open the item. **Planned for**, on the right, names its group and its plan.

![An item's details, with Planned for marked](pictures/road-planned.webp)

## Read the Lineup tab

A program keeps one order for all of its work. It is called the **lineup**. The **Lineup** tab in **Work** shows who is working on what, and what can start next.

![The Lineup tab with its four parts numbered](pictures/road-lineup.webp)

1. **In flight** lists the work that has started, and who has each item.
2. **Next** gives the next item that can start in each epic.
3. **To do** holds work that has not started, in order.
4. **Doing** holds work that has started.

### Why an item was skipped

When the first item in an epic cannot start, Vantage skips it and says why beside the epic.

![The Next part, with skipped items and the reason for each](pictures/road-next.webp)

| It says | What to do |
|---|---|
| **held by** a person | Someone already has it. Ask them, or wait |
| **waits on** an item | Finish the other item first. Move it up if this one matters more |
| **waits on the answer to its question** | Open the item and answer the question |

## Put many items in order at once

1. In **Orchestrate**, press **Work**.
2. Press **Columns** and tick **Lineup**.

   ![The Columns menu, with Lineup marked](pictures/work-columns.webp)

3. Press the **Lineup** heading to sort by it. Then drag rows into the order you want.

To move items straight to one end, tick them and press **Set**, then **Lineup**. Choose **First**, **Last**, or **Out of the lineup**.

## See if the work will be late

The bar at the top of **Overview** shows the running sprint and the day it is likely to be done. If a milestone may miss its date, a card under the bar says so. Press **See the path** to see [which items decide the date](view:forecasts).

![The sprint bar, and a card that says one milestone is at risk](pictures/road-risk.webp)

## When no sprint is open

The Lineup panel shows the space's epics instead of its items. An epic takes its group from its open work. If any of that work is in a running plan, the epic shows under **Now**. Epics with no planned work are counted under **No time yet**.

## Put a roadmap on a page

You can show a roadmap to people who do not open the space every day. Ask Sprout: "Make a page with this program's roadmap." It draws the epics as bars on a calendar, with the milestones. The picture follows the work, so nobody has to redraw it.

To take it into a meeting, ask for a slide instead.

![What a roadmap shows](view:slides-the-roadmap)

## Who can change the order

The program's steward, a steward above them, or an admin. Everyone who can open the space can see the roadmap.
