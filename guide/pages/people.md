You need to be an admin for this page. Press your face at the bottom left, then **Admin**. The menu on the left has all the rooms.

![The rooms of Admin](pictures/admin-menu.webp)

## Find a person

1. Press **People and agents**.
2. Press a name.

![Everyone who has signed in, or was named](pictures/people-list.webp)

**Not yet in** means that somebody gave this person access, but they have never signed in. You do not have to make accounts. A person gets one when they sign in for the first time.

## See what they can open

![One person, with what they own and what they can open](pictures/people-one.webp)

The page lists the spaces they own and the ones that others let them into. **Everything they reach and rule** shows why they can open each one.

## Let someone into a space

This is not done here. The owner of the space does it, on the space's **Members** page. [Choose who can open it](view:who-can-open) shows how.

## Stop someone's access

Press **Disable** on their page. They cannot sign in, and their tokens and guest links stop working. What they made stays, and their own space passes to you. You can press **Enable** later.

---

## Give someone an admin role

Press one of the buttons at the top of their page.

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

1. Press **Teams**.
2. Type a name and press **Make a team**.
3. Pick a person and press **Add**.

![A team made in Vantage](pictures/people-teams.webp)

Many teams come from your sign-in system. Change the members of those there, not here.

## See Vantage as someone else sees it {#view-as}

Somebody says, "I cannot see the page." Look for yourself.

![See Vantage as someone else sees it](pictures/practices/see-as-someone.json)

1. Press **Organization**, then **Access**.
2. Press **View as** beside the person.

   ![View as, beside a person](pictures/people-access.webp)

3. Open the page they told you about. You see exactly what they see.

   ![Vantage as another person sees it, with a bar at the top](pictures/people-as.webp)

4. Press **Exit** in the bar at the top.

You cannot change anything while you look. Each time you do this, it is written in [the list of changes](view:health#changes). Only a Platform admin can do it.

## See everyone's agents

Press **Agents**. Each one shows the person it works for and what it may do alone.

![The agents of the whole organization](pictures/people-agents.webp)

Press **Revoke** to cut one off at once. Tell its owner that you did.

```quiz
- ask: 'A new teammate needs an account. What do you do?'
  right: 'Nothing. They get one when they sign in'
  wrong:
    - 'Make the account and send a password'
    - 'Copy yours'
  why: 'A person gets one when they sign in for the first time.'
  part: 'Find a person'
- ask: 'You press Disable on someone''s page. What happens to what they made?'
  right: 'It stays'
  wrong:
    - 'It is deleted'
    - 'It is hidden from everyone'
  why: 'They cannot sign in, and you can press Enable later.'
  part: 'Stop someone''s access'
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
