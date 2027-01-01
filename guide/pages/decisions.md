## When to write a decision down

Write a decision down when somebody could later ask "why is it like this?" Three kinds are worth it:

- A choice between two ways of doing something.
- A rule that everyone has to follow.
- A thing you will not do, and why.

A fact is not a decision. "The shop has 40 stores" belongs on a [page](view:pages).

A written decision is called a **decision record**. It has a number, such as BEA-3001, so people can point at it for years.

## Find the records of a space

Do it here first. Then do it in your own space.

![Find a decision](pictures/practices/find-a-record.json)

1. Open the space and press **Records** in the list on the left.

   ![Records, in the list of a space](pictures/records-open.webp)

2. Look at the top of the page first. **Needs your approval** holds the ones that wait for you.
3. The rest are below, sorted into groups such as **Security** or **Data**. The newest is first. Press one to open it.

   ![The decision records of one space](pictures/records-list.webp)

Looking for one thing? Type a word in the box at the top of the list. It reads every word of every record.

## Read a record

A record reads like an official paper. The top tells you what it is and whether it holds.

![The top of a decision record](pictures/record-top.webp)

1. Its number, and the group it is in.
2. What was decided, as a title.
3. Where it stands, the day it was decided, and whether anything here waits for you.
4. What it is tied to. [See what a record is tied to](#tied-to) tells you more.

**Decision** comes next. It is the only part you must follow. Each point has a number, so you can say "point 4" and everybody finds it.

![A decision, point by point](pictures/record-decision.webp)

1. A small mark says that a point changed since the day it was decided.
2. The record a point builds on is named beside it. On a small screen it is under it. Press it to read it.

Under the decision you find the rule it sets, if it sets one, and who signed it.

![The rule of a record, and who signed it](pictures/record-signed.webp)

The rest tells you why, and how:

- **Context** says why a choice was needed.
- **Consequences** says what it gives you and what it costs.
- **Alternatives** says what was turned down.
- **Design** is one way to do it, written by whoever worked it out. You may do it another way if yours is better.
- **History** lists every change since, and who made it.

![What a decision costs, and what was turned down](pictures/record-costs.webp)

The list on the left takes you to any part. If you want to suggest something new, read **Alternatives** first. Your idea may be there, with the reason it lost.

## Write a record

You do not have to fill in a form. Tell Sprout, or your own agent, what you decided and why:

```prompt
We decided to keep card numbers with the payment company and never in our own system. It costs a little more. It means a break-in here cannot leak them. Please write a decision record in Beacon.
```

It looks for a record that already covers this. If there is none, it writes one with your words as the Decision. Then it gives you the link. Read it. If it is right, press **Accept**.

## Change a record

Tell Sprout or your agent what changed:

```prompt
We changed our mind on BEA-3015. Reports go on a page, and the email only has the link.
```

The record keeps its number. **History**, near the bottom of the page, keeps the old words.

---

## Write one by hand

1. Press **New record** on the space's **Records** page.

   ![The form for a new record](pictures/record-new.webp)

2. Write a title that says what was decided. "Every release is signed" is good. "Release signing" is not, because it does not say what you chose.
3. Write the decision in a sentence or two.
4. Pick the group it belongs to, such as **Security**.
5. Press **Create**.

The record starts as **Proposed**. The form asks for the decision only. Ask your agent to add the context, the costs, and what you turned down, so that a new person can follow it.

## What each state means

| State | What it means | What you do |
|---|---|---|
| **Proposed** | It waits for a yes | Do not build on it yet |
| **Accepted** | It holds | Follow its Decision |
| **Declined** | Somebody said no | Nothing. It stays here with the reason |
| **Superseded** | A newer record took its place | Open the newer one. There is a link |
| **Deprecated** | The thing it was about is gone | Nothing |

## How the numbers work

A number has three parts. In BEA-3001:

- **BEA** is the space's own letters. A space's set of records is called its **registry**, and the letters are its prefix. They never change.
- **3** is the group. Every space starts with these seven: 0 Governance, 1 Infrastructure, 2 Security, 3 Data, 4 Compute, 5 Development, 6 Operations.
- **001** is the order. A number is never used twice.

A space without records has no registry yet. Ask your agent to make one and tell it the letters you want.

## Find one record in a long list

Type what you remember. One word is enough, and it can be from anywhere in the record: the title, a point, the context, or something that was turned down.

![A search of the records, with the words it found](pictures/records-search.webp)

1. The best match is first.
2. Under each title you see the words it found, and the part they are in. Press it, and the record opens with your words marked.

The list on the left cuts the records down. The number beside each choice says how many it leaves.

| Choose | To see |
|---|---|
| A **Status** | The records in that state |
| A **Category** | One group |
| **Sets a rule** | The ones that make a rule for everyone |
| **Something breaks it** | The ones that a check says somebody does not follow now |
| **Has an exception** | The ones that somebody may skip for now |
| **Cites one that no longer holds** | The ones that build on an old decision. Look at these first when you tidy up |

**By category** at the top right sorts the list another way. On a phone the filters and the order are four menus above the list.

With a record open, press `J` for the next one in the list and `K` for the one before. If you searched, they step through what you found.

## See what a record is tied to {#tied-to}

The card beside the title counts what hangs on a record. On a small laptop screen it is a row at the top right. On a phone it sits under the names of the people who decided, and a red link at the top says when something breaks the record.

![What a record connects to](pictures/record-ties-card.webp)

| Count | What it tells you |
|---|---|
| **Leans on** | The records this one builds on |
| **Cited by** | The records that build on this one |
| **Built on it** | The work, pages, and diagrams that follow it |
| **Breaks it** | The checks that fail against it now |

Read **Cited by** and **Built on it** before you change a record. They are what your change would touch.

Press **Open** to see each one.

![The records a record leans on, and the ones that cite it](pictures/record-ties.webp)

Each box says the part of the record where the link is. Further down, **Breaks it** names each service that does not follow the record, what is wrong there, and the features that run on it. **Built on it** sorts the work by feature.

![What breaks a record, and what was built on it](pictures/record-breaks.webp)

A count in red is not always a fault. Something may be allowed to wait: those are under **Excused from it**, with the day each one ends.

A decision often means work. While that work is open, it is on the record itself, under the decision.

![The items a decision needs](pictures/record-owes.webp)

If a decision needs work and this list is empty, the work has been forgotten. Make an item and link it to the record.

## Change the record, or write a new one? {#change-or-new}

| What happened | What to do |
|---|---|
| You made it clearer, wider, or narrower | Change the record |
| Part of it is wrong and the rest holds | Change the record |
| You picked another tool or place for it | Change the record |
| You found a better way to do the same thing | Change its **Design**. No approval is needed |
| You now want the opposite | Write a new record that replaces the old one |
| What it was about is gone | Ask your agent to mark it **Deprecated** |

If a change to an accepted record comes from somebody who cannot approve it, the record shows the old words and the new words side by side. The old words hold until its owner says yes. [Ruling on decisions](view:ruling) shows how.

## Say that a record is wrong

You may find a better way than somebody else's decision. Do not work around the record. Tell your agent what is better, and give it proof:

```prompt
BEA-3014 says to copy orders each night. The last two outages started in that copy. Challenge it: reports can read from the Shop API.
```

This is called a **challenge**. It shows on the record, with your proof, and it goes to the people who decide.

![Two challenges on one record](pictures/record-challenges.webp)

The record still holds until they answer. They can change the record or say that it stands.

## Point at a record from other places

- On a page or in a comment, write the number, such as BEA-3001. It turns into a link.
- On a diagram, a box can name the records that cover it. Ask your agent to add them.
- On an item, use **Link** and pick **Follows the decision**.

Each of these shows up on the record, in the card beside its title.

```quiz
- word: decision record
  means: 'A decision that was written down, with a number to point at'
- word: registry
  means: 'A space''s set of decision records'
- ask: 'Which part of a record must you follow?'
  right: 'The Decision'
  wrong:
    - 'The Design'
    - 'The Context'
  why: 'The Design is one way to do it. You may do it another way if yours is better.'
  part: 'Read a record'
- ask: 'What is worth a record?'
  right: 'A choice someone could later ask about'
  wrong:
    - 'A fact, such as how many stores there are'
    - 'What you did today'
  why: 'Write it down when somebody could ask "why is it like this?"'
  part: 'When to write a decision down'
- ask: 'A record is Proposed. May you build on it?'
  right: 'Not yet. It waits for a yes'
  wrong:
    - 'Yes, if you like it'
    - 'Yes, after a day'
  why: 'Accepted means it holds.'
  part: 'What each state means'
- ask: 'You found a better way than a decision that holds. What do you do?'
  right: 'Challenge it, with proof'
  wrong:
    - 'Work around it quietly'
    - 'Delete the record'
  why: 'The record still holds until the people who decide have answered.'
  part: 'Say that a record is wrong'
```
