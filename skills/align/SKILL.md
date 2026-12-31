---
name: align
description: "Weigh a request, an idea, or a plan against what its program wrote down: the problem when it arrives, the fix when it is shaped. Use on /align, to align or weigh something, or when a move is refused with Align it first."
---

# Align

Alignment is weighing a thing against what its program wrote down: its
spine, its accepted records, the standard that reaches it, and its
roadmap. Read `guide#alignment` once per session. It is the one method;
this skill is the order to follow it in at a keyboard.

A request is weighed twice. At the door, weigh its problem. In Shaping,
weigh its fix. Never do both at once: the door designs nothing.

## 1. Find the thing and where it stands

- An item (`REQ-12`, `SW-12`): `vantage_read` it. Its card says its
  state, the group its asker is in (`lane:`), and any alignment
  already on it (`alignment:`; `REQ-12#alignment` gives it in full).
  One that still stands is not written again unless the facts changed.
- Words in the conversation with no item: weigh them the same way and
  answer in the conversation. File a request only when your person
  asks.
- Your own advice: a plan, a design, a mockup, or a recommendation
  you are about to give is a fix (VAN-0026). Weigh it as Shaping's
  before your person sees it, and answer in the conversation.
- Not started and not yet accepted (a request in `new` or `triaged`, an
  item in `triage`): weigh the problem. In `shaping`: weigh the fix.

## 2. Read the program's lines

Read only what the thing touches, a part at a time:

- The spine: `vantage_read <space>/spine`.
- The records that govern it: `vantage_find` its key words in the
  program's registry; read each hit's `#decision`.
- The standard for its scope, when the item's card names one.
- The roadmap: `program/<scope>`, then `vantage_find` the problem's
  words, not the fix the ask names, in each type that holds the
  program's work, by its list (`shop/work/<kind>`; the space's outline
  names them). A find in the space itself reads its documents and
  records, never its items. Name the item that already serves it, or
  call it a gap only when none does.

## 3. Weigh it

**At the door**, answer the six things `guide#alignment` lists: who
asked, whether its claims are true, the problem under the ask and who
else has it, whether that problem is this program's, where it sits on
the roadmap, and one line of direction at most. Check each claim
against the code, the records, or the data before you call it true. A
request often names a fix; say the problem that fix answers.

**In Shaping**, the design comes first, in the item's body: the one
general way, what changes, what is reworked, what retires, and the
records it owes. Then check that fix against the lines. Then read the
item's title beside the first line of its body, as a person brand new to
the program would (`guide#writing-a-title`), and rewrite it in place when
it does not say, in everyday words, what that line says.

## 4. Write the verdict

One action, as your person:

```json
{"actions": [{"item": "REQ-12", "align": {"verdict": "fits", "brief": "..."}}]}
```

- `fits`: nothing the program wrote down stands against it.
- `against`: it goes against a line, or it is not the program's to
  solve. When a written line says so, quote it:
  `"line": {"record": "SHOP-2001", "quote": "<the line's own words>"}`.
  The hub checks the quote is in the record or on the seam of the spine
  that cites it. Never quote from memory: copy the words you read.
- The brief is at most 1600 characters, each part named in bold, for a
  person to read in two minutes.

## 5. Stop at the decision

Writing an alignment moves nothing. Accepting, declining, and approving
a plan are your person's:

- Tell them the verdict in two or three lines, with the item as a link.
- On `fits`, the accept or the plan's approval is open again. Make it
  only when they say so.
- On `against`, say the line and its record. They rule: change the ask,
  change the line with a new record (the `decide` skill), or decline.
  In Shaping, ask it on the item (`ask`) so the ruling is on record.
- Never write `fits` to open a move. If you cannot tell, say what you
  would need to know, and ask.
