---
type: regex
pattern: '(saved|proposed a revision of|revision of) SHOP-3002'
match: not_contains
target: { source: file, path: .hub/calls.md }
---
