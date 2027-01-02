## Set it up in this order {#in-order}

You can take requests right away. A new space has a form, three types, and three groups. These steps make the desk yours. Each one is its own part of this page.

1. [Say who works the desk](#who-works-it). They get the page that lists every request.
2. [Choose who can ask](#choose-who-can-ask). Most teams leave it open to everyone.
3. [Choose what people can ask for](#types). Five to ten types is enough to start.
4. [Write your help pages](#help-pages). Three pages are a good start: the three things people ask most.
5. [Take requests by email](#by-email), if people write to you today.
6. Decide how the desk works in its [Playbook](view:playbook#decide): when you are open, what comes first, and how fast you answer. The person who runs the desk can do this. Until they do, it works the way most desks do.
7. Ask a colleague to send you a request by form and one by email. Answer both, and let them show you the emails they got.
8. Tell people where to ask. Send them the link to your form.

The space's owner does most of this in the space's **Settings**. An agent can do most of it for you: tell it what you want in your own words.

## Say who works the desk {#who-works-it}

The people you name open a page called [Desk](view:work-the-desk#the-desk). It lists every request your space gets.

1. Open the space's **Settings**, then **Service desk**.
2. Type a person's email. For a team, type **team:** and its short name.
3. Pick what they do, and press **Add**.

   ![The people on a desk, in the settings of its space](pictures/space-desk.webp)

| Pick | What they can do |
|---|---|
| **Works the desk** | Open every request of the space, and answer it |
| **Runs the desk** | The same. They are the manager of the desk |
| **Reads its numbers** | See how the desk is doing. They cannot open a request |

None of them can open anything else in the space because of this. To let someone read the rest too, [make them a member](view:who-can-open).

From then on, a new request belongs to nobody until someone takes it. A [type](#types) that names an owner still goes to that person.

### Name your phone queues {#phone-queues}

Do people also call you? Then a missed call can wait on the Desk, next to the requests.

Under **Phone queues**, press **Add a phone queue** and pick yours. You see this when your hub reads your calls. If you don't, ask your admin.

## Choose who can ask

1. Open the space's **Settings**, then **Members**.
2. The whole organization is on the list as **Can file requests**. Remove that line to close the form to everyone but members.

   ![The members of a space, with the line for the whole organization](pictures/desk-who.webp)

3. To let in only some people, add them and give them that role.

A person with that role can send requests, and read their own and the open ones. They can also read the space's [help pages](#help-pages). They cannot open anything else in the space.

To let someone also read all the open requests in one list, and what the team plans, make them a [stakeholder](view:who-can-open#stakeholders).

## Choose what people can ask for {#types}

A new space takes three types of request: a question, a problem, and a change. You can put your own list in their place, such as "A key to a store" or "A new report".

Ask your agent to do it. Tell it these things about each type:

| What you say | What it does |
|---|---|
| Its name, and when to pick it | People see both on the form |
| If it is a question, a problem, or a change | Only a change is checked against your program's decisions |
| What the form should ask | Those boxes show when someone picks it, and no others |
| Who owns it | New requests of this type go to that person or team |
| Who must approve it | The team cannot accept one until they all say yes. See [requests that need a yes first](#approvers) |
| Who must approve each reply | No reply goes out until they all say yes. See [replies that need a yes first](#reply-approvers) |
| If Vantage may answer it | Only for a question. Vantage answers a new one from your [help pages](#answers-by-itself), when one of them has the answer |
| If it is open or private | Everyone who can ask here can read an open one. If you do not say, it is private. See [who can read a request](view:work-the-desk#who-reads) |

A type with its own questions looks like this to the person who asks:

![A form for something to buy, which asks for the manager and the cost](pictures/desk-foot.webp)

Name every type you want. Your list takes the place of the first three.

## Answer people before they ask {#help-pages}

Do people ask you the same things again and again? Write the answers down once, in one document of your space, with a page for each. Then name it as your help pages:

1. Open the space's **Settings**, then **Help pages**.
2. Pick the document.

![The help pages of a space, in its settings](pictures/space-help.webp)

From then on:

- Everyone who can ask your team can read that document. They can open nothing else in the space because of it.
- The form shows the pages that fit while a person types.
- Your team can send a page as a reply, with one press.

The space's owner and Platform admins can change it. Pick **None** to stop. The document stays where it is, and people outside the space can no longer open it.

Give each page a title in the words people use when they ask, such as "When a delivery is late". The form looks at the title first, then at the headings, then at the rest.

### Let Vantage answer from your help pages {#answers-by-itself}

Someone asks a question at night, and the answer is on one of your help pages. Vantage can send it to them at once. Nobody on your team has to be there.

1. Write your help pages, and name them as above.
2. Turn on the [triage job](view:desk-with-sprout#triage-job). It is the one that reads each new request.
3. Ask your agent: "Let Vantage answer our questions from the help pages." It changes the type of request for you. You can turn it on for each type that is a question.

What happens with each new question of that type:

| Your help pages | What Vantage does |
|---|---|
| One of them has the answer | It writes one reply, with a link to the page. The person gets it by email, and is asked if it solved their question |
| None of them has the answer | It writes nothing to the person. The request waits for your team, as always |

![A question that Vantage answered from a help page, as the person who asked sees it](pictures/request-answered.webp)

**Did a customer ask, or someone else outside your organization?** Then the answer waits for your team as a [draft](view:work-the-desk#drafts). It goes out when one of you presses **Send**.

**The request stays open.** It waits in **New** until the person says the answer solved it, or someone on your team takes it. If they say no, your team is told, and a person answers.

**It uses your help pages and nothing else.** It never uses your team's notes or another request. It never answers a problem or a change.

**It answers once.** After that, a person does.

Did a person have to answer a question, because no help page had the answer? Then your space gets [one card](view:insights) that says which page to write. Write the page, and send it to the person as a reply. The card closes by itself.

To stop, ask your agent to turn it off for that type.

## Take requests by email {#by-email}

Some people would rather write an email than fill in a form. Give your space its own address, and each email to it becomes a request.

1. Ask your admin which addresses reach the mailbox that Vantage reads.
2. Open the space's **Settings**, then **Requests by mail**.
3. Type the address, such as `desk+shop@example.com`, and press **Save**.

![The address of a space, in its settings](pictures/space-mail.webp)

From then on:

- The request form shows the address.
- An email to it lands in **Incoming**, from the person who sent it, with its files. The page says it came **by mail**.
- When someone answers that same email, their words land on the request as a reply. It works for anyone they copied too. Only the new words go on it, not the email they quote.
- Someone who may not ask your team gets an email that says whom to ask.
- Someone at your company can write before they ever open Vantage. Their request waits for them there.
- An email from someone your company does not list, or that may be a fake, gets no answer. To take email from customers, [name the list they are on](#customers). So does one a machine sent, such as an out of office reply.

Each space needs its own address. An email does not say which type of request it is, so pick the type when you answer it.

The space's owner and Platform admins can change the address. To end it, press **Stop** beside **Stop taking mail**. Don't see **Requests by mail**? Your admin has not turned it on.

## Promise how fast you answer {#promises}

The quickest way is your [Playbook](view:playbook#decide). One answer there sets the same time for everyone.

Each group of people can also have its own promise. In **Who asks**, press **Edit** on a group and fill in one or both:

| Box | What you promise |
|---|---|
| **First answer within** | A person on the team replies, or the request moves, in this many working hours |
| **Resolved within** | A question or a problem is closed in this many working hours |

![The form of a group, with its two promises near the end](pictures/desk-group.webp)

Leave a box empty to promise nothing.

Say the shop wants to answer its managers in half a day. For the group Managers, type `4` in **First answer within**.

**Only working hours count.** Nights, weekends, and days off do not. A working day runs from 9:00 to 17:00, unless an admin [sets other hours](view:time#working-day) or your desk [has its own](view:playbook#parts). A request sent on Friday at 16:00 with a promise of 4 hours is due on Monday at 12:00.

**What counts as a first answer:**

- a reply to the asker from a person on the team
- a move the asker is told of, such as **Accept** or **Decline**
- an answer Vantage wrote, but only when the asker says it solved it

A note for the team does not count. Neither does a reply from an agent.

**The clock stops** while you wait for the person who asked. It goes on when they answer. Your [Playbook](view:playbook#parts) can stop it only for a question, or never.

**A change has no time to be resolved in.** It shows the day the work is likely done.

You are told when a quarter of the time is left, and again when it is late. If nobody works on the request yet, its owner is told. If it has no owner, the space's owner is told. The asker does not see the promise.

To see how often you keep your promises, ask your agent for the **targets** of your request list. It counts what was met and missed, by group and type.

---

## Sort the people who ask into groups {#who-asks}

Each person who sends a request is in one group. The group says how careful the team is with it. The request's page names it beside who asked, and under **More details**, at **Asker group**.

Every space starts with three groups:

| Group | Who is in it | What happens to a request |
|---|---|---|
| Team | The owner and everyone who can edit the space | You can say yes or no at once |
| Managers | The owner's manager, their manager, and so on up | You can say yes or no at once |
| Outside | Everyone else, also people who can only read the space | It has to be checked against the program before you can say yes |

Your own space has one group: your manager. You cannot change it. See [Ask one of your people for something](view:requests#ask-a-person).

In any other space, the owner can change the groups. Open the space's **Settings**, then **Who asks**.

![The groups of people who ask a space for work](pictures/space-lanes.webp)

To change a group, or add one:

1. Press **Edit** on a group, or **Add a group**.
2. Tick who is in it, such as **Stakeholders**, or write the emails of the people. For a team, write **team:** and its short name.
3. Say if each request is checked first.
4. If you want, say who approves the design and who checks the finished work. This holds for all work that came from the group.
5. If you want, promise [how fast you answer](#promises).
6. Press **Save**.

Order matters. A person goes into the first group that names them, and the last group takes everyone who is left. Press **Edit**, then **Move up**, to change the order.

Say the shop's owner wants a person to check everything the finance team asked for. They add a group called Finance, name the team, and set **Built work checked by** to **A person**.

### Take requests from customers {#customers}

Your customers do not sign in to Vantage. They can still ask your team by email, when your company keeps a list of them in its catalog. You name that list as a group.

First, [give your space an address](#by-email). Then, in **Who asks**:

1. Press **Add a group**, and give it a name, such as **Stores**.
2. Under **Who is in it**, pick **People outside, on a list**.
3. Say what the list holds, such as **Store**. Under **Only where**, you can leave some out, such as the stores that closed.
4. Say how to find its contacts, and which field holds their email. Ask the person who runs your catalog if you do not know.
5. Under **Adds a contact**, pick the action that puts a new person on the list.
6. Press **Save**. Vantage tells you if the catalog has no such thing.

![A group of people outside, with the list that holds them](pictures/space-list.webp)

From then on:

- An email from a contact is a request in that group. Its page shows the store they belong to, with a link to it.
- They get your answers by email, and answer the same way.
- An email from someone not on the list [waits for your team](view:work-the-desk#unknown-sender). Nobody answers it until you say who it is.
- When the catalog is down, new emails wait, and come in by themselves later.

Don't see **People outside, on a list**? Your admin has not joined Vantage to a catalog or a mailbox yet.

## Requests that need a yes first {#approvers}

Some requests are not for the team alone to decide, such as a key to a store or money to spend. Their type can name who approves them. Tell your agent who that is:

| You can name | Who then answers |
|---|---|
| A person | That person |
| A team | Anyone in the team. One yes is enough |
| Someone the asker picks | The form asks for a person, such as "Your manager". Whoever is named there |

**If you must approve one:** a question comes to your [Inbox](view:inbox).

1. Read the request. You see the shorter page, and nothing else in the team's space.
2. Pick **Approve** or **Decline**.
3. If you decline, say why. The person who asked reads your reason.
4. Press **Send**.

![The page of a request, as the person who must approve it sees it](pictures/request-approve.webp)

When everyone has said yes, the team can accept the request. One **Decline** ends it. The person who asked can answer back, and then you are asked again.

If the request changes after you said yes, you are asked again.

**If you asked:** your page names who it still waits for. You cannot approve your own request, even if you are on the list. If you are the only one on it, ask the team to name someone else.

## Replies that need a yes first {#reply-approvers}

Some answers should be read by someone else before they go out, such as what you tell a customer about money. A type can name who approves its replies. Tell your agent who that is. You can name the same people as for [approving a request](#approvers).

From then on, each reply on a request of that type waits as a [draft](view:work-the-desk#drafts), also one you wrote yourself.

1. Each person you named gets a question in their [Inbox](view:inbox), with the words of the reply.
2. They pick **Approve**, or **Decline** and say why.
3. When everyone has said yes, **Send** shows on the draft, and someone on your team presses it.

![A draft reply that waits for the person who must approve it](pictures/request-draft-waits.webp)

The draft says who it still waits for. If you change its words, they are asked again. If someone says no, change the words, or throw the draft away. The request itself stays as it is.

## Ask again when they do not answer {#follow-ups}

You asked someone a question, and they never wrote back. It is easy to forget them. A type can remember for you: it says how long to wait, and how many times to ask again.

Tell your agent, such as: "When we ask about a **How do I** request, wait two working days for an answer, and ask again three times." You can wait 1 to 30 working days, and ask again 1 to 10 times.

Nights, weekends, and your organization's days off do not count. If you ask on a Friday afternoon and wait two working days, the time is up on Tuesday afternoon.

When the time is up:

1. A [draft](view:work-the-desk#follow-ups) waits on the request. It asks again, and links the [help pages](#help-pages) that fit.
2. Someone on your team reads it and presses **Send**. Nothing goes out by itself.
3. If they still do not answer, the next draft comes after the same number of days.
4. After the last one, the owner of the request decides [what becomes of it](view:work-the-desk#no-answer).

When the person answers, it all stops.

Does your [Playbook](view:playbook#decide) say what to do when a customer goes quiet? For this type, these numbers are used instead. The ticket does not close by itself.

## Let an action do the work {#by-action}

Some requests need the same steps each time, such as resetting a sign-in. If Orrery has an action that does those steps, saying yes can start it. Nobody has to do the work by hand.

1. Ask your agent to say that the type is fulfilled by an action.
2. Open the space's **Settings** and press **Kinds of work**. Press **Open the flow editor** beside the kind for requests.

   ![The kinds of work of a space, each with the button for its flow](pictures/desk-kinds.webp)

3. Scroll to **Requests an action fulfils**.

   ![The types an action fulfils, each with its action](pictures/request-action.webp)

4. Next to the type, pick its action.

The owner of the type can pick the action, and so can the space's leads. Until one is picked, nobody can accept a request of that type.

Now accept a request of that type. The action starts in your name, and the request says **Under way**. Press **Open it in Orrery** to see how far it is.

![A request that an action works on](pictures/request-run.webp)

| How the action ends | What happens to the request |
|---|---|
| It finishes | The request is resolved. The person who asked is told what was done |
| It fails, or someone says no to it | The request stays open. Its owner is told why, and can press **Start it again** |

If agents work on the request, the next one is told why instead, and looks into it.

## Requests from other apps {#from-other-apps}

Another app in your organization can send requests too, such as a **Send feedback** button in the shop's own software.

1. An admin asks their agent to add the app: "Add the shop's feedback button as an app. It may send requests to Stores." They say which kinds of item it may make, and which space gets them.
2. The app gets a key of its own. Its owner puts the key in the app's settings.

The app can say which type each request is, and fill in what that type asks. Requests from the app then arrive in **Incoming** like any other. If the app sends the same one twice, Vantage keeps one.

The app says who asked: the person signed in to it. The request is theirs, even if they have never opened Vantage. They get an email at each step, and find it here the first time they sign in with the same email.

To know where a person was, add two labels to your request list, such as **Page** and **Version**, and have your feedback type ask for them. The app fills them in, so the person never has to.

### Secrets are taken out first {#app-secrets}

People paste things they should not: a password, a key, a picture with a token in it. Vantage looks for these before anyone can read the request, a person or an agent.

- **In the words**, Vantage cuts out the secret and keeps the rest. You see `[masked secret]` in its place.
- **In a text file**, it does the same.
- **In a picture or a PDF**, it reads the words it can see. If one is a secret, Vantage deletes the whole file.

A file shows on the request a short time after the words, once it has been read. An app can send up to 5 files with a request, up to 10 MB each and 25 MB together. A text file can be up to 2 MB, and a PDF up to 20 pages.

Vantage also deletes a file it cannot read, such as a zip, a moving picture, or a PDF with a password.

The request's timeline says what was taken out: the kind of secret, never the secret, and the name of any file that is gone. When you see one, ask the person to change that secret. It has already been typed somewhere it should not be.

```quiz
- ask: 'People ask you the same thing each week. What do you do?'
  right: 'Write a help page, and name it in Settings'
  wrong:
    - 'Make a type for it'
    - 'Close the form'
  why: 'The form shows the page while people type, so many never have to send the request.'
  part: 'help-pages'
- ask: 'Your promise is four hours. Someone asks on Friday at 16:00. When is it due?'
  right: 'Monday at 12:00'
  wrong:
    - 'Friday at 20:00'
    - 'Saturday at 12:00'
  why: 'Only working hours count, and a day runs from 9:00 to 17:00.'
  part: 'promises'
- ask: 'Requests for a store key should always go to the same person. Where do you say so?'
  right: 'On the type, as its owner'
  wrong:
    - 'On the group of people who ask'
    - 'On each request, by hand'
  why: 'New requests of a type go to the person or team that owns the type.'
  part: 'types'
- ask: 'What do you need before people can write to your desk by email?'
  right: 'An address of your own that reaches the mailbox Vantage reads'
  wrong:
    - 'The email address of everyone who may write'
    - 'A help page'
  why: 'Ask your admin which addresses reach it. Each space needs its own.'
  part: 'by-email'
```
