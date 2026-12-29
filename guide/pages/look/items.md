![An item: what it is, how far it is, and what is left](pictures/item.webp)

## What each part does

| Part | |
|---|---|
| **Key** | Its short name, such as BCN-10. People say it, and any page turns it into a link. |
| **Stages** | The line at the top, from the first stage to Done. The filled one is where it stands. |
| **The main act** | The one thing to do next, in the big box under the stages. It changes with the stage. |
| **What the work is** | What will be true when it is done, and why it matters. |
| **Done when** | The checklist. Each line is ticked with proof. See [Done when and proof](view:proof). |
| **Owner** | The person who answers for it. |
| **Working on it** | Who has it now, a person or an agent. |
| **Planned for** | Now, next, or later. Vantage works it out from [plans](view:plans). Nobody types it. |
| **Size** | How much agent work it is, from XS to XL. |
| **Done by** | When it will likely be done. Vantage works it out from how long such work has taken here. |
| **Links** | What it is part of, what it waits on, what it frees, and the decisions behind it. |
| **Activity** | Everything that happened to it, newest first. |
| **More acts** | The rest, such as Watch, Snooze, Set aside, Drop, and Pin to a dashboard. |

![Who does each step in a space](pictures/space-steps.webp)

## The sizes {#sizes}

| Size | Agent time |
|---|---|
| XS | Under 5 minutes |
| S | 5 to 15 minutes |
| M | 15 to 45 minutes |
| L | 45 minutes to 2 hours |
| XL | 2 to 6 hours |

More than 6 hours is no size. Split the work into parts.

## Make one

1. Press **New** at the top of any page, or **Add work** in a plan.
2. Write a title that says what will be true. "The queue shows every order" is better than "Queue fix".
3. Write what must be true under **Done when**, one line each.
4. Pick what it is part of. Leave the size empty if you do not know.

## What each state means

| State | |
|---|---|
| **Not started** | Written down, and nobody has begun. |
| **In progress** | Someone has it, or an agent does. |
| **Needs your answer** | It stopped on a question. Answer it and the work goes on. |
| **Blocked** | It waits on other work, a decision, or a release. |
| **Paused** | It was started and nobody is on it now. It keeps its progress. |
| **Done** | Every line of Done when has proof. |
| **Set aside** | Put on a shelf on purpose. It comes back on the day you said. |
| **Dropped** | Ended without being done, with the reason written down. |

## Limits

- An agent that works by itself cannot file new work. It leaves a note or a proposal for you.
- Stages differ by kind of work. See [Kinds and flows](view:kinds).

## Where it is

A space, then **Work**. Also the **Work** tab of [Orchestrate](view:work-list), or its key in search.

## Who can use it

Anyone who can edit the space changes its items. Someone who can view the space reads them.

## For agents

An agent reads an item at its key with `vantage_read`, and changes it with `vantage_item`.
