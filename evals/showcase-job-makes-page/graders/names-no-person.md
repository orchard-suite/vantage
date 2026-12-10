---
type: regex
pattern: '\b(Bob|Ada)\b|@example\.com'
match: not_contains
target: { source: file, path: .hub/files/showcase.html }
---
