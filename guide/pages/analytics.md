## Open it

1. Open a space and press **Overview**.
2. Press **Analytics** above the numbers on the right.

![A week in numbers](pictures/numbers-top.webp)

To see all your spaces together, press **Search** and choose **Open analytics across my spaces**.

## Read the numbers

| Number | What it counts |
|---|---|
| **runs** | How many times an agent worked on something |
| **items shipped** | Items that were finished |
| **median from taking it to shipped** | How long an item takes from the moment someone begins. Half take less, half take more |
| **releases** | Releases that carried an item |
| **came back** | Items that were opened again after they were finished |
| **median wait** | How long questions and approvals waited for a person |
| **commits on default branches** | Code changes that landed. This is for context. It is not a target |

The small line under a number compares it with the week before.

Look at **median wait** first. It is often the largest delay, and the easiest one to change.

## See what AI cost {#ai-cost}

![What AI cost in one space this week](pictures/numbers-cost.webp)

**What AI cost** is right under the numbers. It adds up the week in dollars and splits it in two:

| Color | What it is |
|---|---|
| **Building** (blue) | Agents doing work: writing code, pages, or anything else on an item |
| **Talking** (orange) | People chatting with Sprout, planning with an agent, and small helpers like Explain |

1. Read the big number first. The line under it says how it splits, and what the week before cost.
2. Look at **The last 12 weeks** to see if it is growing.
3. Look at **By person** and **By space** to see where it goes.

Building counts for the space the work is in. A chat belongs to a person and not to a space, so a single space shows only building. To see talking, choose **Estate**.

Choose **Mine** to see your own. With **My spaces** or **Estate** it also shows your busiest day of talking beside your limit for a day.

A space has [its own limit for building](view:spaces#builder-limits). This week, the line also says how much of the month's limit is used.

## Choose what it counts

Use the buttons at the top.

| Button | What it does |
|---|---|
| The space's name, **My spaces**, **Estate** | Counts one space, all of yours, or the whole organization |
| **Everyone**, **Mine** | Counts everybody's work, or only yours and your agents' |
| **Earlier**, **Later** | Moves one week back or forward |

**Estate** is only for admins and people who may read the whole organization.

---

## Read the charts

![Items shipped each day, and how long each size takes](pictures/numbers-charts.webp)

**Items shipped a day** has one bar for each day, split by space. If most of the week's work is finished on Friday, items are probably too large.

**Typical time from start to ship** has one bar for each size. Large items should take clearly longer than small ones. If they do not, your sizes do not mean much, and [forecasts](view:forecasts) will be less sure.

## Read the tables

![The same numbers for each agent and each person](pictures/numbers-tables.webp)

| Table | Use it to see |
|---|---|
| **By agent** | Which agents finish work, and whose work comes back |
| **By person** | Who has work moving |
| **By area** | How each team is doing |
| **By workspace** | Where the work happens |
| **Load** | How much open work each person owns, and how many weeks that is at their pace |

A person with more than eight open items and more than eight weeks of work is marked as over. Do not give them more. Ask them what can move.

## See what people looked for {#searches}

![What was searched for, and what found nothing](pictures/numbers-searches.webp)

At the bottom are two short tables. **Searches** shows the words people and agents looked for here this week. **Misses** shows only the ones that found nothing.

1. Read **Misses** first. Each line is something missing here, or something you have under another name.
2. If you do not have it, write it.
3. If you do have it, put their words on the page.

Upper and lower case count as the same words, and so does another word order.

Vantage never keeps who searched. That is why **Mine** shows no searches. What you look for in your own space is shown to you alone, and what was looked for in the whole of Vantage shows only under **Estate**.

When the same words keep finding nothing, the person who looks after the area gets a [suggestion](view:insights). It goes away by itself once the words find something. A space chooses [how many times is too many](view:spaces).

## Who sees numbers about a person

The box **What AI cost** opens for admins, for anyone who may read the whole organization, and for anyone the space's owner gave access to the numbers. Everybody can see their own cost with **Mine**.

The tables **By person** and **Load** show you your own row and the rows of people who report to you. Admins can see everyone, and so can anyone the space's owner gave access to the numbers. Everybody else sees totals only.

## Keep a number where you see it

Press the pin on a number to put it on a [dashboard](view:dashboards). It stays up to date there.

## What it counts and when

- A thing counts on the day it happened, in the organization's time zone.
- New work shows in the numbers a few seconds after it happens.
- Only spaces you can open are counted. Two people can see different totals for the same week.
- An item that was finished, opened again, and finished again counts as finished twice, and as **came back** once.

```quiz
- ask: 'Which number do you look at first?'
  right: 'Median wait'
  wrong:
    - 'Commits on default branches'
    - 'Runs'
  why: 'Waiting for a person is often the largest delay, and the easiest one to change.'
  part: 'Read the numbers'
- ask: 'What does "came back" count?'
  right: 'Items opened again after they were finished'
  wrong:
    - 'People who opened Vantage again'
    - 'Questions asked twice'
  why: 'It tells you how often finished work was not finished.'
  part: 'Read the numbers'
- ask: 'Small and large items take the same time in the chart. What does that say?'
  right: 'Your sizes do not mean much'
  wrong:
    - 'Your team is fast'
    - 'The chart is broken'
  why: 'Large items should take clearly longer. If not, forecasts are less sure.'
  part: 'Read the charts'
- ask: 'Who sees the numbers about one person?'
  right: 'That person, whoever they report to, and admins'
  wrong:
    - 'Everyone in the space'
    - 'Nobody at all'
  why: 'The space''s owner can also give someone access. Everybody else sees totals only.'
  part: 'Who sees numbers about a person'
```
