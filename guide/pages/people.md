You need to be an admin for this page. Press your face at the bottom left, then **Admin**. The [control room](view:hub-settings#control-room) opens, and everyone is on it.

![Who has what: each person, with their department and their tools](pictures/one-who.webp)

## Find a person

1. Press the box **Find a person, department, tool, or space**, and type a name.
2. Press the name. The whole page now shows this person alone.
3. Press **Open them**. Their own page opens.

![One person's page: what is wrong, what their agent starts with, and where they can go](pictures/one-person.webp)

You can also press a name in the list. The arrows at the top go to the next person.

**Never signed in** means that this person works here or was given access, but they have not come yet. You do not have to make accounts. A person gets one when they sign in for the first time.

## Names from an issue tracker {#tracker-names}

When work comes in from an issue tracker, names come with it: people who left, a shared mailbox, the tracker's own robot. They have no agent, so this page does not count them or warn about them. A line under the list says how many there are.

Sometimes such a name is somebody who already is here. Then join the two, so their old work is theirs.

1. Press **See them** under the list.
2. Look at **Looks like somebody here**. Vantage found a person with the same name.
3. Press **Join** beside the name. Check the person, or pick another one.
4. Press **Join** again.

![Names from an issue tracker, with who each looks like](pictures/tracker-names.webp)

Check it first: there is no **Undo** for a join. The next import knows the person by itself.

## See what they hold and what they can open

Under **What their agent starts with**, press **Tools**. You see each tool they have, where it comes from, how often they used it in 30 days, and how often it failed. At the bottom of the page you see each space they can open. Press **Change** beside a space to change what they may do there.

A tool with a dashed edge is one that was taken from them. A yellow line at the top says what the rest of their department has and they do not.

## Give someone a tool, or take it back {#tools}

1. Open the person.
2. Press **Tools**, then **Take it** beside the tool. To give one, press **Give one** under the list.

![Give someone a tool](pictures/practices/give-a-tool.json)

To give a tool to many people at once, type the name of the tool in the box, press it, then press **Open** and its name. **Give it to a team or person** takes both.

![One tool, with who holds it and who it fails for](pictures/one-tool.webp)

They have it from their next conversation. Their computer gets it a few minutes later, or loses it, when Tender keeps the tools there. Until then the line you see after you press says what the computer still holds. **Undo** under **Changed by people** takes your last change back.

A tool that nobody has is on every person's list too, so you can give it to the first one.

Some tools need a second yes: one that signs in with a key of its own, or one meant for other people. You press **Give** the same way, and the tool waits under **Needs you**. **Decide** opens the place where somebody says yes or no. Taking a tool back never waits.

When a person changes teams, their tools change with them. Nobody presses anything. You get a notice, and **Changed by people** shows what they got and lost.

When a tool has no **Take it**, it is installed with a whole pack of others. The people who keep your tools change that pack.

## Let someone into a space

The owner of the space does this, on the space's **Members** page. [Choose who can open it](view:who-can-open) shows how.

## Stop someone's access

Open them, press **Change role**, then **Disable**. They cannot sign in, and their tokens and guest links stop working. What they made stays, and their own space passes to you. You can press **Enable** later.

Somebody who left can still hold tools. **Left, still holds tools** at the top of the page lists them, and **Take them all** takes every tool back.

---

## Give someone an admin role

Open them, and press **Change role**.

| Role | What they can do |
|---|---|
| **System reader** | Read every room of Admin, and change nothing |
| **System admin** | Run every room, Sprout too, but only read Keys |
| **Platform admin** | Open and change every space and every room |
| **Org reader** | Open every space and read it. This gives no admin rooms |

Give the smallest one that works. A System admin cannot change another admin. Only a Platform admin can.

The same place has a few more buttons:

- **Turn on restricted area** gives the person a private place that no admin can look into.
- **Turn their listener off** stops their agents from going on by themselves when an answer comes in.

## Put people in teams

A team is a list of people with a name. You can let a whole team into a space, or ask a whole team to approve.

![Put people in a team](pictures/practices/make-a-team.json)

1. Press **People and rules** in the menu on the left, then **Teams**.
2. Type a name and press **Make a team**.
3. Pick a person and press **Add**.

![A team made in Vantage](pictures/people-teams.webp)

Many teams come from your sign-in system. Change the members of those there, not here.

## See Vantage as someone else sees it {#view-as}

Somebody says, "I cannot see the page." Look for yourself.

![See Vantage as someone else sees it](pictures/practices/see-as-someone.json)

1. Open the person.
2. Press **See Vantage as**, with their name.
3. Open the page they told you about. You see exactly what they see.

   ![Vantage as another person sees it, with a bar at the top](pictures/people-as.webp)

4. Press **Exit** in the bar at the top.

You cannot change anything while you look. Each time you do this, it is written in [the list of changes](view:health#changes). Only a Platform admin can do it.

## See everyone's agents

Press **Agents** under **What runs**. Each one shows the person it works for, and what it may do alone.

![The agents of the whole organization](pictures/one-agents.webp)

**Take it back** ends what an agent may do alone. To cut one off at once, press **Keys** instead, find its key, and press **End it**. Tell its owner that you did.

```quiz
- ask: 'A new teammate needs an account. What do you do?'
  right: 'Nothing. They get one when they sign in'
  wrong:
    - 'Make the account and send a password'
    - 'Copy yours'
  why: 'A person gets one when they sign in for the first time.'
  part: 'Find a person'
- ask: 'A yellow line at the top of somebody''s page names a tool. What does it say?'
  right: 'Most of the department has this tool, and this person does not'
  wrong:
    - 'The tool is broken'
    - 'The person never used it'
  why: 'Open the person, press Tools, then Give one.'
  part: 'See what they hold and what they can open'
- ask: 'Which admin role do you give?'
  right: 'The smallest one that works'
  wrong:
    - 'Platform admin, to be safe'
    - 'The same as yours'
  why: 'A System reader can read every room of Admin and change nothing.'
  part: 'Give someone an admin role'
- ask: 'You use View as to look for a missing page. What can you change while you look?'
  right: 'Nothing'
  wrong:
    - 'Only that page'
    - 'Whatever that person can'
  why: 'You see exactly what they see, and each look is written down.'
  part: 'view as'
```
