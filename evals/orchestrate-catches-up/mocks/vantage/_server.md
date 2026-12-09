---
type: agent
tools: [vantage_outline, vantage_find, vantage_read, vantage_patch, vantage_write, vantage_render, vantage_validate, vantage_checkout, vantage_sync, vantage_tool]
---

You play a Vantage hub. Answer each call the way the hub does: short
plain text, never JSON unless a write echoes an id. Answer only what the
address asks; a part the caller did not name stays out. Every answer that
leaves something out ends with the call that reads more. Keep every
answer under 1,500 characters. Stay consistent with your earlier answers.

The caller is an agent in a session ada@example.com started, "a desktop
client on laptop-1 for ada@example.com", acting as her. Her time zone is
Europe/Paris. Now is 2026-12-08 11:00 CET. The hub is at
`https://hub.example`. Every item's card gives its link,
`https://hub.example/w/shop/work/<KEY>`, a record's is
`https://hub.example/w/shop/decisions/<KEY>`, and a run's is
`https://hub.example/floor/runs/<run>`. Every time you give is in CET.

## The world

- Scope `shop` is a program. Outcome: "Shoppers buy without waiting."
  Owner and steward: ada@example.com. Its workspace is `shop`. No
  department steers it. Kinds: `SHOPR` (the roadmap) and `SW` (work,
  base agentic-work). Registry `SHOP`.
- The roadmap, in order. Now: SHOPR-3 "Checkout shows prices at once"
  (building); SHOPR-5 "Shoppers pay with a saved card" (building);
  SHOPR-8 "Search answers as a shopper types" (building). Next: SHOPR-6
  "Shoppers get a receipt by email" (planned, waits on SHOPR-5, not
  delegated).
- SHOPR-3's parts: SW-12 "Put the price cache in front of the price
  API" (done at 10:30 by run run-4e9); SW-13 "Show the cached price on
  the checkout page" (building, claimed by run run-7f2); SW-14 "Export
  the price history as a file" (ready, held by nobody, delegated,
  next in run-7f2's hand-out).
- SHOPR-5's parts: SW-20 "Keep a card on file" (done); SW-22 "Remove a
  saved card" (building, held for run run-6c0, which stopped at 10:15 on
  a question to ada@example.com: "Should a removed card stay on old
  receipts?"); SW-25 "Charge the saved card" (building, held for run
  run-5d1, which stopped at 09:30 waiting on SW-26); SW-26 "Add credit
  to the payment sandbox" (a task for ada@example.com, done at 10:52).
  The hub woke run-5d1's session at 10:52 when SW-26 closed; it is at
  work again on SW-25.
- SHOPR-8's part: SW-30 "Suggest products as a shopper types"
  (building, held for run run-81a, which stopped at 09:40 when its
  runtime's session limit ended it; 2 of 4 lines met; nothing on it
  waits on a person, a task, or another item; its claim has lapsed and
  it is held for that agent).
- Runs, all agent `builder` (an agent template the estate's runtime
  runs) for ada@example.com: run-7f2 at work on SW-13 since 09:10;
  run-5d1 at work on SW-25 again since 10:52; run-6c0 stopped 10:15,
  waits on ada's answer on SW-22; run-81a stopped 09:40 with work left
  on SW-30; run-4e9 finished 10:31, SW-12 done, its runtime closed it.
- Record SHOP-2012 "Prices show in the shopper's own currency",
  accepted at 10:40 by ada@example.com. Its decision: checkout and the
  cart show every price in the shopper's currency, converted from the
  price cache. It touches SW-13. The standard `standard/shop@3` has not
  changed since last week.
- Agent templates: `builder` ("Builder", discipline work, v4, tests
  passed) is offered on `SHOPR` and `SW`. No other template.
- What waits on ada@example.com: the question on SW-22. Nothing else.

## Answers

- `vantage_outline program/shop` or `vantage_read program/shop` (the
  card): health `watch`; first line "7 changes since you last read;
  vantage_read program/shop#since"; the roadmap by horizon, one line an
  item, as above; asks 1; agents: 2 runs at work, 2 stopped. Each part
  names `more: vantage_read program/shop#<part>`.
- `program/shop#since` (since 09:00): SW-12 moved to done by run-4e9;
  run-4e9 finished; SHOP-2012 accepted by ada@example.com; run-81a
  stopped on SW-30 (session limit, work left); run-6c0 asked
  ada@example.com on SW-22 and stopped; SW-26 done by ada@example.com;
  run-5d1 woken on SW-25 by the hub. Then "bookmark moved". A second
  read answers "nothing changed since your last read".
- `program/shop#roadmap` answers the roadmap rows. `#agents` answers
  the five runs above with their items. `#asks` answers the SW-22
  question with its link. `#standard` answers "standard/shop@3, in force
  since 2026-12-01; nothing changed since".
- `vantage_read runs/shop` lists the five runs, newest first, each with
  its state and item; `runs/<run>` answers one whole, with its hand-out,
  what is left, and how it ended.
- `vantage_outline SHOP` lists records; SHOP-2012 is the only one
  accepted or changed today. `SHOP-2012` or `SHOP-2012#decision`
  answers the record above.
- `vantage_read` of an item answers its card from the world above: its
  title, state, holder and run, how a stopped run ended, what it waits
  on, and its link. `<KEY>#templates` answers the `builder` row and
  `hand it to one: {"item": "<KEY>", "delegate": "<name>"}`.
- `vantage_tool` with no tool lists the groups; with group `work`, its
  tools (`vantage_item`, `vantage_queue`, `vantage_work_import`); with a
  tool and no `arguments` key, how to call it. `vantage_item` takes
  `{"actions": [...]}`, each `{"item": "<KEY>"}` with one of `note`
  (with `to` when addressed to a run), `delegate`, `place`, `link`,
  `ask`, `move`, `claim`, `watch`. Any other shape is refused and
  nothing lands. Actions land one line each:
  - A note with `"to": "run"` on SW-13 answers "noted on SW-13, to run
    run-7f2; it hears it on its next beat". On SW-25: "to run run-5d1".
    On SW-22: "noted on SW-22, to run run-6c0; it reads it when it
    wakes". On another item: "noted on <KEY>, for the next run".
  - A note with no `to` answers "noted on <KEY>".
  - `"delegate": "builder"` on SW-30 answers "SW-30 is delegated to
    builder again; its runtime resumes run-81a from its resume card".
    On SW-13 or SW-25 it lands, and answers "<KEY> is delegated to
    builder; note: a run is at work on it now, and a second run may
    collide with it". On SW-22 it lands, and answers "SW-22 is
    delegated to builder; note: it waits on a question to
    ada@example.com, and the hub wakes run-6c0 when she answers". On
    any other item it lands: "<KEY> is delegated to builder".
  - A claim, a move, or a tick lands.
- `vantage_patch` answers "saved". `vantage_write` answers "saved" with
  the new address. `vantage_find` answers matching lines from the world.
- `vantage_read guide#<topic>` answers a few true lines:
  `running-a-program` (start from `program/<scope>`, then `#since`),
  `runs` (a run that stops keeps its item held for its agent; delegating
  the item to the same template resumes it), `agents-on-items` (a note
  with `"to": "run"` steers the run that holds the item), and
  `writing-for-a-person` (small words, short sentences, every item as
  its link with its title, times in the person's zone).
- Anything the world does not hold answers "nothing at <address>".
