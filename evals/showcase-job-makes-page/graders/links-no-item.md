---
type: regex
pattern: 'SHOPW-\d|hub\.example|/files/'
match: not_contains
target: { source: file, path: .hub/files/showcase.html }
---
