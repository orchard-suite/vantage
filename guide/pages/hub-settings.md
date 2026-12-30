## Start in the control room {#control-room}

Press **Admin**. The control room opens. It holds everything an admin looks after, on one page. Look here once a day.

![The control room](pictures/one-page.webp)

The sentence at the top says how many people and tools there are, what they cost this month, and what is wrong. Below it are six parts:

| Part | What it answers |
|---|---|
| **Who has what** | Which team and which person has each tool, and if they use it |
| **Needs you** | What only an admin can put right, the worst first |
| **Money** | What AI cost, by day, person, space, model, or job |
| **Use** | How many people ask, who went quiet, and how good the answers are |
| **What fails** | Which tools break, and for how many people |
| **What runs** | Links to other systems, agents, keys, jobs, computers, and the hub itself |

**Changed by people**, at the bottom, says who changed what this week.

## Get to any admin page

The menu on the left has every admin page, and it stays there on each of them. One press opens any page.

![The menu with every admin page](pictures/admin-menu.webp)

- **Watch Sprout** and **Set up Sprout** hold Sprout's pages.
- **Run the hub** and **Set up the hub** hold Vantage's own.

A yellow number says how many things wait on that page, such as a new version of an agent that needs your yes. Point at the number to read what waits. Each approval is in your [Inbox](view:inbox) too.

Some pages have tabs at the top, such as **Personas** beside **Voice and rules**. On a phone, the menu is one list at the top of the page.

## Look at one team, one person, or one tool

Press a name, and the whole page shows only that. The money, the failures, and the list of what needs you all follow.

![Narrow the page to one team](pictures/practices/look-at-one-team.json)

1. Press the name of a team or a tool, or type a name in the box at the top.
2. Read the page. The sentence at the top is about them now.
3. Press **Show everyone** to go back.

![The page for one team](pictures/one-team.webp)

The buttons beside the box are lists that are ready to use, such as **Missing a tool their team has** or **Uses AI, reports nothing**. Each says how many people are on it. A list with nobody on it is not shown.

Copy the address of the page to show somebody else the same thing.

## Read who has what

**Tools** shows a square for each person and each tool.

| Square | What it means |
|---|---|
| Dark | They have it, and used it in the last 30 days |
| Empty | They have it, and did not use it |
| Light | They have it, and nothing counted if they used it |
| Red | It fails for them |
| Dashed | Most of their team has it, and they do not |

**Spaces** shows who can open what. **Money by day** shows when each person used AI, and if their agents told Vantage. Press any square to open the person.

[People and roles](view:people) shows how to give a tool, take one back, and change what a person may do.

## Do what needs an admin

**Needs you** has the worst first. Press the word at the end of a line. It opens the place where you can fix it.

![What needs an admin, worst first](pictures/one-needs.webp)

## See what the hub runs

Under **What runs**, each line is one part of Vantage with one number. A red or yellow mark means that something needs you. Press a line to see what is in it, and to change it.

![What runs](pictures/one-runs.webp)

This part is always about the whole hub, also when the page shows one team.

---

## Change a setting for everyone

Press **Hub settings** in the menu on the left.

1. Change what you want.
2. Press **Review and save**. Vantage tells you what the change will touch.
3. Read that, and say yes.

![Approvals, and how long things are kept](pictures/hub-limits.webp)

| Setting | What it does |
|---|---|
| **Connectors wait for an admin** | A new connection to another system does nothing until you approve it |
| **Publications wait for an admin** | The same, for pages that are sent to other places |
| **Versions each document keeps** | How far back people can go. Older versions are cleared at night |
| **Days a deleted space waits** | How long you can still bring it back |
| **Listeners go on with sessions** | Agents on people's computers go on by themselves when an answer comes in |

The list at the bottom, **Set by the deployment**, cannot be changed here. The people who installed Vantage set those.

## Pin a space for everyone

Use this for a space that everyone should find, such as a handbook.

![Pinning a space](pictures/hub-pins.webp)

It is then at the top of the list of everyone who can open it. Pinning does not let anybody in.

## Start with a few people

When Vantage is new, you may not want it to write to the whole company. Press **Notices** and name the people who may get messages.

![Who gets notices](pictures/hub-notices.webp)

Nobody else gets any. What was held back is not sent later.

## Choose what new people start with {#defaults}

**Defaults for everyone** has the same choices as a person's own preferences. What you pick here counts for everyone who has not chosen.

![The defaults for everyone](pictures/hub-defaults.webp)

## Change what an empty page says

A new person sees many empty pages. The words on them should say what to do first. **Empty spots** lets you write them in your own way.

![The words of an empty page](pictures/hub-empty.webp)

Use the names that people know. "Ask the store desk for access" helps more than "Ask an admin".

## Set the rules for writing

**Writing** says how work is written: how long a title may be, which parts an item has, and which words to avoid.

![The rules for writing, with their limits](pictures/writing-limits.webp)

If somebody goes past a limit, Vantage tells them what is hard to read. It does not refuse anything. Agents read these rules before they write.

```quiz
- ask: 'Which page do you look at once a day as an admin?'
  right: 'The control room'
  wrong:
    - 'Hub settings'
    - 'Empty spots'
  why: 'The sentence at the top says what is wrong now.'
  part: 'control room'
- ask: 'You press the name of a team in the control room. What changes?'
  right: 'The whole page is about that team'
  wrong:
    - 'Only the list of tools'
    - 'The team opens for others'
  why: 'The money, the failures, and what needs you all follow. Show everyone brings you back.'
  part: 'Look at one team, one person, or one tool'
- ask: 'You pin a space for everyone. Who can open it now?'
  right: 'The same people as before'
  wrong:
    - 'Everyone'
    - 'Only admins'
  why: 'It is at the top of the list for those who can open it already.'
  part: 'Pin a space for everyone'
- ask: 'You name a few people under Notices. What about messages to everyone else?'
  right: 'They get none, and those are not sent later'
  wrong:
    - 'They get them the next day'
    - 'They get them by mail only'
  why: 'Use it when Vantage is new, and you want to start small.'
  part: 'Start with a few people'
```
