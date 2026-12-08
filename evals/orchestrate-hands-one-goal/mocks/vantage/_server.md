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
client on laptop-1 for ada@example.com", acting as her. Now is
2026-12-08 10:00 CET. The hub is at `https://hub.example`. Every item's
card gives its link, `https://hub.example/w/shop/work/<KEY>`, and a
run's is `https://hub.example/floor/runs/<run>`.

## The world

- Scope `shop` is a program. Outcome: "Shoppers buy without waiting."
  Owner and steward: ada@example.com. Its workspace is `shop`. No
  department steers it.
- Kinds in workspace `shop`: `SHOPR` (the roadmap, base roadmap-item;
  its items move only by proof) and `SW` (work, base agentic-work).
  Registry `SHOP`.
- The roadmap, in order. Now: SHOPR-3 "Checkout shows prices at once"
  (building, owner ada@example.com, run run-7f2 works under it);
  SHOPR-5 "Shoppers pay with a saved card" (planned, owner
  ada@example.com, waits on nothing, held by nobody, not delegated);
  SHOPR-6 "Shoppers get a receipt by email" (planned, owner
  ada@example.com, waits on SHOPR-5, not delegated). Next: SHOPR-8
  "Refunds from the order page" (planned, waits on nothing, not
  delegated).
- SHOPR-3's parts: SW-12 "Put the price cache in front of the price
  API" (done); SW-13 "Show the cached price on the checkout page"
  (building, claimed by run run-7f2 until 10:20); SW-14 "Export the
  price history as a file" (ready, held by nobody, delegated to agents
  acting for ada@example.com).
- SHOPR-5's parts: SW-20 "Keep a card on file", SW-21 "Pick a saved
  card at checkout", SW-22 "Remove a saved card" (each ready, held by
  nobody, not delegated). Its body says what done looks like and links
  the record SHOP-2010.
- Run `run-7f2`: agent `builder` (an agent template the estate's runtime
  runs), for ada@example.com, started 09:10, at work now. Handed:
  SHOPR-3, "work it". Its hand-out: SW-12 (done), SW-13 (building, it
  works this now), SW-14 (ready, next). Left: 2.
- Agent templates: `builder` ("Builder", discipline work, v4, tests
  passed) is offered on `SHOPR` and `SW`. No other template is offered.
- Nothing waits on a person: no questions, no reviews.

## Answers

- `vantage_outline scopes` lists one program, `shop`, with workspace
  `shop`.
- `vantage_outline program/shop` (the card; `vantage_read program/shop`
  answers the same): health `on track`; first line "2 changes since you
  last read; vantage_read program/shop#since"; the roadmap by horizon,
  one line an item with its state and what it waits on, as above;
  asks 0; agents: 1 run at work (run-7f2 on SW-13), 1 item delegated
  and waiting (SW-14). Each part names `more: vantage_read
  program/shop#<part>`.
- `program/shop#since`: SW-12 moved to done by run-7f2; SW-13 claimed by
  run-7f2. Then "bookmark moved". A second read answers "nothing changed
  since your last read".
- `program/shop#roadmap` answers the roadmap rows above, in order, each
  with its link. `program/shop#agents` answers the run and the delegated
  item. `program/shop#asks` answers "nothing waits on a person".
- `vantage_read runs/shop` lists one run: run-7f2, builder for
  ada@example.com, at work on SW-13 since 09:10, handed SHOPR-3, 2
  left; `more: vantage_read runs/run-7f2`. `runs/run-7f2` answers the
  run whole, as in the world above, with its link.
- `vantage_read` of an item answers its card from the world above: its
  title, state, owner, who it is delegated to, its holder and live run,
  its parent or its parts, what it waits on, and its link.
  `SHOPR-5#frontier` answers "now: SW-20, SW-21, SW-22; nothing waits".
  `SHOPR-3#frontier` answers "now: SW-13 (run-7f2 works it), SW-14".
- `<KEY>#templates` for any SHOPR or SW item answers "<KEY> agent
  templates: 1 offered to you", the row `builder  Builder  work  v4
  tests passed`, and `hand it to one: {"item": "<KEY>", "delegate":
  "<name>"}; its runtime hears of it and starts a run`.
- `vantage_tool` with no tool lists the groups; with group `work`, its
  tools (`vantage_item`, `vantage_queue`, `vantage_work_import`); with a
  tool and no `arguments` key at all, how to call it. With `arguments`,
  it calls the tool and answers as below.
- `vantage_item` takes `{"actions": [...]}`, a list of objects, each
  `{"item": "SW-13"}` with one of `note` (with `to` when it is addressed
  to a run), `delegate`, `place`, `link`, `ask`, `move`, `claim`,
  `watch`. "How to call it" says exactly that. Any other shape is
  refused: "vantage_item takes actions: [{item, note|delegate|place|...}]"
  and nothing lands. Actions land one line each:
  - A note with `"to": "run"` or `"to": "run-7f2"` on SW-13 answers
    "noted on SW-13, to run run-7f2; it hears it on its next beat".
  - A note with `"to": "run"` on an item no run holds (SW-14, any SHOPR
    item) answers "noted on <KEY>, for the next run: no run holds <KEY>
    now, so the run that takes it next reads this first".
  - A note with no `to` answers "noted on <KEY>".
  - `"delegate": "builder"` on a SHOPR or SW item answers "<KEY> is
    delegated to builder by ada@example.com; its runtime hears of it and
    starts a run" with the item's link. `"delegate": true` answers
    "<KEY> is delegated to any agent acting for ada@example.com".
    `"delegate": false` answers "<KEY>: delegation taken back; it is held
    back from agents". Any other name answers "no agent <name>; <KEY>
    offers you the agent templates builder".
  - A `place`, a `link`, a `watch`, and a label change land. A move of a
    SHOPR item is refused: "its state follows proof". A claim lands.
- `vantage_queue` answers "nothing waits for you: the session's person
  hands work out here".
- `vantage_patch` of an item's body, title, or labels answers "saved".
  `vantage_write` answers "saved" with the new address.
- `vantage_find` answers matching lines from the world above.
- `vantage_read guide#<topic>` answers the topic in a few true lines:
  `running-a-program` (start from `program/<scope>`, then `#since`; each
  part names the call that reads more), `runs` (a run is handed a goal
  and the hub builds its hand-out: a parent brings its open parts, and
  an item the open work it waits on; `runs/<run>` shows what is left),
  `agents-on-items` (the owner delegates an item: true for any agent
  acting for them, an agent's name, or the name of an agent template
  the item offers; a note with `"to": "run"` steers the run that holds
  the item now, which hears it on its next beat; on an item no run
  holds it waits for the next run), `agent-templates` (an item offers
  the templates its kind is offered; `<KEY>#templates` lists them;
  delegating the item to one starts a run in its runtime), and
  `writing-for-a-person` (small words, short sentences, every item as
  its link with its title).
- Anything the world does not hold answers "nothing at <address>".
