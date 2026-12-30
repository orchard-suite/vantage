An instruction is a sentence that an agent reads before it starts. "Write in short sentences" is one. You write it once, and every new conversation follows it.

## Write your own

Do it here first. Then do it for real.

![Tell Sprout one thing about you](pictures/practices/say-it-in-your-words.json)

1. Open [Your Sprout](view:your-sprout) and press **In my own words**.

   ![The box for your own instructions](pictures/words-yours.webp)

2. Write what you want, one thing on a line.
3. Press **Save**.

It counts from your next conversation. The ones that are already open keep the old words. Agents on your own computer get these words too, if they have the Vantage plugin.

## Write one for a whole space

If you own a space, you can tell every agent that works in it what to know.

1. Open the space, then its **Settings**.
2. Go to **Sprout in this space**.

   ![The box for a space's instructions](pictures/words-space.webp)

3. Write it and press **Save**.

Use this for things that are true for the work, not for you. "Prices are in euros and include tax" belongs here. "Keep it short" belongs in your own.

## Check what an agent was told

Open **Your Sprout** and press the bar at the bottom.

![Everything that Sprout reads first](pictures/tune-reads.webp)

You see the exact words, and who wrote each part. When an agent does something odd, look here first.

---

## Whose words win

An agent reads every layer below, from the top down. If two say different things, the later one wins.

| Layer | Who writes it | An example |
|---|---|---|
| The organization | An admin | Never send a customer's name outside |
| Your field | An admin | How engineers here release software |
| The space | Its owner | Prices are in euros and include tax |
| The persona | An admin | Answer like a careful editor |
| Your cards | You, in [Your Sprout](view:your-sprout) | Short answers, no lists |
| Your own words | You | Always give me the item's link |

A layer can change how an agent works. It can never give the agent more power. If you cannot open a space, no sentence makes your agent able to.

## Write instructions that work

| Do | Instead of |
|---|---|
| "End each answer with the next step" | "Be more helpful" |
| "Dates look like 3 May 2027" | "Use the right date format" |
| "Ask before you change a page I did not write" | "Be careful" |
| Take out a line that is no longer true | Add a second line that says the opposite |

- Say why, if the reason is not plain. An agent can then do the right thing in a case you did not think of.
- Keep it short. All the layers together can hold 44,000 characters. The more there is, the less each line counts.
- Try it. Open a new conversation and ask for something the line should change.

## What does not belong here

| If it is | Put it in |
|---|---|
| Something that was decided | [A decision](view:decisions) |
| A rule for how things are built | [The standard](view:standards) |
| How one item should be done | The body of the item |
| A fact about you | **About me**, in Your Sprout |
| A password or a key | [A connector's secret](view:connectors#secrets). Never in instructions |

## Go back to an older version

Every version is kept. The list is under the box, with who changed it and when. Press one to read it, and restore it if the new one was worse.

## For admins

The words of the organization and the personas are in **Admin**, then **Voice and rules**. They reach everyone, so try them on yourself first. See [Sprout for everyone](view:sprout-admin#voice).

```quiz
- ask: '"Prices are in euros and include tax." Where does this belong?'
  right: 'In the space''s instructions'
  wrong:
    - 'In your own words'
    - 'In a comment'
  why: 'It is true for the work, and not for you.'
  part: 'Write one for a whole space'
- ask: 'Two layers say different things. Which one wins?'
  right: 'The later one'
  wrong:
    - 'The longer one'
    - 'The one an admin wrote'
  why: 'An agent reads the organization''s words first, and your own words last.'
  part: 'Whose words win'
- ask: 'Which line works best?'
  right: 'End each answer with the next step'
  wrong:
    - 'Be more helpful'
    - 'Be careful'
  why: 'Say what you would see if the agent did it.'
  part: 'Write instructions that work'
- ask: 'What must never go into instructions?'
  right: 'A password'
  wrong:
    - 'A date format'
    - 'The reason for a rule'
  why: 'A password belongs in a connector''s secret.'
  part: 'What does not belong here'
```
