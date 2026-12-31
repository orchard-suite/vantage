## Write what done means

**Done when** is a short list on every item. Each line is one thing a person can see or check. Write it before the work starts.

> - A shopper sees the new address on the label.
> - A reprint shows the same address.
> - A parcel that is already packed keeps the label it has.

This list matters more than anything else you write. An agent works from it. Whoever asked for the work checks it. When every line is true, you can stop.

To write it, open the item and press **Write what the work is**, or [ask Sprout](view:sprout) to draft it with you.

## See how far it is

![A Done when list with two of three lines met](pictures/proof-list.webp)

A green box means the line is met. The words under it are the **proof**: what shows it is true.

Vantage ticks many lines by itself. It sees when code goes in, when a test passes, and when a release goes out. You do not report those.

When the work is in and lines are still open, press **Check it for me** in the box at the top. An agent tests each line and ticks the ones that are true.

## Tick a line yourself

Some things only a person can see, such as "the sign is up in every store".

![Tick a line of Done when](pictures/practices/tick-a-line.json)

1. Press **Mark a line met**.
2. Pick the line.

   ![Marking a line as met, with the proof for it](pictures/proof-mark.webp)

3. Pick what kind of proof you have, and fill it in. A note in your own words is fine.
4. Press **Met**.

If it turns out not to be true, press **Open again** beside the line and say why.

---

## Write lines that can be checked

| Write | Not |
|---|---|
| Checkout shows the total in under a second | Checkout is fast |
| Every store's home page shows the banner on March 1 | Banner rollout complete |
| A person with no account sees a sign-in page | Handle errors |

- One line, one thing.
- Three or four lines are enough for most items.
- Write what a person sees. If there is an exact test, put it under the line, indented.
- Say what must stay the same if that matters: "Parcels already packed keep their label."

## What counts as proof

| Proof | When to use it |
|---|---|
| A commit, a build, or a release | For software. Vantage finds these by itself when the change names the item's key. |
| A page or a decision | The work was to write something |
| A picture | The line is about how something looks. A release alone does not show that. |
| A message | Someone confirmed it by mail or in Teams |
| A note | You saw it yourself |

## Find the message that proves it

Work done outside Vantage often ends in a message, such as "the supplier has shipped it".

1. Press the three dots in the box at the top, then **Find proof in mail and Teams**.
2. Read what it found, and pick the right one.

It looks only in your own messages, and only when you ask.

## When a line changes

If you change the words of a line that was met, its tick comes off. What was proved is not what the line says now.

## What happens when every line is met

The item moves on by itself, as far as its [kind](view:kinds) lets it. It waits while an agent's change for it is not merged yet, so it never says done too early. In kinds where [code only shows](view:kinds), a person moves it. In some kinds a person has to look at it first. That person gets a card in their Inbox.

```quiz
- word: done when
  means: 'The list of what must be true when an item is finished'
- word: proof
  means: 'What shows that a line of the list is true'
- ask: 'Which line can someone check?'
  right: 'Checkout shows the total in under a second'
  wrong:
    - 'Checkout is fast'
    - 'Improve checkout'
  why: 'One line says one thing a person can see.'
  part: 'Write lines that can be checked'
- ask: 'A line is about how a screen looks. What proves it?'
  right: 'A picture'
  wrong:
    - 'A release'
    - 'The size of the change'
  why: 'A release alone does not show how something looks.'
  part: 'What counts as proof'
- ask: 'You change the words of a line that was already met. What happens to its tick?'
  right: 'It comes off'
  wrong:
    - 'It stays'
    - 'It turns yellow'
  why: 'What was proved is not what the line says now.'
  part: 'When a line changes'
- ask: 'When do you write the list?'
  right: 'Before the work starts'
  wrong:
    - 'When the work is done'
    - 'Only if someone asks'
  why: 'An agent works from it, and whoever asked checks it.'
  part: 'Write what done means'
```
