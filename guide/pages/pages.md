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

For a longer page, tell [Sprout](view:sprout) what it is for and who will read it. It writes a first version for you to correct.

## Change the words

Select the words you want to change, and say what they should be.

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

Pages, slides, and diagrams have the same six buttons at the top right.

![The six buttons at the top right of a document, numbered](pictures/doc-tools.webp)

1. [Comments](view:comments), with the [history](view:versions) of the document
2. [Export](view:import-export): save it as a file
3. Edit the text that the document is made from
4. Present it on the whole screen
5. [Share](view:share) it by a link
6. More, such as deleting it

The third button opens the file behind the document. On a page, that file holds the title and the settings, not the words. Most people never need it.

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

Use the same name again, and the reader is asked once. Both places are filled in. You only have to say how to ask the first time.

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

Point at a link that leaves to read the site's name.

You do nothing to get the icons. Write a link the usual way, `[the words](https://the-address)`. Vantage gets the site's icon when the page is saved, so a site never learns who reads your page.

It works the same on every page, work item, and decision, and in what Sprout writes.

## Share a page but keep parts of it private

Your own space has a closed area for private things, such as notes on a contract. A page there can have blocks marked **Restricted**. To share the rest, find the page in the [Library](view:library) under **Tiles**, press its three dots, and press **Make an open copy**. The copy leaves those blocks out.

## When two people change the same page

If you changed different parts, Vantage keeps both. If you changed the same line, the second person sees both versions and picks one. Nothing is lost without someone choosing.

## Who can change a page

Everyone who can view the space can read the page and comment on it. Everyone who can edit the space can change it.

```quiz
- ask: 'You want one sentence on a page changed. What is the quick way?'
  right: 'Select it, press C, and say what it should be'
  wrong:
    - 'Copy the page and start again'
    - 'Send a mail to the author'
  why: 'Send your comments, and Sprout changes only those words.'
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
