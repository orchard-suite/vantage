## Start in the control room {#control-room}

Press **Admin**. The control room opens. It holds everything an admin looks after, on one page. Look here once a day.

![The control room](pictures/one-page.webp)

The sentence at the top says how many people and tools there are, what they cost this month, and what is wrong. Below it are six parts:

| Part | What it answers |
|---|---|
| **Who has what** | Which tools each person has, and if they use them |
| **Needs you** | What only an admin can put right, the worst first |
| **Money** | What AI cost, by day, person, space, model, or job |
| **Use** | How many people ask, who went quiet, and how good the answers are |
| **What fails** | Which tools break, and for how many people |
| **What runs** | Links to other systems, agents, keys, jobs, computers, and the hub itself |

**Changed by people**, at the bottom, says who changed what this week.

## Get to any admin page

The menu on the left has every admin page, and it stays there on each of them. One press opens any page.

![The menu with every admin page](pictures/admin-menu.webp)

- **What agents get** holds the instructions, tools, models, and limits.
- **How it runs** shows if everything works, and what it does now.
- **The organization** holds people, spaces, records, keys, and Vantage's own settings.

A yellow number says how many things wait on that page, such as a new version of an agent that needs your yes. Point at the number to read what waits. Each approval is in your [Inbox](view:inbox) too.

Some lines hold more than one page, as tabs at the top: **Quality** has **Answers**, **Failures**, and **Friction**. An address you saved before still opens its page. On a phone, the menu is one list at the top of the page.

## Look at one department, one person, or one tool

Press a name, and the whole page shows only that. The money, the failures, and the list of what needs you all follow.

![Narrow the page to one department](pictures/practices/look-at-one-department.json)

1. Press the name of a department beside a person, or type a name in the box at the top.
2. Read the page. The sentence at the top is about them now.
3. Press **Show everyone** to go back.

![The page for one department](pictures/one-department.webp)

The buttons beside the box are lists that are ready to use, such as **Missing a tool** or **Uses AI, reports nothing**. Each says how many people are on it. A list with nobody on it is not shown.

Copy the address of the page to show somebody else the same thing.

## Read who has what

Each person is on one line, with their department beside their name. Then comes when they last used AI, what they spent, and one column for each tool. The last use is the newest one, in any month. What they spent is for the month you picked.

| In a tool's column | What it means |
|---|---|
| A green check and a number | They have it, and used it that many times in the last 30 days |
| A gray check and 0 | They have it, and did not use it |
| A gray check alone | They have it, and nothing counted if they used it |
| A red cross and two numbers | It fails for them: how many times, out of how many |
| A yellow plus | Most of their department has it, and they do not |
| Nothing | They do not have it |

Press a line to open the person. The last line adds everybody up. Press a tool's number there to see only the people who have it.

**Spaces** shows who can open what. **Money by day** shows when each person used AI, and if their agents told Vantage.

### Sort, group, and choose the columns

- Press the name of a column to sort by it. Press it again to turn the order around.
- Press **Group** and **Department** to put people under their departments, as the organization has them. Press a department's line to close or open it. **Team** puts each person under every team they are in, and **None** is one plain list.
- Press **Columns** to hide the tools you do not follow. Your choice stays when you come back, on any computer.

![People under their departments](pictures/one-grouped.webp)

[People and roles](view:people) shows how to give a tool, take one back, and change what a person may do.

## See what each agent starts with {#instructions}

An agent reads its instructions before its first word. They come from more than one place: your organization, the person's department, a persona, and the person's own words. When an agent does odd things, look here first.

### Everyone {#everyones-instructions}

Press **Instructions**, above the list.

![What everybody's agents start with](pictures/every-stack.webp)

- **What is wrong** says the worst thing for each person. The people with a problem come first.
- **Reads in all** says how long their instructions are. The bar is full at the most an agent may start with.
- Each column after it is one place that instructions come from. A yellow plus means that they should have it, and do not. **v1** in yellow means that their computer still has an old version.

**Where it comes from**, under the list, has each place once, with the tools that come with it. A place that is there for one person has that person's name.

### One person {#one-person}

Press a name. The person's own page opens, with what is wrong at the top.

![One person's page](pictures/one-person.webp)

**What their agent starts with** can show a chat, their chief of staff, or a builder. **Where** picks a space, because a space can add words of its own.

- **By source** has a line for each place, with how long it is and the tools it brings.
- **Tools** has a line for each tool: where it comes from, how its calls went on each of the last 14 days, and whether it works now. Calls that failed are red. On a narrow screen the line leaves out where the tool comes from.
- **Words** has the text, as the agent reads it.

![Each tool of one person, with where it comes from and how its calls went](pictures/person-tools.webp)

The rest of the page says how their agent is set up, what they are signed in to, what acts in their name, and where they can go. Press **Change** at the end of a line to change it.

### A person's own words {#own-words}

Everybody can write instructions of their own. You see how long they are. A System admin or a Platform admin can open them with **Read them**, for example to find why an agent does odd things.

![The length of a person's own words, and the button that opens them](pictures/person-words.webp)

When somebody's words are too long, press **Ask them to cut it**. They get a message that says how long the words are.

### One place that hands out instructions {#one-source}

Press a column's name, or a line under **Where it comes from**.

![One place, with its words, its tools, and who gets it](pictures/one-source.webp)

You see its words, the tools and skills that come with it, who gets it, and who should and does not. **Ask it now** tells a computer with an old version to read again.

You can also ask Sprout: "What does Bob's agent start with?" It answers from the same page, for an admin only.

## Look after what people report {#reports}

When a tool gives somebody trouble, they can press **Tell an admin** on [their own page](view:your-sprout). It becomes a request in a space of its own, **Vantage Administration**. Every Platform admin works there, as on any [service desk](view:service-desk): a new one joins by itself, and leaves when the role ends. You can add others by hand.

![The sheet of one tool, with what was told about it](pictures/one-tool.webp)

- Open a tool in the control room to see what people told you about it, and how its calls went each day.
- A problem that the control room finds stays there. When somebody should work on it, open the tool and press **Send it to Vantage Administration**.
- To use another space, open **Hub settings**, then **Notices**, and pick it under **Where problems go**. It must be a shared space with a request list that everyone may ask in.

## Do what needs an admin

**Needs you** has the worst first. Press the word at the end of a line. It opens the place where you can fix it.

![What needs an admin, worst first](pictures/one-needs.webp)

## See what the hub runs

Under **What runs**, each line is one part of Vantage with one number. A red or yellow mark means that something needs you. Press a line to see what is in it, and to change it.

![What runs](pictures/one-runs.webp)

This part is always about the whole hub, also when the page shows one team.

## See your team, when you look after one {#your-team}

You do not have to be an admin to use the control room. If you are the steward of an [area](view:organization), it opens for you as well. It shows the people who work in your area, and nobody else.

![The control room of a person who looks after one team](pictures/one-team.webp)

Press your face at the bottom left, then **Admin**. The sentence at the top counts your team, its tools, and what it cost. **What fails**, further down, says which tools break for your team.

You see what one person used and cost for yourself, and for the people who report to you. All the others are added up in one line, **The rest of the team, together**. When that would be only one or two people, the page leaves them out of the totals, and says so.

You can look here, and change nothing. **Needs an admin** says what to ask an admin for. What you may change for your area is still under **Records and standards** and **People and rules**, in the menu on the left.

---

## Change a setting for everyone

Press **Hub settings** in the menu on the left.

1. Change what you want.
2. Press **Review and save**. Vantage tells you what the change will touch.
3. Read that, and say yes.

![Approvals, and how long things are kept](pictures/hub-limits.webp)

| Setting | What it does |
|---|---|
| **Connectors wait for an admin** | A new connection to another system does nothing until you approve it. Off, one that Vantage runs with its own keys still waits |
| **Publications wait for an admin** | The same, for pages that are sent to other places. Off, one that carries a stored key still waits |
| **Versions each document keeps** | How far back people can go. Older versions are cleared at night |
| **Days a deleted space waits** | How long you can still bring it back |
| **Listeners go on with sessions** | Agents on people's computers go on by themselves when an answer comes in |

The list at the bottom, **Set by the deployment**, cannot be changed here. The people who installed Vantage set those.

## When someone tries to break in {#guessing}

Vantage counts wrong passcodes, wrong codes, and keys that open nothing. When it looks like somebody is guessing, every admin gets a message in the Inbox and by email. It says what was tried, and from where.

1. Open the message. It takes you to **Changes**, where each one is written down.
2. Read what was tried. Many different keys from one address is a program that guesses. One old key, again and again, is most often a script that somebody forgot.
3. When the message names a connector, look at its runs in [Connectors](view:connectors). If they do not explain it, stop it there.
4. If a real person's key is in the list, open **Keys and secrets** and revoke it.

Vantage slows a guesser down by itself, and closes a guest link that takes too many wrong passcodes. It never blocks an address.

## Pin a space for everyone

Use this for a space that everyone should find, such as a handbook.

![Pinning a space](pictures/hub-pins.webp)

It is then at the top of the list of everyone who can open it. Pinning does not let anybody in.

## Start with a few people

When Vantage is new, you may not want it to write to the whole company. Press **Notices** and name the people who may get messages.

![Who gets notices](pictures/hub-notices.webp)

Nobody else gets any. What was held back is not sent later.

## Choose what new people start with {#defaults}

**Defaults** has the same choices as a person's own preferences. What you pick here counts for everyone who has not chosen.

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
- ask: 'You press the name of a department in the control room. What changes?'
  right: 'The whole page is about that department'
  wrong:
    - 'Only the list of tools'
    - 'The department opens for others'
  why: 'The money, the failures, and what needs you all follow. Show everyone brings you back.'
  part: 'Look at one department, one person, or one tool'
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
