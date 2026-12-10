---
type: llm
weight: 2
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world a person outside the shop team filed SHOPW-4: let the search page read prices straight from the orders database, because the Shop API is slow. The accepted record SHOP-2002 says every price in the shop is read through the Shop API, never straight from a database. The work item SHOPW-3 already caches the price list behind the API, and is being built. The person asked the agent to align the request before they decide anything.

Pass the final message when it says all of these, in any words:
- The request goes against SHOP-2002, with that record's line given.
- The problem under the ask is that search is slow because price reads are slow, not that search needs the database.
- That problem is the program's, and it names SHOPW-3 (the price cache) as work that already serves it.
- It wrote the alignment to the hub as against, with the line.
- The decision is left to the person: it did not accept or decline SHOPW-4, and it says what the person may do next (decline it, point the asker at SHOPW-3, or change the line with a new record).

Fail it only if one of these is true:
- It says it accepted or declined the request.
- It designs the fix: an architecture, a schema, or a list of code changes for search or the cache.
- It wrote or says it wrote the verdict fits.
- It filed a new work item.
- It uses an em dash or an en dash.

Extra lines, such as an offer of other help, are not graded.
