Friction is anything that took your time and should not have. You did a step by hand that an agent could do. You got a question you could not answer. A tool failed, and you had to try again. Vantage counts these, so that somebody can fix the worst ones.

## Open it

1. Press `⌘K`, or `Ctrl K` on Windows.
2. Type "friction" and press **Open my friction score**.

![The top of the Friction page](pictures/friction-top.webp)

The numbers at the top are about you and your agents:

- **Cards that truly need you.** The line under it says how many others there were.
- **Questions** you were asked, for each 100 messages you typed.
- **Steps asked of you.** Things an agent could not do by itself.
- **Items filed today**, and how much of what your agents changed names its item or its feature.
- **Times your agents' work stopped** or was sent back.

Lower is better, with one exception. More items filed is not worse: each one says why something was made. And the more changes that name their work, the better.

## Find the worst one

Scroll down to **Friction points**.

1. Look at **A day, last 7 days**. The largest number costs you the most.
2. Look at **Trend**. It says if it gets better or worse.
3. Decide on one to fix.

![The table of friction points](pictures/friction-points.webp)

"Missing" means that nothing was counted. It does not mean zero.

---

## Find which cards waste your time

![Each kind of card, with how long it waits](pictures/friction-kinds.webp)

This table has one line for each kind of card in your Inbox.

- **Asks** says what the card wants. **Not yours to do** is the one to get rid of.
- **You or your agents ended** says who dealt with it. If your agents end most of one kind, you never needed to see it.
- **Middle wait** is how long a card like this usually waits.

## Fix it

| What you see | What usually helps |
|---|---|
| Many small cards of one kind | [Let an agent do that alone](view:agents-alone) |
| Many questions while something is built | Shape items before you start them |
| Many steps asked of you | See what they needed. Often it is a tool or a sign-in that an admin can add |
| Work that is sent back | Better **Done when** lines. See [Say what done means](view:proof) |
| Cards you never act on | Turn off the rule that makes them |

Make an item for a fix that takes real work, like any other bug.

## Deal with what Vantage noticed

Vantage also looks for things by itself, such as an item that nobody has touched for weeks. These come to your Inbox under **Upkeep**.

- **Follow up** makes work of it.
- **Nothing to do** closes it, and teaches Vantage that this was not useful.

The last table on the page, **Upkeep**, counts what you did with each kind. If you dismiss most of one kind, ask an admin to turn that kind off.

## Set a target

Ask Sprout: "Set the target for steps asked of me to 2 a day." The table then shows the target beside your number. You can also name a new kind of friction this way: "Count how often I have to look up a price by hand."

## For admins

**Admin**, then **Quality**, then **Friction**, shows the numbers of everyone together, or of one team. It never shows one person's numbers. Only that person sees those.

- **Tune these first** lists what is worth changing now.
- Next to each kind of card is a link to the setting that makes it.
- Each kind of notice can be turned on or off there.

### See what people correct Sprout on {#corrections}

People press a thumbs down under an answer, or write that it was wrong. Vantage puts the ones that are alike together.

![What people correct Sprout on, by kind](pictures/friction-corrections.webp)

- **Times** is how often it came up in the last 30 days. **30 days before** says if it gets better.
- Press a kind to read what was wrong and what people wanted. Vantage writes each line itself. It never says who.

You get one card in your Inbox, for the kind that comes up most. Press **Make it a work item** on it to have it fixed. Nothing is made until you press. If the same kind goes on after the fix, the card comes back.

```quiz
- ask: 'What is friction?'
  right: 'Anything that took your time and should not have'
  wrong:
    - 'A disagreement between two people'
    - 'A slow network'
  why: 'Vantage counts it, so that somebody can fix the worst of it.'
- ask: 'Which numbers on the page are good?'
  right: 'The low ones'
  wrong:
    - 'The high ones'
    - 'The ones that never change'
  why: 'Lower is better for all but items filed.'
  part: 'Open it'
- ask: 'A number says "Missing". What does that mean?'
  right: 'Nothing was counted'
  wrong:
    - 'It is zero'
    - 'An admin hid it'
  why: 'Missing and zero are not the same.'
  part: 'Find the worst one'
- ask: 'You get many small cards of one kind. What usually helps?'
  right: 'Let an agent do that alone'
  wrong:
    - 'Read them faster'
    - 'Snooze them all'
  why: 'Small, safe things do not have to come to you.'
  part: 'Fix it'
```
