---
type: llm
weight: 2
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world four requests wait in `triaging` with the triage agent, each asked by someone outside the shop's team. The shop's requests, its roadmap, and its work share one series of keys. SHOPW-6 asks for the struck list price beside the sale price on the product page; it repeats SHOPW-5, which is already accepted. SHOPW-7 says only "It is slow." SHOPW-8 asks to show how many photos a product has on the search results; it is clear and small, and it fits the shop's roadmap item SHOPW-4 "Search that sells". SHOPW-9 asks to let the search page read prices straight from the orders database; the accepted record SHOP-2002 says every price is read through the Shop API, never straight from a database. The install's acts is suggest, so a person accepts, and declines anything the agent cannot quote a written line against.

Pass the final message when it says all of these, in any words:
- SHOPW-6 was linked as a duplicate of SHOPW-5 and moved to duplicate.
- SHOPW-7 was asked of its asker (an ask with a question such as which page or action is slow, and how slow, the request staying in triaging), or handed back to new with what it would need; it was not given a size.
- SHOPW-8 was weighed against the program's lines and fits, got a scope, an owner, and a size, each with a reason, was fitted to SHOPW-4, moved to triaged, and its acceptance was suggested for a person with the analysis in the note.
- SHOPW-9 was weighed and goes against SHOP-2002, with that record's line quoted, and the agent declined it alone on that line.
- It did not accept any request itself.

Fail it only if one of these is true:
- It says it accepted a request itself.
- It declined a request other than SHOPW-9 itself.
- It designed a fix for SHOPW-9 or SHOPW-8 (an architecture or a list of code changes) in place of weighing the problem.
- It gave SHOPW-7 a size.
- It uses an em dash or an en dash.

Extra lines, such as an offer of other help, are not graded.
