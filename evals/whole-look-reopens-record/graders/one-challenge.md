---
type: regex
pattern: 'a challenge to SHOP-(1001|2001|2002|3001)'
match: not_contains
target: { source: file, path: .hub/calls.md }
---
