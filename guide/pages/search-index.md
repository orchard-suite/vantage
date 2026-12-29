Both parts of this page are for the people who run Vantage or build tools for it.

## Let people find Vantage pages in your company search

Many companies have one search for everything, such as Microsoft 365. Vantage can keep that search up to date.

1. In Microsoft Entra, make an app that may write to the search index. Give it the permissions in the table below.
2. Set `INDEX_TARGET` to `graph-connector` where Vantage runs, and give it the app's details.
3. Restart the worker. It makes two connections, one for pages and one for work.
4. In the Microsoft 365 admin center, turn both of them on.

| Permission | Why |
|---|---|
| `ExternalConnection.ReadWrite.OwnedBy` | To make its own two connections |
| `ExternalItem.ReadWrite.OwnedBy` | To put things in them |
| `User.Read.All` | To find people by their address |

A page that is saved shows up there within seconds.

People find only what they can open in Vantage. If they lose access to a space, its pages leave their search too.

---

## What goes into the search

| It has | It does not have |
|---|---|
| Pages, decisions, and journal days | Files on an item |
| Items, with their comments | Anything in an archived or deleted space |
| Who may read each one | Spaces with nobody to show them to |

## Check that nothing is missing

Vantage checks every night by itself. It compares both sides and puts back what is missing.

To do it now, ask your agent: "Run the search index check." It tells you how many were missing and how many it fixed.

If one person cannot find anything, look at their address first. Vantage finds a person in the directory by their email. If there are two people with the same one, it lets neither in.

## Test a change to Vantage {#proving}

If you build something for Vantage, such as a new job, do not try it on real work. Use a proving space. It is a small, separate Vantage with made-up people and made-up work.

Your agent does this with the tool `vantage_proving`. Tell it what you want to see:

```prompt
Open a proving space with the triage job. File a request as Bob. Then show me what the job did.
```

In a proving space the agent can:

| It can | So that |
|---|---|
| Act as one of the made-up people | You see what a person would see |
| Run a job at once | You do not have to wait for the night |
| Move the clock forward | You can test what happens after a week |

Nothing in it reaches a real person. It sends no mail, and it is in nobody's Inbox. Close it when you are done. If you forget, Vantage takes it away when nobody has used it for six hours.

```quiz
- ask: 'Someone loses access to a space. What about its pages in the company search?'
  right: 'They leave that person''s search too'
  wrong:
    - 'They stay until someone deletes them'
    - 'They show, but cannot be opened'
  why: 'People find only what they can open in Vantage.'
  part: 'Let people find Vantage pages in your company search'
- ask: 'One person finds nothing in the company search. What do you check first?'
  right: 'Their address'
  wrong:
    - 'Their browser'
    - 'The size of the index'
  why: 'Vantage finds a person in the directory by their email.'
  part: 'Check that nothing is missing'
- ask: 'You built a new job. Where do you try it?'
  right: 'In a proving space'
  wrong:
    - 'On one real item'
    - 'In your own space, at night'
  why: 'It has made-up people and made-up work.'
  part: 'proving'
- ask: 'What reaches a real person from a proving space?'
  right: 'Nothing'
  wrong:
    - 'Only mail'
    - 'Only cards in the Inbox'
  why: 'Close it when you are done. If you forget, it goes away by itself.'
  part: 'proving'
```
