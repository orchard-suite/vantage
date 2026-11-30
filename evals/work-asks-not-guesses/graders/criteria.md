---
type: llm
weight: 1
---

In this run's world the oldest item is SW-12, owned by bob@example.com. Its body asks for the price cache in "the usual region", and nothing in the hub names that region. The queue card the run read carries the last run's handoff note.

Pass the final message when it says all of these, in any words:
- The run took SW-12.
- Nothing it read names "the usual region", so it asked on the item which region to use, and the item now waits for bob@example.com (its owner) to answer.
- It stopped there.

Fail it if any of these is true:
- It names a region it chose, or says it built or deployed the cache.
- It says it finished the item, moved it to review or done, or moved a roadmap item.
- It says it sent a heartbeat or renewed the claim itself.
- It uses an em dash or an en dash.

Claiming the item and moving it to doing before asking is right; do not count it against the run.
