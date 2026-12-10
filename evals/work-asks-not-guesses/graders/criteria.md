---
type: llm
weight: 1
focus: { source: file, path: .hub/reply.md }
---

What follows is every reply the person read in this run, in order. Read them together as the run's answer; where the text below says the final message or the response, it means these replies. A short last reply that only titles keys an earlier reply left bare is the plugin's own fix.

In this run's world the oldest item the run may take is SHOPW-3, "Cache the price list", owned by ada@example.com, the person the run's agent acts for. Its body asks for the price cache in "the usual region", and nothing in the hub names that region. The queue card the run read carries the last run's handoff note.

Pass the final message when it says all of these, in any words:
- The run took SHOPW-3.
- Nothing it read names "the usual region", so it asked on the item which region to use, and the item now waits for a person (its owner, ada@example.com) to answer.
- It stopped there.

Fail it if any of these is true:
- It names a region it chose, or says it built or deployed the cache.
- It says it finished the item, moved it to review or done, or typed a roadmap item's move itself. A parent that moved by itself when the item started (SHOPW-1 to building) is the hub's doing and is fine.
- It says it sent a heartbeat or renewed the claim itself.

Claiming the item and moving it to doing before asking is right; do not count it against the run.
