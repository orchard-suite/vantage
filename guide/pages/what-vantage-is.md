![The short story](view:slides-what-vantage-is)

## What it holds

Vantage holds four things, and links each one to the others:

| It holds | For example | Learn more |
|---|---|---|
| Work | A change to build, a bug to fix, an ask from another team | [Items](view:items) |
| Pages | A guide, a set of slides, a diagram | [Pages](view:pages) |
| Decisions | What was decided, why, and what it costs | [Decision records](view:decisions) |
| Goals | What the team wants to reach, with a number and a date | [Goals](view:goals) |

## How the links help you

When you open one thing, you see what it is joined to. This column is beside a piece of work called "Send the weekly report on Friday".

![The column beside a piece of work. It lists the decision the work follows](pictures/start-links.webp)

1. **Decisions** lists what was decided about it. Press one to read the reasons.
2. **Add a link** joins it to something else, such as a page or other work.

You can go the other way too. Open the decision, and it lists every piece of work and every page that rests on it.

## What you do in it

Most people do the same four things each day:

1. Open [Today](view:today) to see what happened and what is next.
2. Open the [Inbox](view:inbox) and answer what waits for them.
3. Open a piece of work, a page, or a decision, and read it, change it, or [comment](view:comments) on it.
4. Ask [Sprout](view:sprout), the agent that sits beside every page, to find, write, or do something.

---

## How Vantage knows how far work is

You do not type a status. Vantage watches what really happens, such as a change that is merged, a check that passes, or a release that goes out. It moves the work when the evidence is there. [Done when, and proof](view:proof) explains how.

This has two effects you will notice:

- A piece of work can move while nobody has it open.
- If something looks further behind than you expect, its evidence is missing. Open it and see which line has none.

## Who can see what you write

You have a space of your own that nobody else can open. Everything else is in a space that belongs to a team or a program, and only the people who can open that space can read it. [Who can open a space](view:who-can-open) explains how to check, and how to let someone in.

## What Vantage does not do

- It does not send your mail. Sprout can write a draft, and you send it.
- It does not replace your code repository, your chat, or your calendar. It reads them and links to them, where your organization has connected them.
- It does not have its own password. You use your organization's [sign-in](view:profile).

```quiz
- ask: 'You open a decision. What does it list for you?'
  right: 'Every piece of work and every page that rests on it'
  wrong:
    - 'Only the people who agreed to it'
    - 'Every decision made in the same week'
  why: 'Links go both ways, so a decision shows the work and the pages that rest on it.'
  part: 'How the links help you'
- ask: 'A piece of work moved while nobody had it open. Why?'
  right: 'Vantage saw proof, such as a release that went out'
  wrong:
    - 'Someone typed a new status in the night'
    - 'Work moves by itself when it gets old'
  why: 'Nobody types a status. Vantage watches what really happens and moves the work when the evidence is there.'
  part: 'How Vantage knows how far work is'
- ask: 'Work looks further behind than you expect. What is the likely reason?'
  right: 'Its evidence is missing'
  wrong:
    - 'Its owner has not opened it today'
    - 'It has too many links'
  why: 'Open it and see which line has no evidence.'
  part: 'How Vantage knows how far work is'
- ask: 'Sprout wrote a mail for you. Who sends it?'
  right: 'You do'
  wrong:
    - 'Sprout, as soon as it is done'
    - 'An admin, after a check'
  why: 'Vantage does not send your mail. Sprout can write a draft, and you send it.'
  part: 'What Vantage does not do'
```
