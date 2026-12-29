## Start in the control room {#control-room}

Press **Admin**. The control room opens first. Look here once a day.

![The control room, with a box for each part](pictures/control-map.webp)

The sentence at the top says what is wrong now. Each box under it is one part of Vantage, with one number.

- The left column is what comes in: people, agents, and other systems.
- The middle is what Vantage does with it.
- The right column is what goes out.

A red or yellow edge means that something needs you. Press the box to see it.

## Do what needs an admin

Further down is **Needs an admin**, with the worst first.

![What needs an admin, worst first](pictures/control-needs.webp)

Press the button on a line. It opens the room where you can fix it.

---

## Change a setting for everyone

Press **Hub settings**, at the bottom of the menu.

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
- ask: 'You change a setting for everyone. What do you see before you say yes?'
  right: 'What the change will touch'
  wrong:
    - 'A list of people to ask'
    - 'Nothing. It saves at once'
  why: 'Press Review and save, and read that first.'
  part: 'Change a setting for everyone'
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
