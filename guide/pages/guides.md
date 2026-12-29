## See how good a guide is

A program that people use can have a guide in Vantage, like the one you are reading. Its space then has a tab called **Guide**.

![The Guide tab of a program: four numbers, and the pages that need a look](pictures/guide-tab.webp)

The four numbers at the top say how many features the program has, and how many of them have a page that is right. Under them are the pages to look at first, each with the reason.

## Fix a page that may be out of date

Do it here first. Then do it in your own space.

![Say that a page is still right](pictures/practices/say-a-page-is-right.json)

1. Read the reason. It says what changed, such as "Its code changed on Dec 23."
2. Press **See the draft**. An agent wrote new words for the page. Read them, change what you want, and save.
3. If nothing in the page is wrong, press **Still right**.

## Get a missing page written

Beside a feature with no page, press **Have it written**. An agent reads the feature and writes a first page. You read it before anyone else does.

When a feature was removed, its row says so. Press **Put it away** to take the page out of the guide.

---

## Start a guide

Ask an agent that can read your program's code:

```prompt
Write a guide for this program in its space. List the features people use, put them in the order someone should learn them, and give each feature a page.
```

The guide is one document in the program's space. It has parts, and each part has pages in an order. A new person can read them from the first to the last.

## Let readers do a task on the page {#practices}

People remember what they did. A page can open with a copy of the screen that the reader presses for themselves, as the pages of this guide do. Nothing they press changes real work.

The writer lists the task: the page to open, each thing to press, and what to say to the reader. Vantage makes the copy from the running app. The home of the guide can open with up to three of them.

## How to build a good page

This guide follows these rules, and yours can too.

- One feature has one page. The basics come first. Every detail comes further down the same page.
- A purple line marks where the basics end, so a new person knows when to go on to the next page.
- A heading names a task or a part of the screen. "Send the week" says more than "Easy to use".
- Each step is one thing the reader does. The picture sits right under the step it shows.
- A picture shows only the part the words are about. A box or a number marks what to press.
- A word that belongs to a later page is not used before that page, unless it is a link.

Vantage checks the last rule, and it checks that every link and picture works. It tells the writer when one does not.

## How Vantage knows a page is out of date

Each page names the features it covers. A page is marked when one of these happens after someone last said the page was right:

- the code of the feature changed
- work on the feature was finished
- the screen in its picture looks different
- the feature was removed

A page says **Up to date** or **May be out of date** at the top, for every reader.

## Pictures that take themselves

The writer lists each picture: the page to open, what to press, and which part to keep. Vantage then takes them from the running app, with made-up people and work. When the app changes, they are taken again. No one has to crop anything.

Short films and the copies a reader presses work the same way, from a list of steps.

## Check your diagrams every night

Vantage also looks at every diagram once a night. It checks if the picture is still clear, and if each box still matches the real system behind it. When it finds something, one line comes to your [Inbox](view:inbox), under **Updates**, with a link to each problem. It never changes a diagram by itself. An admin sets the time in [Hub settings](view:hub-settings).

```quiz
- ask: 'You read a page marked out of date, and nothing in it is wrong. What do you press?'
  right: 'Still right'
  wrong:
    - 'Put it away'
    - 'See the draft'
  why: 'Put it away is for a page whose feature was removed.'
  part: 'Fix a page that may be out of date'
- ask: 'What marks a page as maybe out of date?'
  right: 'The code or the screen of its feature changed'
  wrong:
    - 'It is a year old'
    - 'Too few people read it'
  why: 'Each page names the features it covers, and Vantage watches those.'
  part: 'How Vantage knows a page is out of date'
- ask: 'How many pages should one feature have?'
  right: 'One, with the basics first'
  wrong:
    - 'One for each kind of reader'
    - 'As many as it needs'
  why: 'Every detail comes further down the same page.'
  part: 'How to build a good page'
- ask: 'The app changed, and a picture in the guide shows the old screen. Who takes a new one?'
  right: 'Vantage does'
  wrong:
    - 'The person who wrote the page'
    - 'The next reader'
  why: 'The writer lists what to open and what to press. Vantage takes the picture from the running app.'
  part: 'Pictures that take themselves'
```
