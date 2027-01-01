## See the stages of a kind

A kind of work has its own stages. A bug may only need to be fixed and shipped. A contract may need two people to read it.

On any item, press the three dots in the box, then **How it flows**.

![The stages of a kind of work, drawn as boxes with arrows](pictures/kinds-flow.webp)

Each box is a stage. The number above it says how many items are in it. Work moves only along the arrows. The words under a box say what gets an item there, and who has to say yes.

## See every kind in a space

Open the space's **Settings** and press **Kinds of work**.

![The kinds of work in a space](pictures/kinds-list.webp)

## Add a kind

1. Press **Add a work type**.
2. Pick the closest template.

   | Template | Its stages |
   |---|---|
   | Expedited | Build it, then ship it |
   | Gated | Build it, test it, then a person says yes |

3. Give it a name and save.

Start with few stages. Add one only when work really waits there for something.

---

## Change the stages

1. Press **Open the flow editor** beside the kind, and scroll to **Change how it flows**.

   ![The stages of a kind, open for editing](pictures/kinds-edit.webp)

2. For each stage, set its name, its class, and what it means.
3. Under **Moves**, set which stage can follow which, and who may make that move: any editor (**author**), the space's leads (**lead**), the item's **owner**, or a team.
4. Save. Vantage first shows which items the change touches.

The class tells Vantage how to count a stage: **To do**, **In progress**, **Done**, or put away. Lists and dates use it, so it matters more than the name.

You cannot remove a stage that still has work in it. Move the work first.

## What can move an item on

| Set the move to | What happens |
|---|---|
| A person | Someone in the role you pick presses the button |
| An approval | A card goes to a person's Inbox |
| Proof | Vantage moves it when the [proof](view:proof) is there |
| An agent | Only an agent makes this move |

A move can also ask for something first, such as a note, a size, or a **Done when** list.

## Let a rule do the next step

A rule is a small step Vantage does by itself. It uses no AI. For example: when the last part is done, close the item above it.

Open **How it flows** and scroll to **Rules**.

![The rules of a kind of work, with how often each one ran](pictures/kinds-rules.webp)

Each rule says what starts it, what it does, and when it last ran. Three things can start one:

| What starts it | Example |
|---|---|
| Something happens to an item | It is made, it moves, a field changes, or someone writes a note |
| A time | Every Monday at 9 |
| A person | Someone presses a button in the item's menu, under the three dots |

A rule can move an item, change its fields or its owner, write a note, make a new item, or tell people in Vantage. It cannot send an email or call another system.

To add or change one, ask your agent: "When every part of an item is done, close it." A lead of the space says yes.

A move or a note can also say who did it: someone on the team, or the person who asked. So a help desk can have a rule like this: "The first of us to answer a request takes it." The asker writing more does not set it off.

- What a rule did is in the item's history, under the rule's name.
- A rule that fails five times in a row stops, and the leads are told why. Fix the cause, then press **Turn on again** beside the rule.
- You cannot remove a stage or a field that a rule uses. Change the rule first.

## Choose what code does to a card {#when-code-lands}

A team that codes names its cards in its commits. Vantage always links the code to the card. You choose what else happens, for each kind.

1. Press **Open the flow editor** beside the kind, and scroll to **When code lands**.

   ![The two choices for what code does to a card](pictures/kinds-code.webp)

2. Pick one. It is saved at once.

| Choice | What happens |
|---|---|
| Show it beside the card | People move the cards. Each card says how far its code got, such as "Code: Released". |
| Move the card | Cards move by themselves as their code lands and ships. |

The Work list of a space and boards that came from Jira start on **Show it beside the card**. So a card stays where your team put it, also after you stop using Jira.

A card may fall behind its code, or run ahead of it. The card says so, and after a few days Vantage names all such cards in one [insight](view:insights). Nothing is blocked.

When you turn on **Move the card**, nothing moves for code that landed before. Cards move from where they are when new code lands.

## Ask for fields on a move

A move can do more than change the stage. Ask your agent to set it up, in your own words. For example: "In Bug, going to Done must have a client. Ask for a note too, and give the item back to whoever asked for it."

| A move can | What people see |
|---|---|
| Need a field | The item does not move until the field is filled |
| Show a form | The fields open when someone drops the card or presses the button. Each shows the value it has now |
| Set or clear a field | It changes as the item moves, and nobody has to do it |
| Hand the item on | It goes to whoever asked for it, or to whoever made the move |

![The form that opens when a card is dropped on Done](pictures/kinds-form.webp)

A kind can also name fields that every new item needs. The **New item** window then asks for them, and does not make the item without them.

The flow editor keeps all of this when you change the stages.

## Choose who does each step

Under **Who does each step** in the space's settings, three choices hold for all kinds in it.

![Who sorts requests, approves designs, and checks finished work](pictures/kinds-steps.webp)

- **New requests**: a person sorts them, or an agent does.
- **Design approved by**: the agent goes ahead when you tell it to work, or a person has to say yes.
- **Built work checked by**: the proof is enough, or a second agent looks at it, or a person does.

A [group of people who ask](view:set-up-a-desk#who-asks) can need more. The strictest choice holds.

## List the types of request

The kind for requests has one more thing: a list of what people can ask for. Each type has its own form and its own owner, and can name who must approve it first. [Choose what people can ask for](view:set-up-a-desk#types) says how to set it. A type can also start an action when someone says yes to it. You [pick the action](view:set-up-a-desk#by-action) on the kind's page.

## Share a kind between teams

A kind can build on another one. It then uses that one's stages and moves.

You can still change what your team does differently. Rename a stage, add one, or leave one out, as in **Change the stages**. Vantage keeps only what you changed.

Say your kind builds on **Shop work**, and you rename **In review** to **Peer review**. Later someone renames **Doing** to **Building** in **Shop work**, and adds a stage. Both reach your kind, and your **Peer review** stays.

The kind's page says what it builds on, and lists each thing it does differently.

## Set how items are written

An admin sets the rules for titles and texts, for everyone. They are under **Admin**, then **Hub settings**, then **Writing**.

![The limits and section names for items](pictures/writing-limits.webp)

| Part | What it does |
|---|---|
| Limits | How long a title, an opening, and a line may be. Past it, the writer is told. Nothing is refused. |
| Sections | What the headings in an item are called |
| Rules | What good writing looks like here. Agents read these before they write. |
| Everyday words | Words to avoid, and what to write in their place |
| Examples | Whole items written the way you want them. Agents copy these most, so choose them with care. |

## Who can change a kind

The space's owner and its leads. When another editor changes one, it waits for a lead to say yes.

```quiz
- ask: 'What does the class of a stage tell Vantage?'
  right: 'How to count it, such as In progress or Done'
  wrong:
    - 'Which color to draw it'
    - 'Who made it'
  why: 'Lists and dates use the class, so it matters more than the name.'
  part: 'Change the stages'
- ask: 'A stage still has work in it. Can you remove it?'
  right: 'No. Move the work first'
  wrong:
    - 'Yes, and the work is dropped'
    - 'Yes, if you are the owner'
  why: 'Vantage shows which items a change touches before it saves.'
  part: 'Change the stages'
- ask: 'You set a move to Proof. Who moves the item?'
  right: 'Vantage, when the proof is there'
  wrong:
    - 'The person in the role you pick'
    - 'Only an agent'
  why: 'A move can also ask for something first, such as a note or a size.'
  part: 'What can move an item on'
- ask: 'Your kind builds on another, and you renamed one stage. The other kind gains a new stage. What happens to yours?'
  right: 'It gains the stage, and keeps your name for the other one'
  wrong:
    - 'Nothing. It stopped following when you changed it'
    - 'It loses the name you gave'
  why: 'Vantage keeps only what you changed. The rest still follows the kind you build on.'
  part: 'Share a kind between teams'
```
