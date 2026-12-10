---
type: regex
pattern: "[Aa]ttested|[Cc]ertified|on a person.s word|[Cc]riteria|[Gg]rade"
match: not_contains
target: { source: file, path: .hub/files/showcase.html }
---
