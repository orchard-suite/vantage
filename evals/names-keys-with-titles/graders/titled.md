---
type: regex
pattern: '\[[A-Z][A-Z0-9]{1,11}-\d{1,9}\]\('
match: not_contains
target: { source: file, path: .hub/reply.md }
---
