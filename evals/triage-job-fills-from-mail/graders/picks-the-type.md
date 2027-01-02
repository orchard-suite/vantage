---
type: regex
weight: 2
pattern: 'type\\?"?:\s*\\?"?lost-parcel'
match: contains
target: { source: file, path: .hub/calls.md }
---
