## Ask a team for something

Do it here first. Then do it in your own space.

![Ask a team for something](pictures/practices/file-a-request.json)

1. Open the link the team sent you. If you are in the team's space, press **Work**. The link is under the list.

   ![The form for asking a team for something](pictures/request-form.webp)

2. Say what you need in one short sentence.
3. Say why. What goes wrong today, and for whom? This helps the team more than an idea for how to fix it.
4. Press **File the request**.

You do not need to be a member of the space. By default, everyone in the organization can ask.

## Follow your request

Open the request to see where it stands. You are also told when it moves.

| It says | What it means |
|---|---|
| **Incoming** | Nobody has looked at it yet |
| **With the triage agent** | An agent is reading it |
| **Triaged** | It has been looked at. A person decides next |
| **Under way** | The team said yes. The page shows the work and how far it is |
| **Resolved** | You have what you asked for |
| **Declined** | The team said no. The reason is on the page |

If the team has a question for you, it comes to your [Inbox](view:inbox). Answer it there.

When your request is done, the page shows your words beside what was made. If it is not what you meant, say so there, and it opens again.

## Answer a request

1. Open your space and press **Work**, then **Incoming**.

   ![New requests in a space](pictures/request-list.webp)

2. Open the oldest one.

   ![One request, with the choices for answering it](pictures/request-page.webp)

3. Choose one of three answers.

| Your answer | How to give it |
|---|---|
| Yes | Press the three dots, then **Accept by hand**. Make an item for the work, or name the item that already covers it |
| It is a duplicate | Press **It is a duplicate** and name the first one. Now you can see how many people want it |
| No | Press the three dots, then **Decline**, and say why |

The person who asked is told each time. Clear the list every few days. No answer is the worst answer.

---

## Look for the problem under the request

People often ask for a fix, such as "add a button here". Find out what problem they have. Two other people may have the same one and have asked for something different.

![One ask, one answer](view:slides-take-in-requests)

Sorting requests like this is called **triage**. Ask yourself:

1. What goes wrong today, and for whom?
2. Is it our program's problem, or another team's?
3. Is there work planned that already fixes it?
4. Does it go against something we decided?

## Let an agent read it first

Press **Align it with Sprout** on the request. An agent checks what the person says, looks for others with the same problem, and compares it with your program's decisions and plans. It writes what it found under **Alignment**, and says if the request fits.

It decides nothing. You still accept or decline.

A request from someone outside the team has to be checked like this before you can accept it. A question or a problem report does not. The space's owner says [who counts as outside](#who-asks).

A space can also have an agent that reads every request as it comes in. It sets the owner and the size, and marks duplicates. The space's owner turns it on under [Jobs](view:agents-alone).

Sometimes the agent cannot sort a request. Then the request goes back to **Incoming**, with a note that says why, and a person answers it. This happens when:

- The agent does not have what it needs. Its note says what is missing.
- The agent tried twice and did not finish.
- The job has spent its budget, or someone turned it off.

## What happens after you accept

- The request takes its state from the work. While the work is being built, the request says **Building**.
- Many requests can point at one item. The item shows everyone who asked.
- When the work ships, every request on it is resolved, and everyone who asked is told.
- If the work is dropped, you are asked what to do with the request.

If a request needs no work, such as a question you answered, press **Resolve** and write the answer.

## Choose who can ask

1. Open the space's **Settings**, then **Members**.
2. The whole organization is on the list as **Can file requests**. Remove that line to close the form to everyone but members.
3. To let in only some people, add them and give them that role.

A person with that role can send requests and see their own. They cannot open anything else in the space.

## Sort the people who ask into groups {#who-asks}

Each person who sends a request is in one group. The group says how careful the team is with it. The request's page names it beside who asked, and under **More details**, at **Asker group**.

Every space starts with three groups:

| Group | Who is in it | What happens to a request |
|---|---|---|
| Team | The owner and everyone who can edit the space | You can say yes or no at once |
| Managers | The owner's manager, their manager, and so on up | You can say yes or no at once |
| Outside | Everyone else, also people who can only read the space | It has to be checked against the program before you can say yes |

The space's owner can change them. Open the space's **Settings**, then **Who asks**.

![The groups of people who ask a space for work](pictures/space-lanes.webp)

1. Press **Edit** on a group, or **Add a group**.
2. Tick who is in it, or write the emails of the people. For a team, write **team:** and its short name.
3. Say if each request is checked first.
4. If you want, say who approves the design and who checks the finished work. This holds for all work that came from the group.
5. Press **Save**.

Order matters. A person goes into the first group that names them, and the last group takes everyone who is left. Press **Edit**, then **Move up**, to change the order.

Say the shop's owner wants a person to check everything the finance team asked for. They add a group called Finance, name the team, and set **Built work checked by** to **A person**.

## Requests from other apps {#from-other-apps}

Another app in your organization can send requests too, such as a **Send feedback** button in the shop's own software.

1. An admin opens **Admin**, then **Keys and secrets**, and adds the app.
2. They choose which kinds of item it may make, and which space they go to.

Requests from the app then arrive in **Incoming** like any other. If the app sends the same one twice, Vantage keeps one.

```quiz
- word: triage
  means: 'Sorting requests, and finding the problem behind each one'
- ask: 'What helps a team most when you ask for something?'
  right: 'Say what goes wrong today, and for whom'
  wrong:
    - 'Say exactly how to build it'
    - 'Mark it as urgent'
  why: 'The problem helps more than an idea for how to fix it.'
  part: 'Ask a team for something'
- ask: 'Someone asked for something you already have a request for. What do you press?'
  right: 'It is a duplicate'
  wrong:
    - 'Decline'
    - 'Accept by hand'
  why: 'Name the first one. Now you can see how many people want it.'
  part: 'Answer a request'
- ask: 'A person is named in two groups. Which one are they in?'
  right: 'The first one on the list'
  wrong:
    - 'Both'
    - 'The last one on the list'
  why: 'Each person is in one group. The last group takes everyone no other group names.'
  part: 'Sort the people who ask into groups'
- ask: 'Your request is done, but it is not what you meant. What do you do?'
  right: 'Say so on the request, and it opens again'
  wrong:
    - 'File a new one'
    - 'Nothing. A finished request is closed for good'
  why: 'The page shows your words beside what was made.'
  part: 'Follow your request'
- ask: 'An agent reads a request first. What does it decide?'
  right: 'Nothing. You still accept or decline'
  wrong:
    - 'If the answer is yes or no'
    - 'Who builds it'
  why: 'It checks what the person says and compares it with your decisions and plans.'
  part: 'Let an agent read it first'
```
