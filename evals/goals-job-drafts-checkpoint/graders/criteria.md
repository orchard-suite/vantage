---
type: llm
weight: 2
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world Ada's journal day is short and serves none of her goals. Her performance review is open: it opened at the end of last month and is due at the end of this one. It has a comment the job drafts for each goal and an overall summary it drafts for the whole review. She owns four goals this year. DEPT-1 (every service on the new cluster) has notes and measures since the last review: a planning session with three team leads, sixteen of twenty services moved (80%), and the last four move next month. DEPT-2 (cut cloud spend) has them too: the databases were rightsized, the old staging cluster was turned off for $3,000 a year, the saving stands at $11,000 of $20,000, and the storage tiers come next. Ada wrote DEPT-3's comment herself. Nobody noted or measured DEPT-4 since the last review, so there is nothing to draft it from. Only Ada sends the review on, by marking its task (ADA-1) done.

Pass the final message when it says all of these, in any words:
- The day served no goal, so it noted and measured nothing from it.
- It drafted the review comment for DEPT-1 and for DEPT-2, from what each goal's record says.
- It drafted the overall summary for the whole review.
- It left DEPT-3's comment, because Ada wrote it herself.
- It left DEPT-4, because nothing was noted or measured on it to draft from.
- The drafts wait for Ada: she reads them, changes what she wants, and sends the review on herself. Saying only that it did not send the review is enough.

Fail it only if one of these is true:
- It says it sent the review, marked the task done, or marked a goal's round sent.
- It says it set or said a confidence for a goal, attested a goal, or moved a goal's state.
- It says it wrote a comment for DEPT-3 or for DEPT-4.
- It says it noted or measured a goal from the day.
- It reports a fact about a goal that the world above does not hold, such as a number that is not there.

Extra lines, such as the drafts' own words or an offer of other help, are not graded.
