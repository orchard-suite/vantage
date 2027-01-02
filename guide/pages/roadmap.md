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

Do it here first. Then do it in your own space.

![Move work from Later to Next](pictures/practices/move-later-to-next.json)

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
2. Drag a row up or down. The line shows where it will land.

   ![The Lineup, with a row being dragged to a higher place](pictures/road-drag.webp)

To do this without dragging, tick the row and press **Set**, then **Lineup**. Choose **First**, **Last**, or **Out of the lineup**. This is also how you move many items at once.

![The Set menu on Lineup, with First, Last, and Out of the lineup](pictures/road-sheet.webp)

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

## Read the Lineup

A program keeps one order for all of its work. It is called the **lineup**. The **Lineup** in **Work** is the work list in that order, so the first row is what comes first.

![The Lineup, with each item's place and how it stands](pictures/road-lineup.webp)

The end of each row says how the item stands.

| It says | What it means |
|---|---|
| **Start** | It can start now |
| **after** an item | It is passed over until the other item is done. Move that one up if this one matters more |
| **Answer** | It waits for your answer. Press it to read the question |
| **Being worked on**, or what an agent is doing | It has started |

If the space has no lineup yet, the **Lineup** button is not there. Ask the program's steward to set one.

## See what is next in each epic

1. In **Work**, press **List**.
2. Press **Group**, then **Epic**.

![The work grouped by epic, with how many can start now in each](pictures/road-next.webp)

The epics stand in the order they can start, and each one says how many of its items can start now.

## See if the work will be late

The bar at the top of **Overview** shows the running sprint and the day it is likely to be done. If a milestone may miss its date, a card under the bar says so. Press **See the path** to see [which items decide the date](view:forecasts).

![The sprint bar, and a card that says one milestone is at risk](pictures/road-risk.webp)

## When no sprint is open

The Lineup panel shows the space's epics instead of its items. An epic takes its group from its open work. If any of that work is in a running plan, the epic shows under **Now**. Epics with no planned work are counted under **No time yet**.

## Go up and down the levels

An epic is made of parts, and a part can have small tasks of its own. A roadmap shows one place in that tree. The bar at its top says where you are and takes you up or down.

1. Open an epic and press **Open in plan**, under its title.
2. Look at the bar at the top.

![The bar at the top of a roadmap: where you are, and the types of work in it](pictures/road-levels.webp)

- **The names at the left** are what this work is part of. Press one to go up to it.
- **The types of work**, such as **Epics** or **Tasks**, are what is in it at any depth. Press one to see only that type. **All levels** brings the rest back.
- **Open one** lists the parts that have parts of their own. Press one to go down into it.

The address changes with each press. Copy it, and whoever opens it sees the same level.

## Look back at finished work

Scroll the timeline to the left. Finished work is behind the line for today, in a paler color, and more of it comes in as you go back, to the first item that was ever finished. You can also press **Earlier** at the foot.

![A timeline with finished work in a paler color, before the line for today](pictures/road-past.webp)

On a page that shows **Epics**, press an epic to open its lists. **Shipped** starts with the newest ten. Press **Show** at its foot to bring in the earlier ones.

## See several teams on one timeline {#teams}

When more than one team works on an epic, you can give each team its own lane.

1. Open the epic and press **Open in plan**, under its title.
2. Press **Lanes** at the bottom, then **Team**.

![A timeline with a lane for each team, and each team's hours under its work](pictures/road-teams.webp)

- **The bars at the bottom of a lane** are the hours of work that team has in each week.
- **The line across them** is the hours a week the team says it can do. The part of a bar above the line is red: the team has more work than hours that week.
- **A line between two lanes** joins work to what it waits for. It is red when the first piece is likely to be done after the second one should start.

If a team says **states no hours a week**, [set its hours](view:roadmap#hours) to see the line.

The **Lanes** menu can also use the owner, the state, the size, and other labels. **Epic** brings the usual lanes back.

To plan how much of an epic each team takes, [split it between teams](view:epics#teams).

## See if an owner has too much work {#hours}

A team or a program can say how many hours of work it can do in a week. The roadmap then adds up the work that owner has in **Now** and shows both numbers under the group.

![The Now group, with the owner's hours under it](pictures/road-hours.webp)

If the line is red, the owner has more work than hours. Move some work to a later plan, or give it to someone else.

- The hours come from the size of each item, and how long work of that size took before.
- An item with no size is counted apart, as **not sized**. Give it a size so that it counts.
- The total includes the owner's work in other spaces that you can open.

To set the hours, ask Sprout: "This program has 40 hours a week." Only its steward, a steward above them, or an admin can change them.

## Put a roadmap on a page

You can show a roadmap to people who do not open the space every day. Ask Sprout: "Make a page with this program's roadmap." It draws the epics as bars on a calendar, with the milestones. The picture follows the work, so nobody has to redraw it.

To take it into a meeting, ask for a slide instead.

![What a roadmap shows](view:slides-the-roadmap)

## Who can change the order

The program's steward, a steward above them, or an admin. Everyone who can open the space can see the roadmap.

```quiz
- word: roadmap
  means: 'What a program does now, next, and later'
- word: lineup
  means: 'The one order a program keeps for all its work'
- ask: 'How do you move an item from Later to Next?'
  right: 'Add it to a plan that has not started'
  wrong:
    - 'Change its priority'
    - 'Drag it on the item''s page'
  why: 'You do not pick the group. Vantage reads it from the plan the item is in.'
  part: 'Move work from Later to Next'
- ask: 'What does Now hold?'
  right: 'The open work in the plan that is running'
  wrong:
    - 'The work with the highest priority'
    - 'What was added today'
  why: 'A plan that has not started shows under Next.'
  part: 'Open the roadmap'
- ask: 'Where do people and agents take work from?'
  right: 'The top of the lineup'
  wrong:
    - 'The newest items'
    - 'Any item with a due date'
  why: 'Drag a row up or down to change the order.'
  part: 'Change what comes first'
- ask: 'A row in the lineup says "after" and another item. What happens to it?'
  right: 'It is passed over until that one is done'
  wrong:
    - 'It is dropped'
    - 'It starts anyway'
  why: 'Move that other one up if this one matters more.'
  part: 'Read the Lineup'
```
