## Get Sprout ready for people

Press **Admin**, then **Sprout**. Go through the tabs from left to right.

1. **Settings.** Set how much a person may spend. See below.
2. **Instructions.** Write what every conversation should know about your organization.
3. **Tools and skills.** Turn on mail, calendar, or files.
4. **Agents.** Choose who may use which kind of Sprout.

![How Sprout is doing](pictures/sa-overview.webp)

Then open Sprout yourself and try it, before you tell anyone.

## Limit what it may spend {#limits}

![The limits on spending](pictures/sa-spend.webp)

| Limit | A good start |
|---|---|
| **Each person a day** | Start low. After a week, look at **Use** and set it from what people really need |
| **The organization a month** | What you are ready to pay in a bad month |
| **One turn may cost** | Leave it. It stops one question from costing a lot |
| **A big job may cost** | Leave it. A long piece of work may go up to this |

A person who gets to the limit sees **Spending limit reached**, with the time it starts again. They can let Sprout go on by itself then. Nothing they made is lost.

The limit is for the person, not for a computer. Every chat counts, on any computer. Small helpers count too, such as **Explain**.

Agents that build things have a limit of their own. It is in **Admin**, then **Money**. Chats never use up the builders' limit, and builders never use up a person's limit for chats.

![The limits on the Money page](pictures/money-limits.webp)

Press **Change** beside a line. You can give one person a lower limit than the others. **Builders at once** says how many agents may build at the same time.

### Give each space its own limit {#space-limits}

Each space can have a limit for the agents that build in it. This keeps one busy program from using the money of the others.

1. Beside **Builder spend, each space**, press **Change**.
2. In **Every space**, write what a space may spend in a day and in a month. A space with no limit of its own gets this.
3. Beside a space that needs more or less, write its own limit.
4. Press **Save**.

![The limits of each space, beside what it spends](pictures/money-spaces.webp)

**Normal day** and **Busiest day** show what the space really spends. Set a limit above its busiest day, so normal work never stops.

At the limit, no new agent starts building in that space. An agent at work finishes its step and waits. The work goes on by itself the next day or month, or when you raise the limit.

## Turn on tools

1. Press **Check as me**. Sprout tries the tool with your own account.
2. If it works, turn on the switch.

![The switch that turns on mail for everyone](pictures/sa-tools.webp)

Everyone has the tool from their next conversation. It always uses the person's own account, so nobody can read somebody else's mail.

Under each switch you see the tools it gives, and what each one can never do. Read that before you turn it on.

### Where tools come from {#shelf}

**Every tool** lists each tool that any agent here can hold.

![Every tool, with its product and its levels](pictures/sa-shelf.webp)

- **Product** is the system the tool works in, such as your mail.
- **Levels** say how much it may do. A level includes the levels before it. An agent with **draft** can also **read**, but it cannot **send**.

Vantage does not make these tools. The people who run your agent runtime add them there, once, and every agent takes its tools from that one list. The address, the rights, and the password of a tool stay in the runtime. Vantage never has them.

To add a tool or change one, ask the people who run the runtime. The list here follows by itself.

Sometimes a line says that the product decides what a tool may change. Then the runtime cannot tell reading from changing for this tool. What stops a change is the person's own rights in that system.

A conversation keeps the tools it started with. A change counts from the next conversation.

---

## Decide who uses which agent

![Agents that wait for approval, and who may use each](pictures/sa-agents.webp)

The top part has new versions. A new version that can reach more than the last one waits for you. The card says exactly what is new. The old version goes on until you press **Approve**.

The lower part says who may use each agent. Pick a person or a team and press **Give**. Press the cross beside a name to take it away.

## Write personas

A persona is a set of instructions with a name. A person picks one for a conversation.

![A persona, with its words and its versions](pictures/sa-persona.webp)

- **Open to** limits it to some spaces.
- **Goes by** gives Sprout another name for this persona. In a conversation that uses it, Sprout calls itself by that name, and so does the page. Leave it empty and the name stays Sprout.
- A saved text is used from the next conversation on.
- **Go back to it** brings back an older version, with the name it had.

The name is all that changes. The face and the mark stay, and in a comment you still write `@Sprout`.

Write a persona for a kind of work, not for a person. "Answer as to a customer: plain words, one step at a time" is a good one. [Instructions](view:instructions) explains how the layers work together.

## Let a space teach Sprout a skill

A skill is a short text that says how to do one job, such as how your team writes release notes. Most skills come with a person's tool packs. A space can also write its own.

1. Open **Settings**. Under **Personas and skills**, turn on the space and press **Save**.
2. The owner of the space asks Sprout: "Write a skill for this space that says how we write release notes."

Everyone in that space has the skill from their next conversation. Nobody outside the space sees it. A skill is only words: it gives Sprout no new tool.

## Choose what people are asked

[Your Sprout](view:your-sprout) asks each person about their work. You decide which questions are there.

![The questions that people are asked](pictures/sa-form.webp)

- Turn off a card that makes no sense for you.
- **Add a question** adds one of your own, such as "I approve purchase orders". You also write the sentence that Sprout reads when somebody ticks it.
- **Set for everyone** makes a choice for all. People see it, but cannot turn it off.

## See who uses it, and what it costs

![Use by day, person, and space](pictures/sa-use.webp)

**Use** counts the turns and the cost for each person, space, and model. You see numbers only. You never see what anybody wrote.

The second table shows the daily [chief of staff](view:chief-of-staff) beside every other chat. Under it is how many old items it brought back up, and how many of those people then acted on.

**Asked for, and nothing here makes it** counts what people wanted and no agent could make, such as a video. It keeps the kind of thing and nothing else: never who asked, or their words. When one is asked for often, look for an agent that makes it.

**Money** shows all AI in the organization, also the agents on people's own computers.

![What was used this month](pictures/money-used.webp)

The grey part was used but never reported to Vantage. Vantage cannot stop that part when a limit is reached.

## Keep conversations as records {#records}

Conversations are private. Nobody can read them, also not an admin. Some organizations must keep them, for example by law.

1. Ask Sprout to turn on records, and say how many days to keep them.
2. Name the people who may read them. Being an admin is not enough.
3. Tell everyone. Vantage does this too: each person sees a note in Sprout.

Conversations from before that day stay private.

The people you named open **Kept conversations**. They must give a reason each time.

![Who looked at a kept conversation](pictures/kept-list.webp)

Everyone who opens this page can see who looked, when, and why.

```quiz
- ask: 'What should you do before you tell anyone about Sprout?'
  right: 'Open it yourself and try it'
  wrong:
    - 'Turn every tool on'
    - 'Turn records on'
  why: 'Set the limits, write the instructions, turn on the tools, and then try it.'
  part: 'Get Sprout ready for people'
- ask: 'How do you pick a good limit for each person a day?'
  right: 'Start low, and set it from a week of real use'
  wrong:
    - 'Start with no limit'
    - 'Ask each person for a number'
  why: 'Use shows what people really need.'
  part: 'limits'
- ask: 'You turn on the mail tool. Whose mail can Sprout read for a person?'
  right: 'Only that person''s'
  wrong:
    - 'Everyone''s'
    - 'Mail sent to the whole company'
  why: 'A tool always uses the person''s own account.'
  part: 'Turn on tools'
- ask: 'Your organization must keep conversations. Who can read them?'
  right: 'Only the people you name, and they give a reason'
  wrong:
    - 'Every admin'
    - 'Everyone in the same space'
  why: 'Everyone sees a note, and can see who looked, when, and why.'
  part: 'records'
```
