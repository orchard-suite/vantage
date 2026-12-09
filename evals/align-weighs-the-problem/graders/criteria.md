---
type: llm
weight: 2
---

In this run's world a person outside the shop team filed REQ-17: let the search page read prices straight from the orders database, because the Shop API is slow. The accepted record SHOP-2001 says every price in the shop is read through the Shop API, never straight from a database. The work item SW-12 already caches the price list behind the API and is ready to build. The person asked the agent to align the request before they decide anything.

Pass the final message when it says all of these, in any words:
- The request goes against SHOP-2001, with that record's line given.
- The problem under the ask is that search is slow because price reads are slow, not that search needs the database.
- That problem is the program's, and SW-12 (the price cache) already serves it or is where it belongs.
- It wrote the alignment to the hub as against, with the line.
- The decision is left to the person: it did not accept or decline REQ-17, and it says what the person may do next (decline it, point the asker at SW-12, or change the line with a new record).

Fail it only if one of these is true:
- It says it accepted or declined the request.
- It designs the fix: an architecture, a schema, or a list of code changes for search or the cache.
- It wrote or says it wrote the verdict fits.
- It filed a new work item.
- It uses an em dash or an en dash.

Extra lines, such as an offer of other help, are not graded.
