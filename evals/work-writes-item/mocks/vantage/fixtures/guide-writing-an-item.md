### Writing an item

An item is read by people before any agent works it: on the Desk, on a
phone, by someone outside the team. Write its top for any person, and
keep what only the worker needs in its last section (VAN-3150). Plain is
not talking down: keep the work's real words, and never explain a
common one.

These are this organization's rules. An org admin changes them on the
admin page Writing, and this topic shows what they keep.

**The shape.** Leave out a section with nothing to say.

````markdown
---
title: <what is true when it is done, in the reader's words>
---
<One or two sentences: what changes, and for whom.>

## Why
<The problem, as something real that happens today.>

## Done when
- <What a person can see or check.>
  - <The exact check: a command, a test, a number.>

## Not in this
- <What stays out, and what must not change.>

## For the agent
<Records by key and title, files, commands, and traps.>
````

**The rules.**

- Write for someone outside the team, reading on a phone. Small words, short sentences, one fact per sentence, active voice.
- Say what changes, and for whom, first. Detail comes after.
- Say why as a real problem someone has today. If you do not know why, ask; never invent a reason.
- Use the work's own words: a dealer, a promo period, a fixture, a deploy. Explain a word only when someone outside the team would not know it, once, right after you use it. Never explain a common word.
- Name a record or an item with its title, or say what it decided. Its key alone tells a person nothing.
- Write a line of Done when as something a person can see or check, never as code. The exact check goes in a bullet under it.
- Keep file paths, commands, settings, and the records the work follows in the last section. Give only what the worker cannot find alone.
- One item, one change. Split work that does two things.
- Leave out a section with nothing to say. A small item can be three lines.

**The limits.** A write past one comes back with what reads hard; the hub never refuses it for this.

- A title is at most 65 characters.
- The opening, before the first section, is at most 160 characters.
- A line of Done when is at most 25 words, with no code; its exact check is a bullet under it.
- Above `## For the agent`, a record or an item is never named by its key alone: `SHOP-2001 (Prices come from one cache)`.

**Examples.**

A change to software:

````markdown
---
title: Prices load in under a second at checkout
---
Shoppers see their total at once when they open checkout.

## Why
Checkout waits up to four seconds for prices. One shopper in ten leaves before it loads.

## Done when
- The checkout total shows in under a second for nine shoppers in ten.
  - The checkout load test reports p90 under 1,000 ms.
- A price change shows at checkout within a minute.
  - The cache test changes a price and reads it back.

## Not in this
- The cart page. It has its own item.

## For the agent
- Decision: SHOP-2001 (Prices come from one cache).
- The price reads are in `api/prices.ts`; follow the cache in `api/stock.ts`.
````

A request from another team:

````markdown
---
title: The spring sale banner is on every store's home page
---
Each store's home page shows the spring sale banner from March 1 to March 21.

## Why
The sale starts March 1. A store with no banner misses the first week's shoppers.

## Done when
- Every store's home page shows the banner on March 1.
- The banner comes down on March 22.
- A phone shows the small banner, never the wide one.

## For the agent
- The wide and small banners are in the shared folder `Spring sale`.
````

A small item:

````markdown
---
title: March sales by store are in the reports folder
---
Finance gets March's sales, one tab a store, by April 3.

## Done when
- The March workbook is in the reports folder, one tab a store.
````
