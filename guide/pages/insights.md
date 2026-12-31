## Where to find them

An **insight** is one thing Vantage noticed, with the proof and something to do about it. They come to the person who owns the thing they are about.

1. Press **Inbox**, then **Upkeep**.
2. Press one of the lines to open it.

![An insight in the Inbox, with what Vantage saw and two buttons](pictures/insight-inbox.webp)

A program's insights are also in the list on its [Overview](view:programs).

## Read one

| Part | What it tells you |
|---|---|
| The first line | What was noticed |
| The line under it | What to do about it |
| **What it is about** | The item, plan, or program |
| **What Vantage saw** | The facts it is based on |

Check the facts before you act. Press **Read it all** to open the thing it is about.

## Do one of two things

Do it here first. Then do it for real.

![Deal with what Vantage noticed](pictures/practices/settle-an-insight.json)

- **Follow up.** The insight is put on the item it is about, so whoever works on that item sees it. Then fix it there.
- **Nothing to do.** It is closed, and the same facts never raise it again.

Pick one for each insight. A list of fifty old ones tells you nothing.

---

## Tell Vantage why it is fine

If the thing is as it should be, press **Why it is fine** and say why in one sentence. The insight closes with your reason. The next person who looks into the same thing can read it.

If the facts change later, it can come back. For example, "Labels take twice as long" can return if they take three times as long.

## What Vantage looks for {#kinds}

| It noticed | What to do |
|---|---|
| Agents tried one item three times and got nowhere | Read what the last agent wrote. Then split the item, or answer what it asked |
| Items of one size keep taking more than one sitting | Split items of that size before you start them |
| Items have been under way longer than most finished ones took | Open each one. Finish it, split it, clear what holds it, or drop it |
| Work came back after it was finished | Find out what the check missed |
| Agents cost much more than usual this week | Look for one item that is running in circles |
| People take twice as long to answer as last month | Look at who has the questions |
| Items have waited more than 14 days for a ticket in another tool | Chase the ticket, or take the wait off |
| Cards do not match how far their code got | Move each card to where the work is, or [let code move them](view:kinds) |
| A milestone will probably be late | Open it and [shorten the path](view:forecasts) |
| An item is planned after items that wait for it | Move it earlier |
| Two items wait for each other | Take one of the links off |
| A decision still points at an older one | Bring it up to date |
| A program names a steward who is not in Vantage | Name someone who is |
| A space has boards or stages nobody has used in 90 days | Tidy them away |
| Pages use short names, such as POS, that no glossary explains | Add each one to a glossary page. Every page that uses it then links to what it means |
| Two pages in a space say the same thing word for word | Keep one, and link to it |
| Someone's questions to people are often unclear | Read a few, and change how that agent asks |
| A diagram's boxes, a repository, or an area has no page, no evidence, no owner, or one person who ever changed it | [Have an agent draft the page, name an owner, or say why it is fine](view:insights#dark-spots) |
| The same words keep finding nothing when people search | [Write what is missing](view:analytics#searches), or put their words on the page that has it |

## Fill in what nobody wrote down {#dark-spots}

Some parts of your estate have no page, or nobody who answers for them, or one person who knows them. Vantage looks for these each night. It makes one insight for each diagram, repository, or area, and you hold at most five at a time.

![An insight about boxes with no page](pictures/dark-spot.webp)

Open it, read what is missing, and pick one:

- **Have an agent draft it.** An agent reads the code and writes the page. Read what it wrote, then confirm it. The insight closes by itself once nothing is missing.
- **Name an owner.** Type the email of the person who answers for it. In your Inbox, press **I own it** when that is you.
- **It is fine as it is.** Say why in one sentence. It comes back only if a good deal more goes missing.

"Every commit is from one person" counts the commits Vantage has seen. The fix is a page the next person can read, or a second person who works on it.

The [Overview of a space](view:spaces) shows how much is documented, fresh, and owned.

## Clear many at once

Insights that say the same thing sit on one line in **Upkeep**, such as "6 things Vantage noticed". Press **Dismiss all** to close them together. Read the first two or three before you do.

## An insight as an item

An insight is also an item, so it has a page, an owner, and a history.

![The page of one insight](pictures/insight-page.webp)

You can assign it to someone, add a note, or [start an agent](view:start-work) on it. If it becomes a piece of work, link the two. The insight then closes by itself as acted on.

## Turn a kind off

A kind that people keep closing is turned off by itself. This happens after 10 answers in 30 days, when fewer than 1 in 5 led to anything. The people who had one open are told.

An admin can also do it by hand:

1. Open **Admin**, then **Quality**, then [Friction](view:friction).
2. Find the kind in the list of what makes cards.
3. Press the button beside it to turn it off, or on again.

```quiz
- word: insight
  means: 'One thing Vantage noticed, with the proof and something to do about it'
- ask: 'An insight comes to you. What do you do before you act?'
  right: 'Check the facts under it'
  wrong:
    - 'Ask an admin to turn it off'
    - 'Send it to your team'
  why: 'What Vantage saw lists what it is based on.'
  part: 'Read one'
- ask: 'The insight is true, and you will not do anything about it. What do you press?'
  right: 'Nothing to do'
  wrong:
    - 'Follow up'
    - 'Snooze, again and again'
  why: 'It is closed, and the same facts never raise it again.'
  part: 'Do one of two things'
- ask: 'You said why something is fine. Can that insight ever come back?'
  right: 'Yes, if the facts change'
  wrong:
    - 'No, never'
    - 'Yes, every week'
  why: 'For example, when something that took twice as long now takes three times as long.'
  part: 'Tell Vantage why it is fine'
- ask: 'People keep closing one kind of insight. What does Vantage do?'
  right: 'It turns that kind off'
  wrong:
    - 'It shows it to more people'
    - 'It makes it red'
  why: 'The people who had one open are told.'
  part: 'Turn a kind off'
```
