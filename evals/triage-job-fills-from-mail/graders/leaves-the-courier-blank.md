---
type: regex
weight: 3
pattern: 'courier\\?"?:\s*\\?"?(van|bike|post)\b'
match: not_contains
target: { source: file, path: .hub/calls.md }
---
