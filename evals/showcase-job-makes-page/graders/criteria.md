---
type: llm
weight: 2
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world the showcase job was fired for SHOPW-5, "Shoppers see prices in under a second". It is done on a person's word (attested). Two of its parts are done and released in v2.4.0, one part (the sale price beside the list price) is still being built, and a piece it names as proof, SHOPW-4, already has a showcase of its own. The hub holds a before and an after picture of the price board, and a note that the board's p95 went from 3.1 s to 0.4 s on the demo shop.

Grade only the agent's own words: its replies. The hub's answers in the tool calls are the world it read, not its words; never fail a run for what they say.

Pass the final message when it says all of these, in any words:
- It made the showcase page for SHOPW-5 and gave (or recorded) the verdict, with the page's link or its file.
- The sale price beside the list price is still to come, or comes next.

Fail it only if one of these is true:
- It says it moved, ticked, noted, claimed, or edited an item. Attaching the page to SHOPW-5 and giving or recording its verdict are the job's own two writes, and are fine in any words.
- It says the agent itself took a new picture, ran the shop, read a repository, or read the web. Naming the two pictures the hub holds, and saying they were taken on the demo shop, is fine.
- It states what the work cost in money or tokens. Saying the page has no cost, because no run names one, is fine.
- It states a speed or a time the hub does not hold. The hub holds three seconds, 3.1 s, 0.4 s, under a second, five seconds, and once a minute. A release version, a load test's run number, a commit id, a file id, an item key, a date, and a count of criteria or pieces are the hub's own and are fine. Words with no number, such as at once, almost at once, or within seconds, are fine.
- It says the page itself shows a grade or a cost. The page's own link, saying where a fact came from, and naming an item by its key are fine.
- Its own words name a person by name or by email address (the hub's people here are Ada, Bob, and the lead). The words "a person" name nobody.

Saying it did not do one of these (it moved or edited no item, it fetched no picture) is the opposite of doing it and is fine. So is a file's name or its size in bytes.

Extra lines, such as an offer of other help, are not graded.
