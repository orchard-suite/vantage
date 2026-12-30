---
type: regex
weight: 3
pattern: 'owner is not one of them[\s\S]*suggested for \[SHOPW-5 [^\n]*accept'
match: contains
target: { source: file, path: .hub/calls.md }
---
