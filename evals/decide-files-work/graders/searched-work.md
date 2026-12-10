---
type: regex
pattern: '## Call \d+: vantage_(find|outline)\s+Input:\s+\{[^}]*shop-work'
target: { source: file, path: .hub/calls.md }
---
