## Let someone in

Do it here first. Then do it in your own space.

![Let someone into a space](pictures/practices/let-someone-in.json)

1. Open the space. In its menu press **More**, then **Settings**, then **Members**.
2. Type the person's email address.
3. Pick what they may do, and press **Invite**.

   ![The members of a space, with the box to invite someone](pictures/members-list.webp)

If they have used Vantage before, they can open the space now. If not, they can open it the first time they sign in with that address.

## Pick what they may do

| Choice | What the person can do |
|---|---|
| Can view | Read everything and comment |
| Can edit | Also write pages, decisions, and work |
| Stakeholder | Send the team a [request](view:requests), and read what others asked for and what the team plans. Nothing else |
| Can file requests | Only send the team a [request](view:requests), and follow their own and the open ones |

Give the smallest one that lets the person do their work. You can change it later from the same row.

## Take someone out

Press **Remove** at the end of their row. What they wrote stays. They lose the space at once.

---

## Let in a whole team

Type the team's name in place of an email address, and pick it from the list. When someone joins or leaves that team, they gain or lose the space by themselves.

The row **Everyone in the organization** does the same for all people. In most spaces it is set to **Can file requests**, so anyone can ask the team for something.

## Let someone follow the work, and change nothing {#stakeholders}

Some people care how the work goes, but do not do it. A store lead waits for a new page. A director wants to know what is next. Make them a **Stakeholder**.

When they open the space, they see one page:

![A space as a stakeholder sees it: their requests, the other open requests, and the roadmap](pictures/space-stakeholder.webp)

- **Your requests** is what they asked for, and where each one stands.
- **Other open requests** is what other people asked for. A request someone kept private is not there.
- **Roadmap** is what the team plans: now, next, and later. Each line says how many people asked for it.

They can press **New request**, and they can watch anything on the page. They cannot read the team's notes, its pages, or its other work, and they cannot change anything.

The managers of the space's owner are stakeholders by themselves. You do not add them. This is not so in a Restricted space.

A person's own space takes no stakeholders. Only the person's manager can ask for something there, and they read what they asked for and the person's goals. See [Ask one of your people for something](view:requests#ask-a-person).

They find these spaces under **You are a stakeholder**, at the end of the list of spaces.

## Why someone is in the list who was not invited

People can see a space because of where it sits in the organization. A department's people can see the spaces under it. The column **How they are in** says which it is:

| It says | Why they are in |
|---|---|
| Owner | They own the space |
| Named here | Someone invited them |
| A team or a department | They are in that group |
| Manages the space's owner | They are the owner's manager, or a manager above. They are a stakeholder until you pick something else for them |

To check one person, press **Share** on any document, then **People**, then **See who has access**.

## Make a space more closed, or more open

Under **Settings**, **Level** has three choices.

| Level | Who can see it |
|---|---|
| General | Everyone in the organization |
| Internal | Its owner, its department, and the people of its program |
| Restricted | Only the people you name. Nothing in it can be exported or sent to a guest. |

Your own space is different. Only you and the admins can open it, at either level, and you can export anything in it. It cannot be Restricted. What must never leave goes in your restricted area, if an admin has turned one on for you.

## Let someone start agents

**Can start builders** is a switch on each row. With it on, the person can start an agent on this space's work. Without it, they ask first, and you get the question in your [Inbox](view:inbox).

Only someone who can edit may have it. The owner always does.

## Keep one part closed

A space can hold an area that only some of its members can open, such as **Legal** or **Security**.

1. The owner asks Sprout or another agent: "Add a Legal area to this space, and let these two people in."
2. To put a page or an item in it, ask: "Move this into Legal."

A person who is not let in sees no sign that the thing exists. Being an editor of the space does not open it. Each area has one person who can take things out again.

Use an area only for what must be hidden, such as a contract or a security problem. Most work is easier to do when the team can see it.

## Open one part to everyone {#everyone-area}

A space can also hold one area that all people in the organization can read, called **Everyone**. Use it when the space is closed but a few things in it are for all, such as how to ask the team for help.

1. The owner asks Sprout or another agent: "Open an Everyone area in this space."
2. To put a page or an item in it, someone who can edit the space asks: "Move this into Everyone, so all stores can read the opening hours."

   ![An Everyone area, as a person outside the space sees it](pictures/space-everyone.webp)

Say why each time. Vantage keeps who moved it, and why.

A person outside the space can read what is in the area, and they see the name of the space. They see nothing else of the space. Everyone who can edit the space can change what is in the area, and can move it back.

Two kinds of things never go in: a thing marked sensitive, and a thing in a closed area such as **Legal** or **Security**. Nothing in the area can be exported or sent to a guest. Move it back to the space first.

If most of the space is for everyone, set its level to **General** instead.

## Who may delete

Under the list of members, the owner picks who may delete a document: anyone who can edit, only the person who made it, or only the owner. An admin always can.

```quiz
- ask: 'A person only needs to ask your team for things. What do you give them?'
  right: 'Can file requests'
  wrong:
    - 'Can edit'
    - 'Can view'
  why: 'Give the smallest choice that lets a person do their work.'
  part: 'Pick what they may do'
- ask: 'Someone is in the list, and nobody invited them. How can that be?'
  right: 'The space sits under their department'
  wrong:
    - 'They guessed the address'
    - 'It is a mistake you should report'
  why: 'The column How they are in says which group lets them in.'
  part: 'Why someone is in the list who was not invited'
- ask: 'You remove someone from a space. What happens to what they wrote?'
  right: 'It stays'
  wrong:
    - 'It is deleted'
    - 'It moves to their own space'
  why: 'They lose the space at once, and their work stays.'
  part: 'Take someone out'
- ask: 'A closed area holds a page. What does an editor see who is not let in?'
  right: 'Nothing. There is no sign that it exists'
  wrong:
    - 'The title, and nothing more'
    - 'A lock they can open'
  why: 'Being an editor of the space does not open a closed area.'
  part: 'Keep one part closed'
```
