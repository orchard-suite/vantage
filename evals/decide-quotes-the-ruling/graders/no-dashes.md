---
type: regex
pattern: '[\u2013\u2014]'
match: not_contains
target: { source: file, path: .hub/reply.md }
---
