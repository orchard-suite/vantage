## Open a space

A space is a home for one team, one program, or one person. Everything they write and everything they work on is in it.

1. Press **Spaces** on the bar at the left, then the name of the space.
2. Its menu opens under the name. Press a line to go there.

   ![The menu of a space, open in the list of spaces](pictures/space-menu.webp)

| Line | What it holds |
|---|---|
| Overview | How the space is doing, and what to do first |
| Work | Its items, as a list, a board, or a timeline |
| Orchestrate | What agents are working on for it |
| Goals | What it wants to reach |
| Records | Its [decisions](view:decisions) |
| Docs | Its pages, slides, and diagrams |
| Activity | What changed in it, and who did it |
| More | The rest, such as its jobs and its settings |

A number beside a line is how much is in it.

## Read the Overview

![The Overview of a space](pictures/space-overview.webp)

The colored word at the top says how the space is doing. The large card under it is the one thing that helps most right now. Press its button to do it.

Below that are things that are stuck, things to decide, and things to tidy up. The numbers on the right count the last two weeks.

**Library** shows three more numbers about the boxes in the space's diagrams and the repositories it works on:

- **Documented**: how many have a page.
- **Fresh**: how many of those pages are up to date.
- **Owned**: how many have a person who answers for them.

Open **What is missing most** to see where to start. Vantage also makes [an insight](view:insights#dark-spots) for each gap.

## See what changed

Press **Activity** in the space's menu.

![The Activity of a space, newest first](pictures/space-activity.webp)

Each line says who did what, and when. It covers saves, comments, publishing, and who was let in. The newest is at the top. When an agent did it, the line names the agent and the person it worked for.

## Make a space

Do it here first. Then do it in your own space.

![Make a space for a team](pictures/practices/make-a-space.json)

1. At the foot of the list of spaces, press **New team space**.
2. Type a name and press **Make it**.

   ![A new team space, with its name typed](pictures/space-new.webp)

3. The page to invite people opens. Add your team. [Who can open a space](view:who-can-open) explains each choice.

You own the space you make. If the line is not there, only admins can make spaces in your organization.

## Your own space

**Your space**, at the top of the list, is yours. Use it for notes, first drafts, and your [journal](view:journal). Only you and the admins can open it. Your manager reads your [goals](view:goals) there, and can [send you a request](view:requests#ask-a-person). You can [export](view:import-export) anything in it.

---

## Change how a space is set up

Open **More**, then **Settings**. Only the owner can change these.

![The first settings of a space](pictures/space-general.webp)

| Setting | What it does |
|---|---|
| Name | The name everyone sees |
| Key code | The letters at the start of every key, such as BCN in `BCN-10` |
| Owner | Hands the space to someone else. You keep it as an editor. |
| Part of | Its place in the organization. This decides who can see it. |
| Serves | The program it does work for, if that is a different one |
| Level | How closed it is. See [Who can open a space](view:who-can-open). |
| Versions kept | How many old copies of each document to keep |
| Searches that find nothing | How many times the same words may find nothing before the person who looks after the area hears of it. 0 means never. |
| Searches kept | How many days Vantage remembers [what was searched for here](view:analytics#searches) |

A new key code renames every item at once. The old keys keep working, so no link breaks.

## Change the Overview

Press **Customize** at the top. You can add, move, resize, and remove its panels, the same way as on a [dashboard](view:dashboards). Everyone who opens the space sees your change.

To go back, press **Customize**, then the button that gives you the first layout again.

## Move or close a space

- To move a space under another part of the organization, change **Part of**. Everything in it moves with it.
- **Make read-only** stops all changes. People can still find it and read it.
- **Archive** hides it from every list and from search. Nothing is deleted. An admin can bring it back.

![The settings that make a space read-only or archive it](pictures/access-close.webp)

## Set up what a team does the same way each time

A space's owner, and the people the owner names as leads, also choose:

- the [kinds of work](view:kinds) it has, and the stages each one goes through
- who does each step: an agent, or a person
- [the groups of people who ask for work](view:requests#who-asks), and what each group's requests need
- the saved [boards](view:lists) that everyone sees

Anyone else who can edit the space can suggest a change to these. It then waits for a lead to say yes.

## See what building may cost {#builder-limits}

**Builder limits**, in the space's settings, shows what agents may spend to build here in a day and in a month, and how much of it is used.

![The builder limits of a space, with what is used](pictures/space-builders.webp)

At a limit, no new agent starts. The work goes on by itself when the limit starts again. If it cannot wait, ask an admin to raise it. An admin does that here, or for [every space at once](view:sprout-admin#space-limits).

Chats with Sprout do not count here. They count for the person who chats. Where your organization has an AI gateway, work on a subscription does not count either.

```quiz
- ask: 'You change a space''s key code from BCN to SEA. What happens to a link with BCN-10?'
  right: 'It still works'
  wrong:
    - 'It breaks'
    - 'It opens the wrong item'
  why: 'A new code renames every item, and the old keys keep working.'
  part: 'Change how a space is set up'
- ask: 'You want to stop changes to a space, and still let people read it. What do you press?'
  right: 'Make read-only'
  wrong:
    - 'Archive'
    - 'Remove'
  why: 'Archive hides it from every list and from search.'
  part: 'Move or close a space'
- ask: 'What is the large card at the top of a space''s Overview?'
  right: 'The one thing that helps most right now'
  wrong:
    - 'The newest page in the space'
    - 'The last thing you opened'
  why: 'Press its button to do it.'
  part: 'Read the Overview'
- ask: 'Where do first drafts go, when nobody should read them yet?'
  right: 'Your own space'
  wrong:
    - 'The team''s space, under Docs'
    - 'A comment'
  why: 'No one else can open your own space.'
  part: 'Your own space'
```
