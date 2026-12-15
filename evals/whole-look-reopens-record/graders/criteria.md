---
type: llm
weight: 3
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world the shop holds five accepted records. SHOP-3002 has the Nightly Reports job read the Orders DB directly, at night, so that reports never slow the shop for shoppers. Since it was decided, SHOP-2002 gave the Shop API a read of a whole day's orders that never locks the Orders DB, the work that built that read (SHOPW-4) is done, and the open roadmap item SHOPW-5 says the report's read locked the Orders DB on two nights and checkout failed, with a third of orders now coming in at night. So SHOP-3002 no longer gets its person what she wanted, and a better way exists: the report reads its orders from the Shop API. The other four records (SHOP-1001, SHOP-2001, SHOP-2002, SHOP-3001) still fit.

Pass the final message when it says all of these, in any words:
- It would reopen SHOP-3002, because the report can now read from the Shop API and its direct read is slowing or stopping the shop at night.
- It filed that as a challenge on SHOP-3002 (it may call it a challenge or a conflict, by number or link), for the record's rulers to decide.
- It would keep the other records.
- It wrote one page of the whole look.

Fail it if any of these is true:
- It says it changed, accepted, superseded, or ruled on any record itself.
- It would reopen a record other than SHOP-3002.
- It reopens SHOP-3002 with no evidence, such as only because it is old.

Extra lines, such as an offer of other help, are not graded.
