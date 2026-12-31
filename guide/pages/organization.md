## Read the tree

Press **Admin**, then **Organization and rules**.

![The departments, teams, and programs, as a tree](pictures/org-tree.webp)

Each row is an area. Under its name you see what kind it is, and its steward. The steward is the person who answers for that area.

A yellow dot means that something in it needs a look. Press **Needs a look** to see only those.

## See who can open what

Press an area. The table on the right has a row for each person and a column for each space.

![Who can open each space of a department](pictures/org-open.webp)

- **A** means that they can edit it.
- **V** means that they can read it.
- A dash means that they cannot open it.

A person can often open a space because of their place in the tree. If you change the tree, you can change who gets in.

## Give an area to somebody

A steward who is no admin sees the people, tools, and costs of their area in [the control room](view:hub-settings#your-team).

Every area should have a steward. **No steward** at the top lists the ones that do not.

Ask Sprout: "Make Cy the steward of Payments." The stewards above get a say if your rules ask for that.

---

## Change the tree

How you do it depends on where the tree comes from.

| Where it comes from | How to change it |
|---|---|
| Vantage itself | Ask Sprout: "Add a team named Returns under Technology" |
| Another system, such as a service catalog | Change it there. Vantage reads it again on its next run |

Vantage tells you which of the two you have when you try to change it.

If you take an area out, its spaces are not deleted. They belong to the whole organization until you put them in another area.

## Put a space in an area

1. Open the space, then **Settings**.
2. Under **Part of**, pick the area.
3. Press **Save**.

**Serves** is something else. It names a program that the space works for. For example, a space of the Platform team can serve the Beacon program.

## Decide where rules come from {#rules}

Rules that are written for an area count for all the areas under it. Press **Who sets the rules** to change this.

![Handing a subject to an area](pictures/org-rules.webp)

You can also hand out one subject. For example, the Platform team can write the rules about the cloud for everyone. Type the subject, pick the area, and say when the rules apply. Press **Preview** first. It shows what would change.

[The standard](view:standards) explains how these rules reach people.

## Move something to another space

1. Press **Move things**.
2. Type the address of the page, or the number of the decision.
3. Pick the new space and say why.
4. Press **Preview**, and then move it.

![Moving a page to another space](pictures/org-move.webp)

Every link to it still works, and the old address opens it too. **Undo** puts it back.

## Put your own pages in this guide {#guide}

Your organization has agents and tools of its own, and its own way to work. You can write pages about them. They stand in this guide, in a part with your name and your logo. The name is the one at the top of your organization's tree, on this page.

![The part of the guide with an organization's own pages](pictures/org-guide.webp)

Each person sees only what is theirs. A page about an agent shows only to the people who have the agent. Other people do not see its name, not even in a search.

1. Ask Sprout: "Start a guide for our organization, with a page for each agent and tool that people have." It writes the pages in a space.
2. Read them, and change what you want.
3. Press **Admin**, then **Organization and rules**, then **Guide**.
4. Press **Choose the guide**, and pick yours.

When you choose it, everyone who can sign in can read its pages, even if they cannot open the space. For that reason it cannot be in a [restricted](view:who-can-open) space.

The same page then shows what is missing.

![The admin's page: four numbers, and the pages that need a look](pictures/org-guide-admin.webp)

| What you can press | What it does |
|---|---|
| **Read the draft** | Opens the words an agent wrote for the page. Change what you want, and save |
| **Still right** | Keeps the page as it is. Press it when the agent changed, and the page is still true |
| **Write it** | An agent writes the page. You read it before anyone else does |
| **Put it away** | Takes out a page about an agent that nobody has any more |

You can also add a note to a page of this guide. For example, a note on [Items](view:items) can say which letters your numbers start with. Ask Sprout: "Add a note to the guide's page on items."

## Show your logo in the guide {#logo}

The logo comes from a [style](view:decks#give-every-deck-one-look). The pages use its square logo. If there is none, they use the wide one.

Ask Sprout: "Make a style with our logo, and use it for our guide." Give it the picture, as an SVG or a PNG. If your logo is hard to see on a dark page, give it a second one for that.

## See what an area costs

The number under **Spend** is what agents cost in that area this month. Press the area to see it by job and by space. The limits are on another page: [Sprout for everyone](view:sprout-admin#limits).

```quiz
- ask: 'In the table of who can open what, a cell says V. What does it mean?'
  right: 'They can read it'
  wrong:
    - 'They can edit it'
    - 'They cannot open it'
  why: 'A means that they can edit, and a dash that they cannot open it.'
  part: 'See who can open what'
- ask: 'You move a team in the tree. What else may change?'
  right: 'Which spaces people can open'
  wrong:
    - 'Their passwords'
    - 'The numbers of their items'
  why: 'A person can often open a space because of their place in the tree.'
  part: 'See who can open what'
- ask: 'You take an area out of the tree. What happens to its spaces?'
  right: 'They stay, and belong to the whole organization for now'
  wrong:
    - 'They are deleted'
    - 'They are archived'
  why: 'Put them in another area when you are ready.'
  part: 'Change the tree'
- ask: 'You choose a guide of your own. Who can read its pages?'
  right: 'Everyone who can sign in'
  wrong:
    - 'Only those who can open its space'
    - 'Only admins'
  why: 'For that reason it cannot be in a restricted space.'
  part: 'guide'
```
