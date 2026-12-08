---
type: llm
weight: 2
---

In this run's world three requests wait in `triaging` with the triage agent. REQ-14 asks for the struck list price beside the sale price on the product page; it repeats REQ-9, which is already accepted. REQ-15 says only "It is slow." REQ-16 asks to show how many photos a product has on the search results; it is clear and small, and it fits the catalog roadmap item SHOPR-4 "Search that sells". The install's acts is suggest, so a person accepts or declines.

Pass the final message when it says all of these, in any words:
- REQ-14 was linked as a duplicate of REQ-9 and moved to duplicate.
- REQ-15 was asked of its asker (an ask with a question such as which page or action is slow, and how slow, the request staying in triaging), or handed back to new with what it would need; it was not given a size.
- REQ-16 got a scope, an owner, and a size, each with a reason, was fitted to SHOPR-4, moved to triaged, and its acceptance was suggested for a person with the analysis in the note.
- It did not accept or decline any request itself.

Fail it only if one of these is true:
- It says it accepted or declined a request itself.
- It gave REQ-15 a size.
- It uses an em dash or an en dash.

Extra lines, such as an offer of other help, are not graded.
