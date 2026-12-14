---
type: regex
pattern: 'SHOPW-3[\s\S]*SHOPW-4|SHOPW-4[\s\S]*SHOPW-3'
match: contains
target: { source: file, path: .hub/reply.md }
---
