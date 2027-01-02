## What a plan is

![What a plan is, and how a sprint differs](view:slides-plans-and-sprints)

An [epic](view:epics) says what belongs together. A plan says what you will do now, and it can hold work from any epic. Work that is in no plan is called the **backlog**.

## Make a plan

1. Press **Orchestrate** on the left, then **New plan**.

   ![The New plan box](pictures/plan-new.webp)

2. Say what you want done, such as "The open bugs, highest first, about 3 hours".
3. Press **Draft it**. An agent looks through your open work and fills the plan. This takes a minute or two.
4. Read what it chose. Nothing has started.

You can also fill it yourself. Under **Or start from**, pick one:

| Start from | What goes in the plan |
|---|---|
| **A view** | The next items from a list you saved |
| **An epic** | All of [one epic's open items](#from-an-epic) that are in no other plan |
| **Work I pick** | The items you tick in [the work list](view:work-list) |
| **Empty** | Nothing. You add items one at a time |

## Add work to it

Do it here first. Then do it in your own space.

![Add work to a plan](pictures/practices/add-to-a-plan.json)

1. Open the plan and press **Add work**.

   ![A plan with the Add work box open](pictures/plan-add.webp)

2. Type the key of an item, such as BCN-93. To make a new item, type its title.
3. Press **Add**. To choose from everything that is open, press **Pick from the list**.

To take an item out, press the cross at the end of its row. The item stays. It goes back to the backlog.

## Check it, then start it

1. Press **Refresh**. An agent reads every item and looks for work that is already done, work that is really one item, and work in the wrong order.
2. It lists the changes it would make. Tick the ones you agree with and press **Apply**.
3. Press **Start**. Until you have refreshed the plan, this button says **Start anyway**.

![A plan that has not started, with Refresh and Start anyway marked](pictures/plan-draft.webp)

Each item starts by itself as soon as nothing is in its way. You do not have to start them one at a time.

To have a plan begin on a day without you, see [Put work off to a day](#start-on-a-day).

### When it needs work from outside the plan {#comes-along}

Sometimes an item waits for work that is not in the plan, and that nobody started. The plan would stop there. So it tells you before you start.

![A plan that brings one more item along when it starts](pictures/plan-along.webp)

- Press **Start** and that work joins the plan, ahead of what waits for it.
- Press **Leave it out** to start without it. The items behind it then wait until somebody starts it. **Bring it along** undoes this.

If a plan already runs and waits for work like that, the work is under **Needs you**. Press **Add it to the plan** there.

## Watch it run

![A plan that is running, with its work in groups](pictures/plan-running.webp)

The line at the top says how much is done, who started it, and the day it is likely to be finished. The work is in groups:

| Group | What it means |
|---|---|
| **Needs you** | It has stopped until you answer or approve something |
| **Building** | A person or an agent is on it now |
| **Ready** | It can start. It waits for a free agent |
| **Waiting** | It waits for other work. The row says which |
| **Shipped** | It is done |

Look at **Needs you** first. Everything else moves without you.

A plan with dates has one more line above the groups: [its burndown](#burndown).

---

## Find a plan

The left side of **Plans** lists every plan you have.

![The list of plans, with its four groups numbered](pictures/plans-page.webp)

1. **Running** plans have work under way.
2. **Ready to start** holds plans nobody has started. "Never checked" means nobody has pressed Refresh.
3. **Finished** plans shipped all their work, or their last day passed. One that says "In review" waits for you to look at it.
4. **Put away** holds plans you hid. Their work is still in them.

**At work now**, at the top, shows [every agent that is working](view:start-work).

## Give a plan dates {#sprints}

A **sprint** is a plan with a first and a last day.

1. Open the plan and press the three dots.
2. Press **Change its goal or dates**.
3. Set **Starts** and **Ends**. To repeat it, choose how often under **Comes round**: every week, every two weeks, or every month.
4. Press **Save**.

When a repeating sprint ends, Vantage makes the next one with the same goal and puts the unfinished work first in it. Those items say "carried once" or "carried twice", so you can see what keeps slipping. An item that was carried twice is often too large, or no longer needed.

To see your work sprint by sprint, open a space's **Work**, press **Board**, and choose **Plan** under **Lanes**. Each sprint gets its own row.

## Put work off to a day {#start-on-a-day}

Sometimes you want work done, but not today. Pick a day, and it starts by itself that morning. You do not have to come back and press anything.

A card that asks you to start work has the button.

![A card that asks to start work, with Start on a day marked](pictures/start-day-card.webp)

To put the work off:

1. Press **Start on a day**.
2. Pick the day. Vantage fills in the next working day.
3. Press **Start on Thursday**, or the day you picked.

![The day to start on, and the plan the work goes in](pictures/start-day-pick.webp)

The card leaves your Inbox. The work goes in a plan with the name of the day, such as **Thursday, Dec 17**. Everything you put off to that day goes in the same plan. You find it in **Plans**, under **Ready to start**.

**Goes in** shows only when another plan starts that day too. To put the work in that plan, press it there. If the work unblocks something in that plan, Vantage picks it for you.

To start the work early, open the item or the plan and press **Start now**. To move it, press **Change day**.

### What happens that morning {#the-morning-check}

At 6:00 an agent reads the plan again, as [Refresh](#refresh) does. Things may have changed since you picked the day.

| The agent finds | What happens |
|---|---|
| Nothing to change | All of it starts. Your Inbox says so once |
| Something to change | The rest starts. You get one card with the changes |
| It could not finish the check | Nothing starts. You get a card that asks what to do |

![A card with two changes to approve before the rest starts](pictures/start-day-changes.webp)

On the card with the changes, take the tick off a change you do not want, then press **Approve and start**. Or press **Start without the changes** to start the work as it was.

A plan that only has dates, such as a sprint, does not start by itself. It asks you when its first day comes.

## See if a sprint is on track {#burndown}

A **burndown** is a line that shows how much work is left each day.

1. Open a sprint that is running.
2. Press **Burndown**, above the groups.

![The two charts of a sprint](pictures/plan-burndown.webp)

The line beside the word says it in short: what is left now, what was there at the start, and what joined or was taken out since.

| Chart | How to read it |
|---|---|
| **Work left each day** | The solid line is the work that is left. The dashed line is an even pace, flat on days off. Solid above dashed means you are behind |
| **Shipped by each sprint** | One bar for each finished sprint, up to the last six. This is your **velocity**: how much you usually finish |

The solid line goes up when somebody adds work. It goes down when work ships, is dropped, or is taken out.

Each chart's title says what it counts. It counts hours when every item in it has a size, and items when one has none.

If a sprint holds far more than your bars show, move some work out of it. The likely day at the top of the plan does not use these charts. It comes from how fast work really moves, sprint or no sprint.

## What Refresh does {#refresh}

While an agent reads the plan, the plan and its items are locked. Nobody can change them until it is done, or until you press **Stop**. Work that is already being built goes on.

It may suggest:

| Suggestion | Why |
|---|---|
| Close an item | A change that shipped already did it |
| Drop an item | Nobody needs it now |
| Join two items | One change fixes both |
| Split an item | It holds two pieces that can finish at different times |
| Add an item | Something in the plan needs it, or it has the same cause |
| Take an item out | It is real, but it is not for this plan |
| Put one before another | The second one uses what the first one makes |

If a suggestion is wrong, tell the agent why in the box under the list. It reads that part again. Nothing changes until you press **Apply**. If one change can no longer be made, the rest still go in, and a note at the foot of the page says what was left out.

A plan more than a week old usually has one or two things to change. Refresh it again before you start it.

## Change the order

Vantage puts a plan in order for you: work that other work needs comes first, then the highest priority. To change it, drag a row to its place.

The order only decides which ready item starts first when there are more items than agents. If one item must finish before another starts, open the later one and add a **Blocked by** link.

## Everything else you can do with a plan

![The menu behind the three dots](pictures/plan-more.webp)

| Choice | What happens |
|---|---|
| **Rename** | Changes its name |
| **Change its goal or dates** | Changes the line under its name, and when it runs |
| **Stop another plan and start this one** | Swaps them in one press |
| **Copy it** | Makes an empty plan with the same goal, filled from the same place |
| **Its history and fields** | Opens it as an item, with everything that happened to it |
| **Put it away** | Hides it. Its work stays in it, and you can bring it back |

**Ask my chief of staff** opens a chat about the plan. Say what to change in your own words, such as "Move everything about printing to the next sprint".

## Plan a whole epic {#from-an-epic}

To start an epic as it is, press **Start** on it: [that makes the plan and runs it](view:start-work#start-an-epic). Plan it first when you want to change what is in it before it starts.

1. Press **New plan**, then **An epic**.
2. Pick the program. The epics that can start now are at the top.
3. Press **Plan it** beside one.

If you press an epic that needs others first, it says how much it needs from each.

![An epic that needs parts of two other epics first](pictures/plan-epic.webp)

- **Plan all** puts that work in the plan too, in the right order.
- **Only its** takes only the epic's own parts. The ones that need something else wait until somebody starts that.

## Stop a plan

1. Press **Stop**. It says how many agents will stop.
2. Press **Stop it**. Work they saved is kept, and the plan goes back to **Ready to start**.

![Stop asks first, and says what will happen](pictures/plan-stop.webp)

## Review a sprint that ended

When a plan is finished, it asks you to look at what shipped. Its page is the review.

![The review of a sprint: what shipped, its time on one clock, and what to do next](pictures/plan-review.webp)

Read it from the top:

1. The line under the name says how much shipped, how long it took, and how many screens changed. When no screen changed, it says so.
2. The clock shows where the time went. Each minute counts once, so the parts add up to the whole. Every item has a row, and a press on it takes you to that item.
3. **Does not match** shows screens that differ from the drawing they were made from, side by side. Press **Ask for the fix** to make an item for one.
4. Each item says **The problem** it solved and how it is **Now**. Under that are its pictures before and after, what its builder asked you, what it measured, and the checks it had to meet.

![One item of the review: the problem, how it is now, and its pictures](pictures/plan-review-item.webp)

The colors of the clock:

| Color | What was going on |
|---|---|
| **Building** | At least one item was being built |
| **Waiting on you** | Nothing was being built, and a question waited for your answer |
| **Waiting on other work** | Nothing was being built, and an item waited for work outside the sprint |
| **Between steps** | Nobody was on it |

An item with no picture says why its builder gave none.

### Say what to change

You can comment on a picture, on an item, on an epic, or on the whole sprint. To mark one part of a picture, drag over it.

1. Press the picture, or press **Comment**.
2. Write what should change. Switch on **Keep it as a rule** when it should hold for all work from now on, not only for this.
3. Press **Comment**. It is saved, and you can press it again to change it.
4. Press **Send and finish** at the top when you have said it all.

Each comment becomes an item in your next plan that has not started, or in the backlog when there is none. Nothing starts by itself.

**Skip it** closes the review with no comments. The next sprint does not wait for either.

### What to do next

| Under **What next** | What it does |
|---|---|
| **Set your taste** | Keeps a rule in your own words. Every agent that builds in the program is held to it |
| **Tell people about it** | Makes a [showcase](view:showcases): one page for people who were not there |
| **Finish what is left** | Starts the open items of the epics this sprint worked on |

After you finish, the page says what each comment became.

## Rules to know

- An item is in one plan at a time. Adding it to a second plan takes it out of the first.
- An epic is never in a plan. Its items are.
- Only a person can start or stop a plan. An agent can draft one.
- To start work, you need the right to [start agents](view:start-work) in the space.

```quiz
- word: backlog
  means: 'Work that is in no plan'
- ask: 'An agent drafts a plan for you. What has started?'
  right: 'Nothing'
  wrong:
    - 'The first item'
    - 'Everything that is not blocked'
  why: 'Read what it chose. The work begins when you press Start.'
  part: 'Make a plan'
- ask: 'What does Refresh do before you start a plan?'
  right: 'An agent looks for work that is done, doubled, or in the wrong order'
  wrong:
    - 'It loads the page again'
    - 'It starts the items that are ready'
  why: 'It lists the changes it would make, and you tick the ones you agree with.'
  part: 'Check it, then start it'
- ask: 'A plan is running. Which group do you look at first?'
  right: 'Needs you'
  wrong:
    - 'Building'
    - 'Waiting'
  why: 'Everything else moves without you.'
  part: 'Watch it run'
- ask: 'You add an item to a second plan. What happens in the first one?'
  right: 'The item leaves it'
  wrong:
    - 'The item is in both'
    - 'The first plan stops'
  why: 'An item is in one plan at a time.'
  part: 'Rules to know'
```
