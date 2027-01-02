## Find a forecast

Vantage works out a day for every open item, plan, and [milestone](view:epics). That day is its **forecast**. You see it in three places:

| Where | What it says |
|---|---|
| A plan that is running | **Likely done**, in the line under its name |
| An item | **Done by**, on the right |
| A [milestone](view:epics) | The day it is likely to be reached, beside the day it is due |

![An item's Done by, and the reason for it](pictures/cast-item.webp)

Press **More details** on an item to see what sets the day.

## Read it

An item gives up to two days:

| It says | How sure it is |
|---|---|
| **Likely** a day | About half of work like this is done by then |
| **Almost surely by** a day | About 85 in 100 are done by then |

When both show, promise the second one. When both days are the same, only the second shows.

If too little work like this has been finished here, it says there is no date yet.

## Where the day comes from

![How the day is worked out](view:slides-will-it-finish)

The day is worked out from four things, all measured from work your team has finished:

1. How long items of this size took.
2. What the item waits for.
3. How many items are worked on at once.
4. How long people take to answer questions.

It is worked out again every time something changes.

An [epic](view:epics) usually gains parts while it is built. So its day also counts the parts that epics like it gained. The page says how many, such as **about 5 more likely**.

When several teams work on one epic, each part is worked out from what its own team finished. A team that has finished too little work says **no history yet**, and the page says what was used instead.

## See how often it is right

A forecast also says how it has done so far. Press **More details** on an item and read the words under **Forecast**.

![The forecast of an item, with how often forecasts like it held](pictures/forecast-holds.webp)

| It says | What it means |
|---|---|
| Held its 85 percent day 17 of 20 times | You can lean on the **Almost surely by** day |
| **Too rarely to lean on** | Under 70 in 100 were done by that day. Add some days before you promise it |
| **Too few** to say | Fewer than five forecasts like it have come due |

It counts the last 90 days, for the same team and the same kind of work. Work that had parts when its day was worked out, such as an epic, is counted apart from single items. The 85 percent day is the one it calls **Almost surely by**.

When a forecast is right too rarely, it says why, if the history shows it:

- **Work was added after the forecast.** Put new work in a new item, or read the new day before you promise it.
- **It waited on work that came late.** Look at that work first. It is what moves the day.

## Make it earlier

1. Open the program's page. When a date is at risk, a card says so. Press **See the path**.
2. Read the items on it, in order. These decide the date. The others do not.
3. Answer any question on the path first. Waiting for a person is often the longest part.
4. Look at the largest item on it. Can part of it come later?

---

## Read the path

The path is the longest line of items that wait for each other. The work ends when the path ends.

![The path to a milestone, with the slack of each item](pictures/cast-path.webp)

**Slack** is how many days an item can slip before the date moves. An item with no slack is on the path. One with five days of slack can start next week and change nothing.

To make the path shorter:

| Do this | When it helps |
|---|---|
| Answer a question the same day | An item on the path has stopped for one |
| Take off a **Blocked by** link that is not true | Two items could be done side by side |
| Split a large item | Part of it is needed now, and the rest is not |
| Drop an item | Nobody would miss it |

Working faster on an item that is not on the path does not move the date.

## Why there is no date

| It says | Why |
|---|---|
| **No date yet** | Too little work like it has been finished |
| **No date while it is blocked** | It waits for a decision or an answer, and nobody can say when that comes |
| **No time yet** | It waits for something outside Vantage |

## Give an item a date of your own

A forecast never changes a date a person set.

1. Open the item and press **More details**.
2. Press **Set dates** and type when it must start or end.

If the forecast lands after your date, the item says so, and the [milestone](view:epics) it belongs to turns to **At risk**.

## Sizes and time

A size stands for how long an agent works on an item, without the waiting.

| Size | Work |
|---|---|
| **XS** | Under 5 minutes |
| **S** | 5 to 15 minutes |
| **M** | 15 to 45 minutes |
| **L** | 45 minutes to 2 hours |
| **XL** | 2 to 6 hours |

Work that takes more than 6 hours has no size. [Split it](view:epics) first.

After an item is done, Vantage measures how long agents worked on it. When you pick a size, it tells you what that size took before.

Give every item a size. Without one, the forecast has to use the average of all work, and it is much less sure.

```quiz
- word: forecast
  means: 'The day Vantage works out that something will be done'
- ask: 'An item shows two days, Likely and Almost surely by. Which one do you promise?'
  right: 'Almost surely by'
  wrong:
    - 'Likely'
    - 'The day between them'
  why: 'About 85 in 100 are done by then. By the likely day, only about half are.'
  part: 'Read it'
- ask: 'Who types the forecast?'
  right: 'Nobody. It comes from work your team has finished'
  wrong:
    - 'The owner of the item'
    - 'The steward, once a week'
  why: 'It is worked out again every time something changes.'
  part: 'Where the day comes from'
- ask: 'You want the date to come earlier. Which work do you speed up?'
  right: 'The work on the path'
  wrong:
    - 'The largest item, wherever it is'
    - 'The work that is nearly done'
  why: 'Going faster on an item that is not on the path does not move the date.'
  part: 'Read the path'
- ask: 'Why give every item a size?'
  right: 'Without one, the forecast is much less sure'
  wrong:
    - 'An item cannot be saved without one'
    - 'It decides who may take it'
  why: 'With no size, it has to use the average of all work.'
  part: 'Sizes and time'
```
