Most of the time an agent asks you before it changes something for other people. For small, safe things that is a lot of asking. There are three ways to let agents go on without you.

| Way | Good for | Who sets it up |
|---|---|---|
| **A job** | Work that Vantage already knows how to do, such as sorting new mail | You turn it on |
| **A delegation** | Letting one of your agents do certain things without asking | You, for your own agent |
| **A routine** | Something your agent should do each Monday, or each time an item moves | You ask the agent |

## Turn on a job {#jobs}

A job is a ready-made helper.

1. Open **Preferences**, then **Your jobs**.
2. Read what the job does.
3. Press its switch.

![Your jobs, with the switch of the first one marked](pictures/jobs-yours.webp)

Every job starts turned off. Press **Run now** to try it without waiting.

Some jobs can run more than once a day. Press a time to add it, and press it again to take it off. Do it here first.

![Pick when a job runs](pictures/practices/pick-when-a-job-runs.json)

## Let an agent work alone

A **delegation** says what one agent may do, where, and until when.

1. Open **Preferences**, then **Agents**, and press the agent.
2. Press **Let it work alone**.
3. Under **Where**, pick the part of the work it is for.

   ![Choosing where an agent may work alone](pictures/alone-where.webp)

4. For each act, pick **Alone**, **Ask first**, or **Never**.
5. Pick a last day, and press the blue button at the bottom.

Start small. Pick **Keeps the board** and two weeks. Give it more when you have seen what it does.

## Stop it

Open the agent, press **Edit** on the delegation, and then press **Revoke it now**. It stops at once.

![The button that ends a delegation](pictures/alone-end.webp)

To stop a job, press its switch again. **Stop every job** stops all the jobs in one space, and leaves each switch as it was.

---

## Choose where it acts {#where-it-acts}

You can pick a whole area, such as a program. Then it covers everything in that program, also what is added later. Or pick one kind of item, such as bugs.

## Choose what it may do {#what-it-may-do}

![Each act, with Alone, Ask first, or Never](pictures/alone-what.webp)

| Choice | What happens when the agent wants to do it |
|---|---|
| **Alone** | It does it, and you can read about it later |
| **Ask first** | You get a card in your Inbox with its proposal |
| **Never** | It does not do it, and it does not ask |

The buttons above the list fill in the whole list for you.

- **Asks first for everything.** It can suggest, and do nothing.
- **Keeps the board.** It can file items, link them, put them in order, set dates, and write a status.
- **Runs the work.** It can also split an item into parts and note a risk.

### What it never does {#what-it-never-does}

No choice in this list lets an agent approve work, accept a proposal, or answer a question that was asked to you. Those stay with a person. An agent can also never give itself more to do alone.

The last line, about decision records, works only in a space whose rules let agents rule. In most spaces they do not.

## Choose when it ends {#when-it-ends}

![The last day, and the days to wait before it closes an item](pictures/alone-until.webp)

Every delegation has a last day. After that day the agent asks you again. Press **Edit** to pick a later one.

The second number is for closing items. It says how many quiet days must pass before the agent may close one. If somebody writes on the item, the count starts over.

## Read it back in words

The page of a delegation says the same thing as a few sentences. Read it once after you save. If a sentence surprises you, press **Edit**.

![A delegation in plain words](pictures/alone-words.webp)

## See what it did {#what-it-did}

The page of the agent has it all on the right: what it spent and what it may do.

![What an agent spent this week and what it may do](pictures/agent-alone.webp)

What a job or an agent did for you is also in your [Inbox](view:inbox#check-what-an-agent-made-and-undo-it), under the news. Press **Undo** on a line to take it back.

## Set up a job for a space

The owner of a space has a page of jobs for that space. Open the space, then **Jobs**.

![The jobs of a space, with one opened](pictures/jobs-space.webp)

### What sets a job off {#what-sets-it-off}

Each job says when it runs. Some run at a time of day. Others run when something happens, such as a new request. **Run now** runs it once, whatever the time.

### How a job acts {#job-settings}

Press **How it acts** to see:

- **Acts.** If it may only suggest, or also change things.
- **Model.** A stronger one is better and costs more.
- **Guidance.** Your own words, such as "Leave the items of the design team alone."

### What a job costs {#job-cost}

**Budget** is the most it may spend in the time beside it. When that is used up, the job waits for the next period. The page shows what it has spent.

## Which jobs there are

An admin adds a job to a space first. Then its owner can turn it on.

![The page where an admin adds a job](pictures/jobs-add.webp)

| Job | What it does |
|---|---|
| classifier | Sorts your new mail by your rules |
| day-brief | Writes a short brief in the morning, the afternoon, or at the end of the day |
| journal | Writes your [journal](view:journal) |
| triage | Sorts new requests, and the ones already waiting when you turn it on |
| planner | Finds what must be built first |
| close-shipped | Closes finished work that nobody closed |
| goals | Keeps your goals up to date |
| showcase | Writes a page that shows off finished work |
| program-week | Drafts the weekly status of a program |
| recheck | Checks approved work again when something under it changes |
| review | Grades how well the other jobs did |

## Ask an agent to do something each week {#routines}

A **routine** belongs to one of your agents. It works under that agent's delegation, so make the delegation first. Then ask the agent in a conversation:

```prompt
Every Monday at 8, look for bugs that nobody has touched for a month. Propose which ones to close.
```

It can start at a time, when an item moves, or when you hand it an item. To change it or stop it, ask the same agent. It is listed on the page of its delegation, with each time it ran.

If a whole team needs the same thing, ask an admin about a job.

```quiz
- word: delegation
  means: 'What one agent may do without asking, where, and until when'
- ask: 'You turn on a job. Where do you try it without waiting?'
  right: 'Press Run now'
  wrong:
    - 'Turn it off and on'
    - 'Change its budget'
  why: 'It runs once, whatever the time.'
  part: 'jobs'
- ask: 'You let an agent work alone for the first time. What is a good start?'
  right: 'Keeps the board, for two weeks'
  wrong:
    - 'Runs the work, for a year'
    - 'Alone, for everything'
  why: 'Give it more when you have seen what it does.'
  part: 'Let an agent work alone'
- ask: 'Can any choice let an agent approve work for you?'
  right: 'No'
  wrong:
    - 'Yes, Runs the work'
    - 'Yes, if you pick Alone on every line'
  why: 'Approving, and answering what was asked to you, stay with a person.'
  part: 'what it never does'
- ask: 'The last day of a delegation has passed. What does the agent do?'
  right: 'It asks you again'
  wrong:
    - 'It goes on as before'
    - 'It disconnects'
  why: 'Press Edit to pick a later day.'
  part: 'when it ends'
```
