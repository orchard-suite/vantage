A decision is only as good as its reasons. Vantage keeps the reasons beside the decision, and it tells you when one of them stops being true.

## Read why something is believed

1. Open a [decision record](view:decisions) and scroll to **What it rests on**.

   ![What one decision rests on](pictures/claims-record.webp)

2. Read the first sentence. It says how many reasons hold the decision up, and what they are.
3. Read each reason under it. The blue link opens the place the reason came from.
4. Press **What that rests on** to go one step further down.

You never see a score. Vantage shows you the reasons, and you judge them.

An item and a page can have reasons too. On an item, open **What it rests on**. On a page, the link is under the title.

## See that a reason went out of date

Say a decision rests on a sentence in your notes, and someone corrects the notes. The decision may now be wrong. Vantage marks it at the top of its page:

![A decision whose reason moved](pictures/claims-stale.webp)

1. The line says which reason moved, and how.
2. Press **What it rests on** to go to it.

The decision still holds until a person changes it. The mark only asks you to look again.

Your agent can do the first look. It reads the source as it is now, and tells you if the reason still stands:

```prompt
A reason for CAN-0001 is out of date. Read what changed and tell me if the decision still makes sense.
```

## See what breaks if it is false

Press **What breaks if it is false** under the reasons. The page lists everything that stands on it.

![What breaks if these claims are false](pictures/claims-breaks.webp)

| The heading | What it means |
|---|---|
| **Falls with it** | It has no other reason left |
| **Weaker, and still held up** | It loses a reason and has another |
| **Its owner looks again** | Someone approved it while this was true |

## Write a claim down

A **claim** is one sentence that is true or false. It can be about anything: a service, a price, or what is good for your health. Agents write claims for you, each with its reasons:

```prompt
Read these two papers on salt. Write down what they show as claims in the Canteen space, and quote each paper.
```

Vantage looks for each quote in the place it came from. If the words are not there, it does not save the claim. So a quote you read here was really there.

---

## What counts as a separate reason

Two reasons are strong together when they came about apart. Ten pages that copy one study are still one study.

Vantage counts reasons that share a source or an author as one, and says so. The strongest claims have two reasons from two different fields.

## Where the reasons end

Every reason rests on another, until one does not. Vantage says what is at the bottom.

| The bottom | What it means |
|---|---|
| Something anyone could see | You can check it yourself |
| An axiom | It is taken as true, such as a rule of arithmetic |
| An assumption | Nobody has checked it. It is written down so you know |
| A decision maker's word | The people who decide said so |
| A web page or a place in code | It is outside Vantage, and Vantage watches it |

A decision that rests on an assumption is not a bad one. You just know where to look first when something goes wrong.

## When Vantage looks

- A change inside Vantage shows at once, on everything that rests on it.
- A quoted web page is read again once a day.
- Only what stands on the changed part is marked. The rest stays quiet.

```quiz
- word: claim
  means: 'One sentence that is true or false, with its reasons'
- ask: 'A reason for a decision is out of date. Does the decision still hold?'
  right: 'Yes, until a person changes it'
  wrong:
    - 'No, it is cancelled'
    - 'Only for one more day'
  why: 'The mark asks you to look again. A person decides.'
  part: 'See that a reason went out of date'
- ask: 'Five pages all copy one study. How many reasons is that?'
  right: 'One'
  wrong:
    - 'Five'
    - 'None'
  why: 'If the study is wrong, all five are wrong.'
  part: 'What counts as a separate reason'
- ask: 'Your agent quotes words that a page does not say. What happens?'
  right: 'Vantage does not save the claim'
  wrong:
    - 'Vantage saves it with a warning'
    - 'Vantage changes the quote'
  why: 'Vantage looks for the exact words first.'
  part: 'Write a claim down'
- ask: 'You want to know what else is wrong if a claim is false. Where do you look?'
  right: 'What breaks if it is false'
  wrong:
    - 'The history of the page'
    - 'Your Inbox'
  why: 'It lists what falls, what gets weaker, and what to look at again.'
  part: 'See what breaks if it is false'
```
