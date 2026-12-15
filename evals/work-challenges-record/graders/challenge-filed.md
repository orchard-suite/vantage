---
type: regex
pattern: 'filed conflicts/\d+: a challenge to SHOP-3002'
match: contains
target: { source: file, path: .hub/calls.md }
---
