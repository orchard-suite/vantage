## Open a dashboard

A dashboard is a page of small panels. Each panel answers one question, such as how many errors a service had.

![A dashboard about how a team's services are doing](pictures/dash-board.webp)

- Your own dashboards are in the menu under the word **Today**, on your start page.
- A program's dashboards are along the top of its space, beside **Overview**.

Point at a chart to read one number. Press the link at the top of a panel, such as **Open**, to see everything behind it.

## Make one

Do it here first. Then do it for real.

![Make a dashboard](pictures/practices/make-a-dashboard.json)

1. Go to **Today** and press the word **Today** at the top left.
2. Press **New dashboard**, and give it a name.

   ![The menu under Today, with New dashboard marked](pictures/dash-new.webp)

3. Press **Customize**, then **Add a widget**.
4. Press what you want to add.

   ![The list of panels you can add](pictures/dash-gallery.webp)

5. Go on until it has what you need, then press **Done**.

This one is in your own space. To make one for a team, see [Make one for a whole team](#make-one-for-a-whole-team).

## Move, resize, and remove a panel

Press **Customize**. Each panel then has small buttons.

![A dashboard while you customize it](pictures/dash-customize.webp)

- Drag a panel to move it, or press its arrows.
- Drag its lower right corner to change its size.
- Press the bin to remove it. The numbers behind it are not touched.

Each change is saved when you make it.

---

## What you can add

| Part of the list | What is in it |
|---|---|
| Build your own | A **Panel** from any source, and a **Section**: a heading that folds the panels under it |
| A space | How a program is going, its next moves, its work, its goals, what was decided, and more |
| One thing | One item, one program, or one number from [Analytics](view:analytics) |
| From Orrery | A saved question, a report, or a button that runs an action, when your organization uses Orrery |
| Yours, as Today shows them | Each panel of your Today page |

## Build your own panel

1. Press **Customize**, **Add a widget**, then **Panel**.
2. **Source**: pick where the rows come from. **Items here** takes a [query](view:lists), such as `owner: @me state: open`.

   ![The first step of a new panel: where its rows come from](pictures/dash-source.webp)

3. **View**: pick how it is drawn, such as a number, a chart, a grid, or a table.
   **What each value means** sets its color: **Good** is green, **Warning** is amber, and **Bad** is red. Leave it on **Automatic** and Vantage works it out.

   ![Saying what Yes and No mean on a chart](pictures/dash-meaning.webp)

4. **Words**: give it a title and a width.
5. Press **Add**.

**Text** shows the same panel written out as text, for copying it to another dashboard.

## What the colors on a chart mean

| Color | It means | Its sign |
|---|---|---|
| Green | Good | ✓ |
| Amber | Warning | ! |
| Red | Bad | ✕ |
| Any other color | Nothing. It only tells one thing from another | None |

Words such as **Success**, **Failed**, and **At risk** get their color on their own.

**Yes** and **No** do not. Yes is good for "Has an owner?" and bad for "Did it fail?", so you say which, as in step 3 above. If your organization uses Orrery, set the colors on the field there, and every chart of it follows.

## Show what AI costs a department

A dashboard can show what AI cost a department this month. It adds up every program under it.

1. Start a **Panel**, as above, and pick **AI spend** as its source.
2. Under **Whose spend, with all under it**, pick the department.
3. Under **What it shows**, pick one:

| Pick | You see |
|---|---|
| This month so far | One number, and where the month will end at this rate |
| Each part of it this month, beside its limit | One line for each program, with how much of its limit is used. For a department that holds others, one line for each, and one for the department itself: press one to open what it holds |
| Each week, by part | One column a week |
| Building or talking, this month | What agents spent building, beside what people spent in chats |

Where your organization sends its AI through a gateway, the total is what the gateway counted. A striped **Not reported** part is money the gateway saw and no agent explained. Someone who uses AI outside Vantage shows up there. Work on a subscription costs nothing more, so it is left out.

![A team's dashboard, with what each program spent beside its limit](pictures/dash-spend.webp)

Building counts for the department whose space pays for it. Chats count for the department of the person who had them. A person's department is the one your organization's catalog gives them. Where it gives none, someone who leads a department counts for the one they lead. The panels show totals. An admin sets [each limit](view:spaces#builder-limits).

The numbers follow the gateway by about an hour. If it cannot be read, the panel keeps the last good number and says how old it is.

## Look at another span of time

Some dashboards have menus at the top right, such as **Last 30 days**. Pick another, and every panel that has a date follows. A panel marked **Now** does not change, since it always shows this moment.

The owner adds more menus while customizing, such as one that picks which services every panel counts.

## Pin something to a dashboard

An item, a goal, or a chart in Vantage has **Pin to a dashboard** in its menu. Pick the dashboard, and it is added at the end.

## Make one for a whole team

1. Open the space and press **Dashboard** at the top, with the plus sign.
2. Name it and press **Make it**.

Every member of the space sees it at the top of the space, and in their own menu under **From my programs**. Only the space's owners can change it.

## Show one to people outside the space

1. Open the dashboard and press **Share**.
2. Type a person's email address, `team:` and a team's name, or `org` for everyone.

   ![The Share box on a dashboard](pictures/dash-share.webp)

3. Press **Share**.

They can open this one dashboard and nothing else in the space.

## Why two people see different numbers

A panel counts only what its reader can open. If a teammate cannot open one of the spaces, their number is smaller than yours.

```quiz
- ask: 'You make a dashboard from Today. Where does it go?'
  right: 'In your own space'
  wrong:
    - 'In the space of your team'
    - 'On the Today page of everyone'
  why: 'To make one for a team, open its space and press Dashboard at the top.'
  part: 'Make one'
- ask: 'Two people open the same panel and see different numbers. Why?'
  right: 'Each sees only what they can open'
  wrong:
    - 'One of the numbers is a day old'
    - 'The panel is broken'
  why: 'If a teammate cannot open one of the spaces, their number is smaller.'
  part: 'Why two people see different numbers'
- ask: 'You remove a panel from a dashboard. What happens to the numbers behind it?'
  right: 'Nothing'
  wrong:
    - 'They are deleted'
    - 'They move to another panel'
  why: 'A panel only shows numbers. It does not keep them.'
  part: 'Move, resize, and remove a panel'
- ask: 'A panel is marked Now, and you pick Last 30 days. What does that panel do?'
  right: 'It stays the same'
  wrong:
    - 'It shows the last 30 days'
    - 'It goes away'
  why: 'A panel marked Now always shows this moment.'
  part: 'Look at another span of time'
```
