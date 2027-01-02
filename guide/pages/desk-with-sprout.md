## Ask Sprout about the desk

[Sprout](view:sprout) can read every request you can read. It can also read your help pages, your other work, and your decisions. Ask it in your own words.

| You want to | Ask it like this |
|---|---|
| Start your day | What is late on our desk, and what should I answer first? |
| Know if it happened before | Did anyone ask about the card readers this year? What fixed it? |
| Catch up | What came in while I was away, and what is still open? |
| See what keeps coming back | What do people ask us most? Which help page is missing? |
| Write a help page | Turn the answer on this request into a help page |
| Change something | Give every open request about printers to Bob |
| Tell your manager | How many requests did we finish this month, and how many were late? |

Sprout names what it read, so you can check it.

## Ask about one request {#one-request}

1. Open the request.
2. Press **Sprout** on the left. It opens beside the request, and knows which one you mean.
3. Ask: "What do we know about this, and what would you do?"

![Sprout, open beside a request](pictures/desk-sprout.webp)

It reads the request, its notes, and older ones like it.

### Have it write the answer {#write-the-answer}

1. Ask: "Write a reply to Bob. Tell him we can do food shelves this month. Show it to me first."
2. Read it. Say what you want to change.
3. Say "Send it." The reply goes on the request, and the person gets it by email.

Sprout sends it in your name, and the request shows that your agent wrote it. If you want the answer to count as your [first answer](view:set-up-a-desk#promises), write it yourself. An answer from an agent does not count.

## Find out what is wrong {#find-the-cause}

A person writes "The till is slow." Is it the till, the network, or something you released today? Sprout can look for you.

What it can look at depends on the [tools](view:sprout-tools) your organization turned on. Ask it: "Which tools do you have for me?"

| If it can read | You can ask |
|---|---|
| Your list of systems and servers | What does this store's till run on? Who owns it? |
| Health and alerts | Was anything down at ten this morning? |
| Logs | Show me the errors from this service between nine and ten |
| Releases and changes | What changed before this started? |
| Mail and calendar | Has the supplier written to us about this? |

1. Open the request, and open **Sprout**.
2. Say what you want to know, and since when: "Bob says the till has been slow since ten. Look at what changed, and at the errors."
3. Read what it found. Press a source to see it yourself.
4. Ask it to keep what matters: "Write that as a note for the team."

Sprout opens only what you may open. If a tool is missing, ask an admin.

## Let an agent read it first

An agent can check a request before you decide. It checks what the person says, looks for others with the same problem, and compares it with your program's decisions and plans.

1. Open the request and press the three dots.
2. Press **Align it with Sprout**.

   ![The menu of a new request, with the check in it](pictures/desk-check.webp)

3. When it is done, open **Alignment** on the request. It says what the agent found, and if the request fits.

   ![What the agent found: who asked, if it is true, who else has the problem, and what is planned](pictures/desk-found.webp)

It decides nothing. You still accept or decline.

A request from someone outside the team has to be checked like this before you can accept it. A question or a problem report does not. The space's owner says [who counts as outside](view:set-up-a-desk#who-asks).

A space can also have an agent that reads every request as it comes in. It sets the owner and the size, and marks duplicates. The space's owner turns it on under [Jobs](view:agents-alone).

## Answer requests that share a need

People often ask for different things because of one problem. The agent reads all the waiting requests first, and looks for that. When it finds some that belong together, you get one card in your [Inbox](view:inbox) for all of them.

![Three requests on one card, with one need](pictures/request-set.webp)

The card says the problem once. It names one piece of work that would fix it. Under that is each request, with the answer the agent would give.

1. Read the problem and the work. You can change the work.
2. Look at each request. Change its answer or its words if you do not agree.
3. Untick a request that does not belong. It stays in your Inbox, on a card of its own.
4. Press the button at the bottom. It sends every answer you left ticked.

Each person gets their own answer, on their own request. The requests are never joined into one. If one answer cannot be sent, it stays on the card and says why. The others still go.

The agent also looks for a job that already does what was asked. If there is one, it does not suggest a no. It suggests that you turn the job on.

Sometimes many people ask for something your team can already do in another way. Then the agent leaves one note for your team, and only one. It says which help page to write.

When the agent is turned on, it also reads the requests that were already waiting. If it only reads a request when someone presses **Triage**, it takes just the waiting ones from people outside the space. A request the agent gave back stays with you.

Sometimes the agent cannot sort a request. Then the request goes back to **New**, with a note that says why, and a person answers it. This happens when:

- The agent does not have what it needs. Its note says what is missing.
- The agent tried twice and did not finish.
- The job has spent its budget, or someone turned it off.

---

## Let a job sort what comes in {#triage-job}

A [job](view:agents-alone) is work an agent does by itself. The **triage** job reads each new request, sets its owner and its size, and marks the ones that repeat another. It also reads the ones that already waited when you turned it on.

An email has no form, so the job fills one in. It picks the type, then fills each field that type asks with what the email says. It never guesses. A field the email says nothing about stays blank, and the request shows **Needs a look**. [Fill it in yourself](view:work-the-desk#needs-a-look).

The job can also answer a question by itself, from your help pages and nothing else. You choose this for each type of request. See [let Vantage answer from your help pages](view:set-up-a-desk#answers-by-itself).

An admin adds the job to your space first. Then its owner turns it on:

1. Open the space, then **Jobs**.
2. Find **triage**, and press **How it acts**.

   ![The triage job of a space, with how it acts and its switch](pictures/desk-job.webp)

3. Choose how much it does, and press **Save**. The table below says what each box means.
4. Press its switch.

| Box | What you choose |
|---|---|
| **Acts** | If it only suggests changes for a person to accept, or makes them itself |
| **Model** | Which model it works with. Leave it as it is unless you have a reason |
| **Budget** | The most it may spend, and in how many days |
| **Requests from outside the team** | How strictly it checks them |
| **Guidance** | What it should know about your desk, in your own words |

Not sure yet? Leave the job off, and press **Align it with Sprout** on a few requests. Turn the job on when you agree with what it writes.

## When people ask through Sprout {#sprout-as-the-door}

Your team's requests can also come from a chat. When someone tells Sprout that something is broken, it finds your team, looks at your [help pages](view:set-up-a-desk#help-pages) and your open requests, and sends a request only when nothing answers.

You see it in the line with the person's name: **through their agent**. Treat it like any other. The words are what the person agreed to send.

The better your help pages, the more people get their answer without a request.

## What stays with a person {#stays-with-you}

- **Yes and no.** An agent can say what it would answer. A person presses the button, unless your space says otherwise.
- **The promise.** A reply from an agent does not stop the clock for a first answer. An answer from your help pages counts only when the person who asked says it solved it.
- **An approval.** Only the person who was asked can give it.
- **What you can open.** An agent never reads more than the person it works for.

```quiz
- ask: 'Sprout answers a question about a request. What can it read?'
  right: 'What you can open yourself'
  wrong:
    - 'Everything in the organization'
    - 'Only the request'
  why: 'It works as you, and never reads more than you can.'
  part: 'stays-with-you'
- ask: 'Your desk promised a first answer in four hours. Sprout sends the reply. Did you keep the promise?'
  right: 'Not yet. Only a reply from a person counts'
  wrong:
    - 'Yes, every reply counts'
    - 'Yes, if the person who asked reads it'
  why: 'A reply from an agent does not count as a first answer.'
  part: 'write-the-answer'
- ask: 'Three people ask for different things because of one problem. What do you get?'
  right: 'One card in your Inbox, with an answer for each person'
  wrong:
    - 'One request that joins all three'
    - 'Three cards, each on its own'
  why: 'You read the problem once. Each person still gets their own answer.'
  part: 'Answer requests that share a need'
- ask: 'You press Align it with Sprout. Who decides after that?'
  right: 'You do'
  wrong:
    - 'Sprout accepts or declines it'
    - 'The person who asked'
  why: 'It writes what it found and says if the request fits. It decides nothing.'
  part: 'Let an agent read it first'
```
