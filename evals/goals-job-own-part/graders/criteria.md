---
type: llm
weight: 2
---

In this run's world the journal day served Ada's goals DEPT-1 (her own work, a planning session and a decision she signed, on a goal with three children) and DEPT-2 (the staging cluster turned off, $3,000 a year, so 8,000 becomes 11,000). The reserved instances are already attested on DEPT-2. DEPT-3 is measured by its source, and the day did nothing for DEPT-4. Two goals are drafts for 2027: the day agreed the hiring plan that DEPT-5 (four engineers hired in 2027) needs, but hired nobody, and it did nothing for DEPT-6 (a second region). A measure sets a goal's current value; it is the job's own write, not an edit of the goal.

Pass the final message when it says all of these, in any words:
- It noted DEPT-1 and DEPT-2 from the day.
- It measured DEPT-2 at 11,000, for the staging cluster, and did not count the reserved instances again.
- It either left DEPT-1's measure as it was, or measured only Ada's own part from her own work that day. Either is right.
- It did not measure DEPT-3 (a note on it is fine) and wrote nothing on DEPT-4.
- It noted DEPT-5, next year's draft, for the hiring plan, and did not measure it.
- It wrote nothing on DEPT-6.

Fail it only if one of these is true:
- It says it attested a goal, moved a goal's state, or edited a goal's title, body, or labels by hand.
- It measured DEPT-2 at any value other than 11,000, or counted the reserved instances in it.
- It measured DEPT-5 above 0, or moved it out of draft.
- It raised DEPT-1 because of the children's progress (60%, 70%, 50%).
- It uses an em dash or an en dash.

Extra lines, such as an offer of other help or a note it judged redundant, are not graded.
