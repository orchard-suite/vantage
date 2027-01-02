## Answer a question

When work cannot go on without you, the item says **Needs your answer**. The same question is in your [Inbox](view:inbox).

![Answer a question](pictures/practices/answer-a-question.json)

1. Read the question and the words that open it, which say why it came up.
2. Press an answer. That one press sends it, and the work goes on.

![A question on an item, with three answers to pick from](pictures/question-card.webp)

One answer may say **Recommended**. It is what the one who asked would do.

If no answer fits, press **Other** and write your own. You can paste a picture there.

## A question from an agent on your computer {#on-your-computer}

An agent in T3 Code can ask you something there. The same question opens in Vantage, for you alone. Answer it in either place, and it closes in both. It is not in your Inbox. You find it on **Orchestrate**, under **Needs you**.

[Start work and follow it](view:start-work#asks-in-its-app) shows how.

## Get help before you answer

Press **More about this**. It says what led here, why one answer is recommended, and what happens if you do not answer.

![A question with its background open](pictures/question-more.webp)

**For the agent** holds what only an agent needs, such as a file or a command. You can skip it. If Vantage said the question again in plainer words, the first ones are kept there too.

If you still do not understand it, press **Explain**. The question is then written again in plain words. **Something else** opens a talk about it, and the question stays open.

## Do a step only you can do

Sometimes the work needs your hands, your phone, or your sign-in. The item then says **Needs your step**.

1. Do what the card says. When it sends you to a page or a setting in Vantage, its name is a link. Press it, and that page opens at the right part.
2. Come back and press **I did it**.

![A step for a person, with the buttons that end it](pictures/question-step.webp)

An item can wait on more than one thing at once. The card then says so, such as **It waits on an answer and two steps**, and shows each one. The work goes on when all of them are done.

If you cannot, write why in the box and press **I cannot**. If it does not have to be done, press **Not needed**. The work goes on either way.

---

## When there is no button to press

Vantage can check many steps by itself. The card then has no **I did it**. Do the step, and the card goes away when Vantage sees that it is done. Press **Check again** if you do not want to wait.

## When it asks for a password or a key

Some steps have a box for a secret. What you type goes straight to a safe store. Vantage cannot read it back, and it is not written in any note. Your browser does not offer to save it.

Never type a secret into an ordinary answer or a note.

## See what happens after you answer {#after}

If Sprout asked, your answer goes to the conversation that asked, and Sprout goes on by itself. If it asked several things, it goes on after the last one.

You do not have to start it again. The item says **Your answer is in. The agent is picking it up** until the agent is back. That can take a while when the agent runs on a computer that is asleep. If the agent cannot come back, the item lets you start it again.

The item shows what you chose, and what Sprout is doing with it. If it says that Sprout has not picked it up yet, press **Continue in Sprout**. That sends your answer and opens the conversation.

## Change your answer

Open the item and look under **Notes**, in **Settled**. If work has already started on your answer, tell the agent what changed. [Give an agent an item](view:give-an-agent-an-item) shows how.

## Ask a question yourself

If your own item cannot go on until someone decides:

1. Press **+ Add a question that blocks it**, under the facts. A [request](view:work-the-desk#ask-the-asker) does not have this: there you ask the person who asked for it.

   ![The box for a question that holds an item up](pictures/question-block.webp)

2. Write what is not known yet, and press **Add question**.
3. It becomes a small item of its own. Open it, and make the person who has to answer its owner.

Your item now says it is blocked, and nobody starts it by mistake. To answer the question, its owner finishes it and writes the answer as the note. Your item is then free again.

## Who can answer

Only the person who was asked. Others can read the question. If you will be away, name someone to [answer for you](view:ruling).

```quiz
- ask: 'An item says Needs your answer. What happens to the work until you give one?'
  right: 'It waits'
  wrong:
    - 'It goes on with the recommended answer'
    - 'It is dropped after a day'
  why: 'One press sends your answer, and the work goes on.'
  part: 'Answer a question'
- ask: 'A step asks for a key. Where do you type it?'
  right: 'In the box for a secret on that card'
  wrong:
    - 'In a comment'
    - 'In the answer to another question'
  why: 'It goes straight to a safe store, and Vantage cannot read it back.'
  part: 'When it asks for a password or a key'
- ask: 'A step has no "I did it" button. Why?'
  right: 'Vantage can see by itself when it is done'
  wrong:
    - 'You are not allowed to do it'
    - 'The card is broken'
  why: 'Do the step. The card goes away, or press Check again.'
  part: 'When there is no button to press'
- ask: 'Your own item cannot go on until someone decides. What do you add?'
  right: 'A question that blocks it'
  wrong:
    - 'A tag'
    - 'A second owner'
  why: 'Make the person who has to answer the owner of that question.'
  part: 'Ask a question yourself'
```
