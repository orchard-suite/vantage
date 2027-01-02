## Find your way around an item

![An item's page, with its six parts numbered](pictures/item-page.webp)

1. **What it is**: a bug, a feature, or another kind of work, then how much it matters and its size.
2. **What is happening**, in one line, and the button for the next step. Under it you see [where the work sits](#see-where-it-sits).
3. **What the work is**, and why it matters.
4. [Done when](view:proof): the list of what must be true at the end.
5. [Notes](view:comments): what people and agents said, with what is still open first. **History**, under them, is everything that happened to the item.
6. **The facts**: who answers for it, who works on it, its size, and when it will likely be done.

![From an ask to the proof that it is done](view:slides-an-item)

Every item also has a **key**, here `PAY-101`. Say the key to a teammate, or type it in search, to get to the item.

## See where it sits

The box at the top shows the work around this item. Each small square is one piece of work.

![An item that waits: what it waits on, its epic, the feature it changes, and how the work went](pictures/item-crossing.webp)

1. **Waits on** names the work that must finish first, and says if it is being built now. The next line says what waits on this item in turn.
2. **Part of the epic** names the bigger work this item belongs to. The line under the squares counts them. When that work is itself a part of something bigger, the line calls it by its own type, such as **Part of the feature**. Press the three dots beside it to see what it is part of.
3. **Changes this part** names the feature the item changes, with every other item on that feature. Press its name to go to the feature. **Read its guide** tells you how it works.
4. **How it went** shows how an agent's work went so far. Press it to see [each part with its time](view:start-work#pulse).

The bigger square is this item. It has an amber outline while it waits.

A green square shipped, a blue square is under way, and an empty square is still to do. **Private** counts the items you may not open. Hold the pointer over a square to read its title. Press it to open that item.

You see only the lines that the item has. An item with no epic, no feature, and nothing to wait for shows none of them.

## Have it summed up

You do not have to read the whole page. Sprout can tell you the story of the work in one paragraph.

1. Open the item. Press **Summarize**, at the right above the title.
2. Wait a few seconds while Sprout reads it.

   ![A summary of an item: its story, where it stands, and what you do](pictures/item-summary.webp)

3. Read the story first: where the work came from, how it fits the bigger plan, and what has changed since. If a question is open, the next lines say what the one who asked would pick, why, and what the other answer means.
4. Under the story, see **Where it stands** and what is **In the way**, if anything is. **What you do** is about you alone.

Press **Close summary** to shut it. **Copy** takes the words with you. **Ask Sprout more** opens a chat about the item.

Sprout keeps what it wrote. If nothing has changed since, the next person to open it reads the same words at once, and the last line says which day they are from. If the item changes while you read, press **Write it again**.

It works on every kind of item: a task, an epic, a request, a goal. You see the button only where your hub has Sprout.

## Make an item

Do it here first. Then do it in your own space.

![Make an item](pictures/practices/make-an-item.json)

1. Press **C** on your keyboard, or **New** at the top right.
2. Check the space at the top left. The item will be kept there.
3. Write the title. Say what will be true when the work is done.
4. Under it, say why the work matters.

   ![A new item, with its title and the reason for it](pictures/item-new.webp)

5. Leave **I do it** on, and press **Create**.

| A title that works | One that does not |
|---|---|
| The queue shows every order | Fix the queue |
| Stores get the new prices by 6 AM | Price sync improvements |

The left ones tell you when to stop. The right ones never end.

## Which work needs an item {#which-work-needs-an-item}

You do not have to make items for the work you ask an agent to do. When you tell an agent to build something new, it writes the item first, with your reasons in it. Then it builds.

Each space has one of two rules:

| The rule | A new feature | A quick fix |
|---|---|---|
| Every new feature | Gets an item | Gets none. It names the feature it fixed |
| Every change | Gets an item | Gets an item |

The first one is on unless somebody changed it. An admin picks the other for one space, or for everything below one level, on [the page that says who approves](view:ruling#who-may-rule). Pick **Every change** for a space that must show why each change was made.

![The setting, with its box drawn round it](pictures/rule-work.webp)

## Press the next step

The blue button in the box is the next thing to do. It changes as the work goes on. It may say **Start**, or **Open the conversation**, or ask you a question.

While an agent is on the item, no button is blue. Nothing waits for you, so you can move on. Press **Watch it work** if you want to look.

![The box at the top of an item, with its main button marked](pictures/item-act.webp)

Other steps are behind the three dots at the right of the box.

### When other work is in its way {#start-in-order}

The box names what the item waits on. Press the name to open it. If it says **and 2 more**, press that to list every one.

| The button | What it does |
|---|---|
| **Start both, in order** | Starts the work in its way, then this item. Each begins when the one before it is done. With more in the way it says how many, such as **Start all 4, in order** |
| **Start after it** | An agent is on the other work already. This item begins when that is done |
| **Start this one anyway** | Begins this item now, and leaves the other work alone |

To start only the first thing in its way, press the three dots.

### When someone else changed it first {#changed-first}

You can press a button on a page you opened a while ago. Vantage first checks that nothing it depends on has changed since you opened it.

- **Nothing that matters changed.** Your press goes through. A new note from someone does not get in the way.
- **Something that matters changed.** Say the plan was written again, or someone finished the item. Nothing is sent, and one line at the foot of the box says why. Where the line has a **Reload** button, press it to see the item as it is now. Then choose again.

The same goes for a change you make to the title, the owner, a tag, or a date. If someone changed that same thing after you opened the page, yours is not saved, and the line tells you. What you typed stays in the box, so you can look at theirs and decide.

A note you were writing is safe. It is still there after you press **Reload**.

## See who has it and when it will be done

![The facts at the side of an item](pictures/item-facts.webp)

Press the name beside **Owner** to give the item to someone else. The owner is the person who answers for it. The one under **Working on it** may be another person, or an agent. An agent that stopped says whom it waits for and since when.

The same small picture shows who did something everywhere in Vantage:

| You see | It means |
|---|---|
| A face alone | That person did it by hand |
| A face with a small logo on its corner | An agent works for that person. The logo says which AI it is, such as Claude. |
| A face with a small bee on its corner | An agent works for that person, and Vantage does not know which AI it is |
| A bee | A job that runs by itself. Nobody started it by hand. |
| A green dot | It is at work now |

Under an agent's name you see where it runs: a computer, or a server.

**Done by** is worked out for you. You cannot type a date there. [Forecasts](view:forecasts) explains where it comes from.

---

## The other steps

Press the three dots in the box. At the top you see the stages, from the first to the last. The bold one is where the item is now.

![The menu of an item that has not started](pictures/item-more.webp)

You see only the ones that make sense now.

| Step | What it does |
|---|---|
| Start | Tells you what to know first, then starts the work |
| Start by hand | You do the work yourself. No agent starts. |
| I'm working on it | Puts your name under **Working on it** |
| Reshape | Sends it back to be thought through again |
| Set aside | Puts it on a shelf. It keeps everything. |
| Drop | Ends it without doing it. The reason is kept. |
| Watch | Tells you when it moves |
| Snooze | Hides it from your Inbox until a day you pick |
| Pin to a dashboard | Shows it on a [dashboard](view:dashboards) |
| Shape this | Has an agent plan the work: where it ends, what is not known yet, and what must come first |
| Find proof in mail and Teams | Looks for the message that shows it is done |

Some steps ask why. A few words are enough. They are kept with the item.

![Setting an item aside, with a box for the reason](pictures/item-aside.webp)

## Drop a task you no longer need

A [task](view:the-pieces) that stopped mattering is not done. Drop it instead.

1. Open the task, press the three dots in the box, then press **Drop**.
2. Write why, in a few words.

The task leaves your list, your late work, and your Inbox. It does not count as done. To bring it back, open it, press **Bring it back**, and say why.

An agent job that works only for you may drop your own tasks too. It never drops a goals check-in, because only you can answer that. You find each task it dropped, and why, [in your Inbox](view:inbox#check-what-an-agent-made-and-undo-it).

## What the box says

| It says | Meaning |
|---|---|
| Ready to start | Nothing is in its way. It waits until someone presses **Start** |
| Starting | You pressed **Start**, and a builder is on its way. It can take a minute or two. You can move on |
| Could not start | No builder could open, and the box says why. Press **Start again** |
| Waits on | Other work, a decision, or a day is in its way. [Start it all in order](view:items#start-in-order) |
| Starts by itself | It is started, and begins when its turn comes. You have nothing to do. **Start ahead of its turn**, behind the three dots, begins it now |
| Its plan has not started | Open the [plan](view:plans) and start it, and this gets in line. **Start only this one** begins it alone |
| Building | Someone, or an agent, is on it |
| Waiting on other work | It was begun, and other work must finish first. It starts again by itself, and the box says when that is likely. You have nothing to do. **Start it anyway**, behind the three dots, does not wait |
| Stuck behind other work | The work it waits on stopped, or needs you. The button opens that work. This item starts again by itself once that is done |
| Paused | Nobody is on it, and nothing will start it again by itself. Press **Resume** |
| Needs your answer | It stopped on [a question for you](view:questions) |
| Needs you | Its agent stopped and waits for you. Press **Open the conversation** and answer it there. |
| Needs your step | You have to do something with your own hands |
| Stopped | Nothing can work on it, and the box says why. When something changed after it was approved, [say if the work is still right](view:items#something-changed) |
| Done | It is finished |

## When something changed after you approved it {#something-changed}

You approve work for what is true that day. Later a rule may be added, or a decision may change. The work then stops. The box shows what changed, and you answer there.

![A stopped item, with a decision as it was and as it is now, and three more changes under it](pictures/item-changed.webp)

1. Read the first change. **Before** is what it said when you approved the work, with the words that went crossed out. **Now** is what it says today, with the new words in bold. A new rule has only **Now**.
2. Press any other line to open that change.
3. To see the whole decision, press **Read** under the change. It opens beside the item, so you keep your place.
4. Press **It still holds** if none of it touches this work. Agents can pick it up again.
5. Press **Send it back to be shaped** if the plan has to change.

Your answer covers only what the box showed you. If something else changes while you read, the box says so, shows the new change, and waits for you to answer again.

## When the work is there before the yes

Sometimes an agent builds a thing before anyone approves its design. The box then says how much has landed, and asks if the design is right now that it is built.

While an agent still works on it, the box shows no **Approve**. It says you can approve the design when the agent stops, and **Approve** comes back by itself then. To approve it sooner, press **Stop the agent** first.

Approve it if it is. The box then offers two buttons:

- **Check it for me** sends an agent to test each line under **Done when**. It ticks each line that is true and shows its proof. It builds only what is missing. When every line is met, the item closes by itself.
- **Build more** does the same, and tells the agent there is more to build. Write what is missing under **Done when** first, so the agent knows what it is.

You do not have to test the lines yourself. In a space that runs the **close-shipped** job, this check starts by itself when the work is released.

## The sizes {#sizes}

The size says how much work an agent needs for it. Vantage uses it to work out dates.

| Size | Work |
|---|---|
| XS | Under 5 minutes |
| S | 5 to 15 minutes |
| M | 15 to 45 minutes |
| L | 45 minutes to 2 hours |
| XL | 2 to 6 hours |

Leave it empty if you do not know. If it is more than six hours, [split it](view:epics).

## More details

Press **More details** under the facts to see the rest, such as who filed it and when.

![The lesser facts of an item](pictures/item-details.webp)

- **Feature** joins it to a part of your product. See [Epics, domains, and features](view:epics).
- **Type** says if it is a new feature, a bug, or a task.
- **Priority** puts it higher in lists. Leave it empty for most items. If everything is high, nothing is.
- **Dates** are for a day that is set from outside, such as a contract.

## Link it to other things

1. Press **+ Add a link** under the facts.
2. Pick what the link means, and type the other key.

   ![The box to link an item to another](pictures/item-link.webp)

3. Press **Link**.

| Link | Use it when |
|---|---|
| Blocked by | The other one has to be finished first. Vantage then holds this one back, and tells you when it is free. The item shows only what it still waits for, as **Waits on you** or **Waits on others**, and counts the ones already finished. It can be a job in Orrery too: the list names the job and says where it stands. |
| Follows the decision | A [decision](view:decisions) says how this must be done |
| Duplicates | Someone already asked for the same thing |
| Relates to | It helps to know about, and nothing more |
| Is about | The work is about one thing your organization keeps track of, such as a customer or a laptop. See [below](#one-thing) |

## See everything about one customer, laptop, or service {#one-thing}

Your organization keeps a list of the things it looks after, in Orrery. Each one has a page in Vantage. The page shows every request and every piece of work about that thing, with the open ones first. Beside them are its facts, and under them its history.

![The page of one service, with the work about it, its facts, and its history](pictures/thing-page.webp)

To say what an item is about:

1. Press **+ Add a link** under the facts of the item.
2. Pick **Is about**, and type the name of the thing.
3. Press it in the list.

The item now shows it under **About**. Press the name to open its page.

To ask for something, start on the page of the thing. Press **New request** to ask a team, or **New task** to do it yourself. What you make is about that thing from the start.

You can also open [Sprout](view:sprout) on the page and ask, such as "What is still open here?" It reads the same page as you.

You see the facts that Orrery lets you see, as they are right now. Vantage keeps no copy of them. If Orrery does not show you a thing, it has no page for you. The list holds only items you can open, so someone else may see more, or fewer.

**Is about** is not in the list? Then your Vantage is not connected to Orrery. [Ask who runs it](view:connectors).

## See which pages name it {#named-in}

Vantage finds the pages for you. When a page, a decision, or a day of your journal writes this item's key, it shows under **Named in** on the item. A goal has the same list.

![The pages that name an item](pictures/item-named-in.webp)

## See the pictures on an item

1. Under the item, find **Files**. Each picture and page shows small, with what it shows. The plan and the finished screen stand side by side.

   ![The Files line of an item, with its pictures under it](pictures/item-pictures.webp)

2. Press a picture. It opens at full size over the page.
3. Press **Files** to see every file, with the day it came.

A picture can stand in the words too. In the item or in a note, type `![The board we agreed on](price-board.html)`, with your file's name between the round brackets.

## Read a file on an item

1. Under the item, press **Files**, then the file's name. It opens over the page.

   ![A file opened from an item, with its Copy button marked](pictures/item-file.webp)

2. If the item has more than one file, press the arrows at the sides to see the others.
3. Press **Download** to keep the file.

A text file, such as Markdown or a script, also has **Copy**. It copies the whole file as it was written, ready to paste.

## Say something is wrong with finished work

1. Open the finished item. Press the three dots, then **Something is wrong**.

   ![The form for a problem with finished work](pictures/item-wrong.webp)

2. Pick what kind of problem it is, and say what you expected.
3. Add a picture if you have one.
4. If there is more than one problem, press **Add another problem**.
5. Press **Send**.

One problem opens the item again. With more than one, each becomes a new item.

## Who can change an item

Anyone who can edit the space. Someone who can only view can read it, write notes on it, and watch it.

```quiz
- ask: 'Which title tells you when to stop?'
  right: 'The queue shows every order'
  wrong:
    - 'Fix the queue'
    - 'Queue improvements'
  why: 'Say what will be true when the work is done.'
  part: 'Make an item'
- ask: 'What does the blue button on an item do?'
  right: 'The next step, whatever it is now'
  wrong:
    - 'It always ends the item'
    - 'It saves the page'
  why: 'It changes as the work goes on.'
  part: 'Press the next step'
- ask: 'Two items are in the wrong order: one must be finished first. How do you say so?'
  right: 'Link the other one to it with Blocked by'
  wrong:
    - 'Give it a high priority'
    - 'Write it in the title'
  why: 'Vantage then holds that one back, and tells you when it is free.'
  part: 'Link it to other things'
- ask: 'You will not do an item, and want it off the list but not lost. What do you press?'
  right: 'Set aside'
  wrong:
    - 'Drop'
    - 'Snooze'
  why: 'Drop ends it. Set aside puts it on a shelf, and it keeps everything.'
  part: 'The other steps'
```
