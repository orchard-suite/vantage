## Bring in a list

Sprout or your own agent moves work in for you. You give it the list, and check what it made.

1. Open [Sprout](view:sprout) and paste your list, or drag in the file.
2. Say where it goes: "Make these items in the Beacon space. Show me what you would make first."
3. Read what it shows. It has not made anything yet.
4. Say what to change. When it looks right, say "Go ahead".

A list under the headings **Now**, **Next**, and **Later** keeps that order.

## Bring in a Jira project

Pick one of two ways.

| You want | Do this |
|---|---|
| To stop using Jira for this | Move the tickets in. They become items here. |
| To keep working in Jira | Keep a copy here that follows Jira. |

For the first, ask: "Move the tickets of project SHOP into Beacon, with their comments and owners. Try it on ten first."

---

## What comes along

| In Jira | In Vantage |
|---|---|
| The ticket | An item, with a link back to the ticket |
| Issue type | The type, in Jira's own words |
| Epic or parent task | The item it is part of |
| Status | The [stage](view:kinds) that fits. Your agent shows you the list before it starts. |
| Assignee and reporter | The owner, and who asked for it |
| Comments, with dates | The notes of the item |
| Links between tickets | Links between items |
| Story points | Left out, unless you ask. Vantage has its own [sizes](view:items). |

If a person does not have an account here, their name is kept in the text.

## Bring in a help desk from YouTrack

A help desk project in YouTrack becomes the [requests](view:requests) of a space. The people who asked keep their place, and your team keeps its private notes private.

1. Pick the space that takes requests. If it has none yet, see [Requests](view:requests).
2. Ask your agent: "Bring the YouTrack help desk project HELP into Beacon as requests. Show me the count first." The agent reads YouTrack with a token from your computer.
3. Read the count. It says how many tickets come in, in which stage, and how many comments the asker can read.
4. Say which stage each open ticket goes to. When it looks right, say "Go ahead".

| In YouTrack | In Vantage |
|---|---|
| The reporter | The person who asked |
| A comment everyone on the ticket can read | A public note. The person who asked reads it too. |
| A comment only some people can read | A note for the team |
| A file | A file for the team |
| A closed ticket | A request that is **Resolved** |
| An open ticket | A request in the stage you chose |

If YouTrack does not say who can read a comment, it becomes a note for the team. The count tells you how many there are.

Nobody gets a message about the move. The person who asked follows each request that is still open, so they hear about the next answer. Each request links back to its ticket.

New tickets in YouTrack do not come along later. Tell people to ask here from now on. If your team still works in YouTrack for a while, ask for [a copy that follows it](#youtrack-copy) instead.

## Run it more than once

You can bring in the same project again. Tickets that are already here are not made twice. This helps when you try ten first and take the rest later.

## Keep a copy that follows Jira

A mirror is a space that shows a Jira project, or a set of Confluence pages. Nobody can change it here. When something changes in Jira, it changes here a little later.

To get one, an admin connects Jira first. See [Connect your systems](view:connectors). Then ask your agent: "Mirror the SHOP project into its own space."

- Each item keeps its Jira type. In the space's work list, press **Filter**, then **Type**, to see only the bugs or the stories. Press **Group** to gather the list by type or by epic.
- A story under an epic is a part of it here too, and so is a sub-task under a story. Open the epic to see its parts.
- Each Jira component becomes a choice in the **Component** field, even one no ticket uses yet. An item can be in more than one. To see the work of one, open the board and type `label: component=Payments` in its filter box.
- If a component in Jira assigns new tickets to its lead, a new item in it goes to that person here too, once you leave Jira. If an item is in two components, the first one by name decides.
- Each version in Jira becomes a [milestone](view:epics), with its date. Every ticket links to the versions it names. A milestone is **Shipped** when Jira says the version was released.
- The top of the space says how much of what the team uses in Jira comes across, such as **27% comes across**. Click it to open the move report.
- Each Jira board becomes a view of the space's board. Open the board, press **Kind** and pick the project's kind, then press **View**. It shows the same cards, in the same columns. If the board shows several Jira projects, you see the cards of each project that has a copy here, as long as you may open that copy.
- A Jira board may show something Vantage does not have, such as a project with no copy here. Then the board says so in one line above its columns, and gives the reason.
- Each Jira dashboard your team shares becomes a [dashboard](view:dashboards) of the space. A list stays a list, and a chart stays a chart. While the copy follows Jira, change the dashboard there.
- A few Jira tiles have no match here. The space's settings name each one, and why. Nobody can read a dashboard that a person keeps private in Jira, so ask that person to share it first.
- The space's settings list tickets that could not be placed, and why.
- The kind takes the moves Jira allows. If Jira does not let work go from **To Do** to **Done**, neither does Vantage once you leave Jira.
- Each move says who may make it: any member, the space's leads, a team, the person on the item, or only a rule. If a Jira role such as **QA leads** has no team here, the space's leads get its moves. Make a team with the same name, give it the space, and the next read hands the moves to that team.
- A move asks for the same fields it asks for in Jira. If Jira opens a form when a ticket goes to **Done**, so does Vantage. If Jira fills in or clears a field on the way, Vantage does too.
- A field Jira wants on every new ticket is one Vantage wants on every new item.
- The settings also list each Jira rule that did not come across, such as one that names a person, or one about a field your copy leaves out.
- The project's automation rules come along as [rules](view:kinds#let-a-rule-do-the-next-step). Jira runs them until you end the mirror, and Vantage runs them after. The connection to Jira must belong to a Jira administrator.
- A rule that sends an email, posts to a chat, or calls another system cannot do that part here. The settings list it, so an admin can build it.
- To start new work here while the old work stays in Jira, make a second space beside the mirror. Link new items to the old tickets.

## A copy that follows YouTrack {#youtrack-copy}

A YouTrack project can have a copy too. It works like a copy of Jira: nobody can change it here, and a change in YouTrack shows here a few minutes later.

An admin connects YouTrack first, with a permanent token. Then ask your agent: "Mirror the YouTrack project HELP into its own space, as requests." For a project that is not a help desk, leave out "as requests".

| In YouTrack | In the copy |
|---|---|
| An issue or a ticket, with its number | An item with the same number |
| The history of who changed what | The history of the item |
| A comment everyone on the ticket can read | A public note |
| A comment only some people can read | A note for the team |
| A comment someone changed later | The new words. The history keeps the old ones. |
| A file, or a picture inside a mail | A file of the item |
| People copied on a help desk ticket | People who asked too. They can read the request. |
| People who follow any other issue | People who follow the item |
| A board | A view of the space's board |

- Tell your agent when a person's email in YouTrack is not the one they use here. Then their tickets find them.
- A rule that YouTrack runs, such as a reminder or a ticket that closes by itself, does not come along. The move report names each one, so you can plan for it.
- When your team is ready, [switch over](#stop-using-jira-later) the same way as from Jira.

## See what comes across before you switch

The **Move report** is in the settings of the mirrored space. Vantage reads what the team uses in Jira about once a day and writes it for you.

Click a part, such as **Fields** or **Automations**, to see every thing in it. Each one has an answer:

| It says | It means |
|---|---|
| **Comes across** | It works here already. |
| **Comes across in part** | Some of it works here. The line under it says what is missing. |
| **No answer yet** | Nothing here does this job yet. Plan for it before you switch. |
| **The estate rebuilds it** | An add-on or an automation ties Jira to another system. Your own admins build that link again. |
| **Vantage takes it on** | An add-on or an automation does a job inside the old tracker. Vantage does that job itself. |
| **Dropped** or **Not used** | Nobody seems to use it, or your team left it out. It does not count. |

Under a workflow, you see who makes each move here, and each Jira rule that does not come across. Under an automation, you see each step that does not come across.

The report also lists people who have no account here and how much open work they hold. Ask them to sign in before you switch.

**What could not be read** names what Jira would not show, and what an admin can do to open it.

If the answer for an add-on is wrong, ask your agent to change it: "In the SHOP mirror, drop the Stamper add-on." Do the same for an automation. In a copy from YouTrack, each workflow says **No answer yet** until you give its answer.

## A copy of a Jira service desk

A service desk is the place where a team takes requests, such as IT help. Ask for the copy the same way: "Mirror the HELP project into its own space." Vantage sees that it is a service desk, and makes it a space of [requests](view:requests).

| In Jira | In Vantage |
|---|---|
| Request type, or issue type | The type of the request |
| Reporter | The person who asked. If your team filed it for a caller, the caller is the one who asked. |
| Approvers | The names under **Approvers** on the request |
| SLA, the time the desk promises | What each group of people is [promised](view:requests#promises) for the first answer and for the finish, in working hours |
| Queue | A view of the desk's board. Open the board, press **Kind** and pick **Requests**, then press **View**. |
| A caller's phone, email, or address | A contact detail. Only a restricted space keeps it. |

- There are two promises: the first answer and the finish. A Jira clock for a step in between does not come along. The move report names it.
- If you set a promise yourself, it stays as you set it.
- While the copy follows Jira, people still ask in Jira. When you end the copy, they can ask here.

### Where a caller's contact details go {#contact-details}

A caller's phone number, email, and address are private. So they are never a label, and you never see them in a list or in search.

If the space is **restricted**, they are on the page of the request, for the people of the space. In any other space, they stay in Jira. The space's owner sets this in its settings. See [Who can open a space](view:who-can-open).

If the space stops being restricted, Vantage deletes the contact details it kept.

Vantage knows such a field by its name or by what is in it. If it takes the wrong one, tell your agent: "Till number is not a contact detail." Words that someone typed in a comment or in the text of a ticket come along as they are.

## Stop using Jira later

When the team is ready, everything in the copy moves into the space where the team works. This cannot be taken back, so tell the team first.

1. Read the move report.
2. Open the settings of the copy, then **Source and access**. Check that **Sits under** names your team's space.
3. Press **Switch over**. Nothing moves yet. You see the plan: each item with its new key, and all that moves with it.

   ![The plan of a move, with each old key and the new key it gets](pictures/move-plan.webp)

4. Read the plan. If it has a part named **Settle these first**, do what it says there, then press **Switch over** again.
5. Press **Move everything into** your team's space.

The settings show how many items are left to move. You can close the page. If the move stops, the settings say why, and it goes on from the same place.

| What | After the move |
|---|---|
| An item | It has a new key in your team's space. Its Jira key, link, notes, files, and history come along. |
| An old key or an old link | It still opens the same item or page. |
| The types of work | They come along with their stages, rules, and boards. |
| Requests | A space has one list of requests. If your team has one already, the two join, and the plan shows which stage becomes which. |
| Dashboards, documents, and decisions | They are in your team's space. |
| The copy | It is empty and archived. |

The plan also names people who can read the copy but cannot open your team's space. The move does not let them in. If they still need the work, [add them](view:who-can-open) first.

If the copy sits under no space, it stays where it is. It becomes an ordinary space, and you can change everything in it. A copy of Confluence pages always does this.

The cards stay where your people put them, also when their code ships. To let code move them, [choose it for the kind](view:kinds).

## What to leave behind

Most old backlogs are full of tickets that nobody will ever do. Bring in what was touched in the last few months. The rest stays in Jira, and you can search for it there.

```quiz
- ask: 'Your team stops using Jira for a project. What do you ask for?'
  right: 'Move the tickets in'
  wrong:
    - 'A copy that follows Jira'
    - 'A dashboard of Jira'
  why: 'A mirror is for a team that keeps working in Jira.'
  part: 'Bring in a Jira project'
- ask: 'You bring in ten tickets to try, then the whole project. What happens to the ten?'
  right: 'They are not made twice'
  wrong:
    - 'You get two of each'
    - 'They must be deleted first'
  why: 'You can bring in the same project again.'
  part: 'Run it more than once'
- ask: 'What can you change in a mirror?'
  right: 'Nothing here. It changes when Jira does'
  wrong:
    - 'Anything'
    - 'Only the titles'
  why: 'To start new work, make a second space beside it.'
  part: 'Keep a copy that follows Jira'
- ask: 'What is best to do with a backlog that is years old?'
  right: 'Bring in what was touched in the last few months'
  wrong:
    - 'Bring in all of it'
    - 'Type it again by hand'
  why: 'The rest stays in Jira, and you can search for it there.'
  part: 'What to leave behind'
```
