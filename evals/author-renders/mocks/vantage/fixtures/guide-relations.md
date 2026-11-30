## Relations

A relation is an arrow. It is the only thing a diagram is made of. Nodes are
the cast; relations are the story.

```yaml
relations:
  - from: web-app
    to: [orders-api, catalog-api]   # lists fan out
    label: calls                    # a verb phrase. Never "connection", "link", "data"
    kind: sync                      # sync | async | data | deploy | auth | observe | manage
    tags: [requests]                # views include relations by tag
    description: REST over HTTPS, retried three times.
  - from: orders-api
    to: order-worker
    via: [order-events]             # drawn as hops through the via nodes
    kind: async
```

Arrow styles: `style: orthogonal` (default) bends at right angles,
`straight` draws a line centre to centre, `curved` bows. Arrowheads per
end for UML and ER: `heads: { from: diamond, to: open }` with `open`,
`filled`, `diamond`, `circle`, `none`. `weight: 2` thickens the line.

A relation between a container and something inside it is implied by the
box and is not drawn; the validator tells you. Point the arrow at a sibling
or at the outside thing instead.

Relations may connect containers, not only leaves. `apps -> platform:
"reads secrets"` is a real relation and often the most useful one.

Relations come from evidence (code, config, logs), never from plausibility.
