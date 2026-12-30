## Open a program's page

1. Press **Spaces** on the left and choose the program's space.
2. Press **Overview**.

![The top of a program's page, with its health and the plan that is running](pictures/program-top.webp)

The line under the name says how the program is doing, and why. The bar under it is the plan that is running now, with the day it is likely to be done. Press **Open** on the bar to see its work.

| Health | What it means |
|---|---|
| **On track** | Nothing is late, and nothing important is stuck |
| **At risk** | A date may be missed, or work is held up |
| **Off track** | A date is missed, or will be |

You do not set the health. It is read from the work itself.

## Do the first thing on the page

The large card is the one act that helps the program most today.

1. Read the sentence. It says what is wrong.
2. Press its button to go to the work it is about.

![The first card, which says one milestone is at risk](pictures/program-first.webp)

When you have dealt with it, the next most useful act takes its place.

## Work down the list

Under the card is everything else that needs a person. Each line says what is stuck, which items it is about, and has a button for the next step.

![The list under the card, with work that is stuck](pictures/program-left.webp)

| Group | What is in it |
|---|---|
| **Unstick** | Work that has stopped, or waits for something |
| **Decide** | Questions and [decisions](view:decisions) that wait for an answer |
| **Tidy in batches** | Small upkeep you can clear many at a time |
| **How it is going** | Facts to know, with nothing to do |

Some buttons, such as **Ask each owner**, open a chat with a message already written. Read it, change it if you like, then send it.

---

## Read the two-week numbers

![Six numbers for the last two weeks](pictures/program-side.webp)

The numbers on the right count the last two weeks: work finished, how long an item takes from the day it is made, epics under way, agents working, items made this week, and decisions made this week. Press **Analytics** for [the full numbers](view:analytics).

Under them is the [roadmap](view:roadmap).

## Read every fact in one place

Every program also has a long page that lists all of its facts as text. It is the page an agent reads before it helps you.

1. Press **Search** and type the program's name.
2. Or add `/program/` and the program's name to the address of your Vantage.

![The long page of a program, as text](pictures/program-facts.webp)

| Part | What it tells you |
|---|---|
| **Since** | What changed since you last read the page |
| **Epic and owner** | Who answers for the program, and why it has its health |
| **Free to start** | Work that nothing holds back |
| **Roadmap by horizon** | How much work is planned now, next, and later |
| **Milestones** | Each with its date, and the day it is likely to be reached |
| **Critical path** | The work that decides each date |
| **Risks and requests** | What may go wrong, and what people asked for |

Press **more** beside a part to read all of it.

## Write a status

A status is a dated note for people who follow the program but do not work in it. Each one gets a number, and an old one never changes.

Vantage fills in the facts: what finished, what started, what slipped, what is at risk, and what was decided since the last status. You write what they mean.

1. Ask Sprout: "Draft the status for this program."
2. Read the draft at `/status/` and the program's name. The facts are already checked. Look at the words.
3. Tell Sprout what to change.
4. When it is right, say "Publish it." Only a person can publish.

![The next status, with its facts filled in](pictures/program-status.webp)

The people who watch the status are told once, when you publish. To be told, ask Sprout to add you to its readers.

## See how programs sit under a department {#departments}

Programs sit inside teams, teams inside departments, and departments inside the organization. Vantage calls each of these a scope. Admins draw the tree under [Organization](view:organization).

| A scope has | What it does |
|---|---|
| **A steward** | The person who answers for it. Work with no owner goes to them |
| **A limit on agents** | The most agents that may work in it at once |
| **A spend limit** | The most its agents may cost in a month |
| **A share** | How much of the work each program under it should get |
| **Hours a week** | How much work it can do. The [roadmap](view:roadmap#hours) shows when it has more |
| **Quiet days** | Days when nothing starts by itself |

A limit on a department also holds for every program inside it. A **steward** can change these for their own part of the tree.

## Who can see a program

Everyone who can open its space. The facts leave out anything from a space you cannot open.

```quiz
- word: steward
  means: 'The person who answers for an area'
- ask: 'Who sets the health of a program?'
  right: 'Nobody. It is read from the work itself'
  wrong:
    - 'Its steward, each week'
    - 'An admin'
  why: 'On track, At risk, and Off track come from the dates and what is stuck.'
  part: 'Open a program''s page'
- ask: 'What is the large card on a program''s page?'
  right: 'The one act that helps the program most today'
  wrong:
    - 'The newest item'
    - 'A note from the steward'
  why: 'When you have dealt with it, the next most useful act takes its place.'
  part: 'Do the first thing on the page'
- ask: 'Vantage drafts a program''s status. What do you add?'
  right: 'What the facts mean'
  wrong:
    - 'The counts of finished work'
    - 'The list of what slipped'
  why: 'The facts are filled in and checked. A person writes what they mean, and publishes it.'
  part: 'Write a status'
- ask: 'A department has a limit on agents. What about the programs inside it?'
  right: 'The limit holds for them too'
  wrong:
    - 'Each has a limit of its own only'
    - 'They have no limit'
  why: 'A limit on a department holds for everything under it.'
  part: 'departments'
```
