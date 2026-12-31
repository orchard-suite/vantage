## Read a page

![A page, with its headings listed on the right](pictures/page-read.webp)

The list on the right is the page's headings. Press one to jump to it. On a narrow screen, press **On this page** under the title.

## Make a page

1. Press **C** on your keyboard, or **New** at the top right.
2. Press **Page**.
3. At the top left, pick the space to keep it in. Everyone in that space can then read it.
4. Type a title and the first words.

   ![A new page, with a title and its first words](pictures/page-new.webp)

5. Press **Create**.

You do not have to start from nothing. Next to **Start from**, pick a template, such as **Runbook** or **Meeting notes**. The page then starts with its sections, and each one says what to write there.

![The list of templates a new page can start from](pictures/page-start-from.webp)

For a longer page, tell [Sprout](view:sprout) what it is for and who will read it. It writes a first version for you to correct.

## Change the words

You can write in the page yourself, or say what should change and let Sprout write it.

To write in it yourself:

1. Open the page, and press the pencil at the top right.
2. Type, as in any other editor. The line above the text makes words bold, and makes headings, lists, and links.

   ![A page being edited, with the line of tools above the text](pictures/page-edit.webp)

3. If you like, say what you changed next to **Save**. It shows in the history.
4. Press **Save**.

To have Sprout do it, select the words you want to change, and say what they should be.

![Have a sentence changed](pictures/practices/comment-on-a-page.json)

1. Select a few words, or a whole paragraph.
2. Press the **C** key. A small box opens.

   ![Two sentences of a page, with a box that asks what they should say](pictures/page-comment.webp)

3. Type what is wrong or what it should say, and press **Comment**.
4. Do the same in other places if you need to.
5. Press **Comments** at the top of the page, then **Send**.

Sprout makes the changes and answers each of your comments. Only those words change. The rest of the page stays as it was.

---

## The buttons on every document

Pages, slides, and diagrams have the same six buttons at the top right. A page you can change has one more, the pencil, after the third.

![The six buttons at the top right of a document, numbered](pictures/doc-tools.webp)

1. [Notes](view:comments), with the [history](view:versions) of the document
2. [Export](view:import-export): save it as a file
3. Edit the text that the document is made from
4. Present it on the whole screen
5. [Share](view:share) it by a link
6. More, such as deleting it

The third button opens the file behind the document. On a page, that file holds the title and the settings, not the words. Most people never need it. To change the words, use the pencil.

## Write in a page like a pro {#writing-in-a-page}

A few keys save you a trip to the tools. Type them at the start of a line, then a space:

| Type | You get |
|---|---|
| `##` | A heading |
| `-` | A list |
| `1.` | A list with numbers |
| `>` | A quote |

- Press **Command** and **S** to save. On Windows, press **Ctrl** and **S**.
- To name a box of the document's diagram, type its short name in two pairs of brackets, such as `[[orders-api]]`.
- A table, a diagram, a chart, or a prompt shows as readers see it. Point at it and press **Edit** to change the text it is made from.
- Text you paste keeps its headings, lists, and tables.

What you leave alone stays exactly as it was, down to the last letter. Your agent and you change the same text, so neither gets in the other's way.

Some pages hold a part that is closed to you. You can read the rest and comment on it, but only someone who can read all of it can edit it.

## Make a template for your team {#make-a-template}

A template is a page with the sections every page of its kind should have. Vantage comes with eight: meeting notes, a how-to, a runbook, a postmortem, a system overview, an onboarding guide, a dashboard, and a page about a person. Your team can add its own.

1. Make a page with the headings you want. Under each one, write what belongs there.
2. Tell [Sprout](view:sprout): "Make this page a template for release notes. Known faults may be left out."
3. Open the page, and press **Publish it** under the title.

   ![A template, with the button that publishes it](pictures/page-template.webp)

The line under the title says who can use it. A template kept in the space of a whole department is there for every space in that department.

If you change the template later, press **Publish** again. Until then, everyone keeps using the last version you published.

A page remembers its template. When a section is missing, Vantage says which one each time the page is saved. The save still goes through.

Sprout can fill one in for you: "Write a runbook for the orders service, from its box on the map and from these notes."

## Put more than words in a page

Ask Sprout for any of these, or have your own agent write them.

| You want | Ask for it like this |
|---|---|
| A list of work that is always current | "Under Open problems, show every open bug in Beacon." |
| A chart | "Draw the returns by week as a bar chart." |
| A diagram | "Show the picture of how an order is paid under the first heading." |
| A picture | Put it in the chat and say where it goes |
| A table | "Make this a table with one row for each store." |

A list of work, a chart from live numbers, and a diagram draw again each time someone opens the page.

### Show a live piece of something else {#live-pieces}

A page can show a piece of anything in Vantage: a work item, a decision, a diagram, one slide, a list of work, or a part of another page. Ask Sprout: "Under Prices, show SW-12." It draws the item with its state as it is right now, not as it was when you wrote the page.

![A page that shows a work item, a decision, and a list of open work](pictures/page-live.webp)

- You never update it. Open the page again, and it shows the newest state.
- Someone who may not open the item sees that it is closed to them, and not its name.
- You can rename or move the item. The page still finds it.
- If the item is deleted, the page says so, and it counts as out of date.

## Know if a page is still right {#keep-a-page}

The words beside a page's title say if it is up to date: **Confirmed** and the day, **Not confirmed**, or **Out of date**. Press them to see why, and who keeps the page.

![The mark beside a page's title, open, with the reasons it is out of date](pictures/page-keeping.webp)

A page is out of date when something it talks about changed after it was written:

- a decision it names was replaced by a newer one
- a work item it names was finished or dropped
- the code it describes changed
- a piece it shows is gone
- nobody has said that it is right for 180 days

### Say that a page is right

1. Read the page, all of it.
2. Press the words beside the title.
3. Press **I read it, and it is right**.

The page keeps your name and the day. Anyone who may change the page can do this.

### When your page goes out of date

You keep every page you made. When one goes out of date, you get one item in your [Inbox](view:inbox) that says what changed. You can do one of three things:

- Change the words, then say that the page is right.
- Say that it is right as it is.
- Let your agent do it. Press the words beside the title and turn on **My agents may propose its fixes**. Next time, your agent writes the new words and shows them to you. You press **Accept** once, and the page is changed and marked as right.

### Give a page to someone else

Press the words beside the title, type the person's email address, and press **Hand over**. They keep it from then on. They must be able to change pages in that space.

[Search](view:find-your-way) also marks a page that is out of date, and says why.

## Show a date, a status, or people under the title {#page-fields}

Every page says when it was last updated, and by whom, beside its title. On a phone, press the three dots beside the title to see it. A page can say more under its title, such as the date of a meeting and who was there.

![A page of meeting notes, with its date, its attendees, and its series under the title](pictures/page-fields.webp)

These facts are called fields. A page gets them from its template, or from the template of its folder. [Give a folder a template](view:library#folder-template) once, and every page in it has the same fields.

To fill them in:

1. Press **Details**, under the title or beside it.
2. Fill in what you know. You can leave any of them empty.

   ![The fields of a page, open to be filled in](pictures/page-details.webp)

3. Press **Save**.

| Template | Its fields |
|---|---|
| Meeting notes | Date, attendees, series |
| Dashboard | Status, owner, goals |
| Person page | The person |

- **People.** Type an email address. The page shows the person's name, their role, and their manager, and links to their page. When their role changes, the page shows the new one.
- **Goals and other links.** Type a key such as `BCN-10`, or a page as its space and name, such as `beacon/prices-in-stores`. The page shows its title.
- **Owner.** This is who keeps the page. [Change it](#keep-a-page) from the words beside the title.
- **Updated.** You never type this. It comes from the page's [history](view:versions).

For a template of your own, tell Sprout which fields you want: "Give our release note template a date and a state, Draft or Sent."

## Take a page out of the list {#archive-a-page}

An old page gets in the way. You do not have to delete it. Press **Details**, then pick one:

| You want | Do this |
|---|---|
| To put it away | Press **Archive** |
| To send readers to a newer page | Type the newer page's space and name, or paste its link, and press **Replace** |
| To keep it for agents | Turn on **For agents only** |

The page leaves the list of its space. Its address still works, and so does every link to it. A line under the title says what happened to it.

![A page that was replaced, with a link to the newer one](pictures/page-archived.webp)

Press **Put it back** to have it in the list again. The [Library](view:library#not-listed) can show you what is out of the list.

A page for agents is good for rules that only an agent follows. People do not see it as they browse. It is not a secret: anyone who can open the space can open the page.

## Put a prompt in a page {#put-a-prompt-in-a-page}

A prompt is words for Sprout. Put one in a page, and everyone who reads the page can run it with one button. It is good for a question that people ask again and again, such as why a machine is slow.

![A prompt in a page, with its button](pictures/prompt-block.webp)

The easy way is to use one that worked:

1. Ask Sprout your question, until you like the answer.
2. Point at your message and press the green leaf. It copies your words as a prompt.

   ![The green leaf under a message](pictures/prompt-copy.webp)

3. Paste it where you write: a page, an item, a comment, a record, or your journal.

You can also tell Sprout: "Put this in the runbook as a prompt, and call it Find what fills the disk."

Or type it yourself. A prompt starts with three backticks and the word `prompt`, and ends with three backticks. The words after `prompt` are its name. You can leave the name out.

````
```prompt Find what fills the disk
Look at the disk of the Comet store for the last 7 days.
Tell me what grew the most and when it started.
Do not delete anything.
```
````

### Ask the reader for a name or a date {#blanks-in-a-prompt}

One prompt can work for many people or projects. Leave a blank where the words change, and each reader fills it in before the prompt goes. A blank is a name between two pairs of braces:

````
```prompt Find why someone cannot sign in
Look at the times {{Person: person}} tried to sign in to Comet {{When: today | this week}}.
Tell me why each one failed, in plain words.
Do not change what {{Person}} can open.
```
````

![The form a reader fills in](pictures/prompt-fill.webp)

What you write after the name says how the reader is asked:

| Write this | The reader gets |
|---|---|
| `{{Project}}` | A field to type in |
| `{{Project: its name or number}}` | The same field, with your hint in it |
| `{{When: today \| this week}}` | A button for each choice |
| `{{Person: person}}` | A field that shows people as they type |
| `{{Project: orrery:project}}` | A list of real things from Orrery to pick from |

Use the same name again, and the reader is asked once. Both places are filled in. You only have to say how to ask the first time.

### Let the reader pick a real thing {#blanks-from-orrery}

Few people know the exact name of a project or a service. So let them pick it. After the name, write `orrery:` and the kind of thing, such as `{{Project: orrery:project}}`. Orrery is the list of your company's systems. Each kind has a short name there, and you see it in the address when you open that kind's list in Orrery.

![A list of projects under the field](pictures/prompt-thing.webp)

The reader picks one, and its exact name and link go into the prompt. They only see what Orrery lets them see. They can also type their own words.

You can make one list follow another. `{{Pipeline: orrery:pipeline in Project}}` shows only the pipelines of the project the reader just picked. Put the **Project** blank first.

If Orrery is not there, the blank is a plain field, and the prompt still works.

### Keep blanks few {#few-blanks}

A reader has to fill in every blank. So make a blank only for what the prompt cannot work without.

To show two braces as they are, put a backslash before them: `\{{Person}}`.

### What makes a prompt good {#a-good-prompt}

Three things make a prompt good:

- It says what to look at by name. The reader's Sprout does not know what you were thinking of.
- It says what to answer with.
- It says what Sprout must not do.

Each reader runs it with their own Sprout. It reaches what they can open, not what you can open.

To send one prompt to someone, press the link button on it. The link opens the page and lights up the prompt. It does not run it.

On slides, in a file you save, and for a person you gave a [guest link](view:share), a prompt shows its words without the buttons. [Run a prompt from a page](view:sprout#run-a-prompt) says what a reader sees.

## Link to work and to decisions

Write a key, such as `BCN-10`, anywhere in a page. It becomes a link when the page is saved. Point at it to see the title and how far the work is.

A word from your organization's glossary becomes a link by itself, the first time a page uses it. You mark nothing. Point at it to read what it means, or press it to open its definition.

![A page whose glossary words are links](pictures/page-words.webp)

It links only when you write it the way the glossary does, capitals too. A word in a heading, in code, or in a link stays as you wrote it. To link a word written another way, write `[our price](term:cost-plus)`.

## See what links to a page {#linked-from}

Go to the end of any page. **Linked from** lists each page, work item, decision, and day of your journal that links to it. Press one to open it.

![The list at the end of a page of what links to it](pictures/page-linked-from.webp)

The list is always up to date. When someone links to your page, it is there the next time you open it. You see only what you can open.

A glossary page does this for each of its words. Press **Named in** under a word to see every page and every day of your journal that uses it.

![A glossary page with the places that name one word open](pictures/page-term-named.webp)

Look here before you change or delete a page, so you know who counts on it.

## See where a link goes {#where-a-link-goes}

Every link shows where it goes before you press it.

![A page with links to Teams, SharePoint, GitHub, another site, and a page in Vantage](pictures/page-links.webp)

| What you see | What it means |
|---|---|
| A small book, a ring, or a diamond before the words | It opens a page, a work item, or a decision here in Vantage. It opens in the same tab. |
| A site's own icon before the words, and a small arrow after them | You leave Vantage. It opens in a new tab. |
| A globe before the words | The site has no icon Vantage could get. You still leave. |
| A line through the words | It leads to a page that is not here. It opens once someone writes that page. |

Point at a link that leaves to read the site's name.

You do nothing to get the icons. Write a link the usual way, `[the words](https://the-address)`. Vantage gets the site's icon when the page is saved, so a site never learns who reads your page.

It works the same on every page, work item, and decision, and in what Sprout writes.

## Look at a file before you open it {#file-links}

A page can link to a Word, Excel, or PowerPoint file in OneDrive or SharePoint. You can see the file without leaving the page. Your organization must have connected Microsoft 365.

1. Rest the pointer on the link. On a phone, tap it.
2. A card opens. It shows the file's name, its type, where it lives, and a preview.
3. Press **Open in Word**, or the app the card names, to work in the file.

To add such a link, copy it from the file's **Share** button in Microsoft 365 and paste it into your page.

You see the file as yourself. If you cannot open it in Microsoft 365, the card says so and shows no preview. Ask whoever wrote the link to share the file with you.

## Share a page but keep parts of it private

Your own space has a closed area for private things, such as notes on a contract. A page there can have blocks marked **Restricted**. To share the rest, find the page in the [Library](view:library) under **Tiles**, press its three dots, and press **Make an open copy**. The copy leaves those blocks out.

## When two people change the same page

If you changed different parts, Vantage keeps both. If you changed the same line, the second person to save sees both versions side by side. They press **Yours** or **Theirs**, or keep both. Nothing is lost without someone choosing.

## Who can change a page

Everyone who can view the space can read the page and comment on it. Everyone who can edit the space can change it.

```quiz
- ask: 'You want to write in a page yourself. What do you press?'
  right: 'The pencil at the top right'
  wrong:
    - 'New'
    - 'The third button'
  why: 'The pencil opens the page to write in. The third button opens the file behind it.'
  part: 'Change the words'
- ask: 'You write BCN-10 in the middle of a page. What does it become?'
  right: 'A link that shows the item when you point at it'
  wrong:
    - 'Plain text, like any other word'
    - 'A copy of the item'
  why: 'Any key becomes a link when the page is saved.'
  part: 'Link to work and to decisions'
- ask: 'Two people change the same line at the same time. What happens?'
  right: 'The second one sees both and picks one'
  wrong:
    - 'The last save wins'
    - 'Both changes are thrown away'
  why: 'Nothing is lost without someone choosing.'
  part: 'When two people change the same page'
- ask: 'Someone else runs a prompt you put on a page. What can it reach?'
  right: 'What they can open'
  wrong:
    - 'What you can open'
    - 'Everything in the space'
  why: 'Each reader runs it with their own Sprout.'
  part: 'put a prompt in a page'
```
