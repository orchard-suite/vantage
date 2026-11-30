### Relation view

```yaml
views:
  - id: requests
    title: Requests
    group: Overview               # picker group; nest with " / "; views keep file order inside
    question: How does a purchase travel through the system?
    include: { tags: [requests] } # relations from the model by tag
    relations:                    # plus relations declared only here
      - from: shoppers
        to: front-door
        label: browse and buy
    direction: right              # or down
```

What is drawn: the participants of the view's relations and their ancestors.
Nothing else. Siblings that are not in the story become a "+3 more" badge on
their parent. That is what keeps views clean.

Controls, all optional:

- `extends: [requests, data]` composes other views into one picture: their
  relations, arrangements, and nodes join, so what they share is drawn once
  and connects them. A parent's `hide` or `collapse` carries over only where
  no other parent draws what it would remove; the view's own lists always
  apply.
- `hidden: true` makes the view a part: a building block other views
  `extends`, never a page of its own. Parts stay out of the picker, present
  mode, and whole-document exports until a reader turns on "Show parts".
  Build one part per concern (the identity edges, the billing edges, the
  base of a workload) and compose pages from parts. Name a part by what it
  carries, not where it is used.
- `include.nodes: [x]` shows a node without a relation; `include.subtree: [y]`
  shows everything inside y.
- `collapse: [data-tier]` draws a container as one box and retargets its
  relations to it. Use it for a high altitude view: in the interactive
  viewer a reader can still open any group where it stands, several side
  by side, or zoom into one. That never changes the file.
- `expand: [apps]` opens a container fully even when only one child is in the story.
- `detail: 1` shows one level below each participant.
- `hide: [x]` removes a node and its relations from this view only.
- `arrange:` per-container hints when the automatic choice is wrong:

```yaml
    arrange:
      - node: data-tier
        as: grid            # auto | flow | grid | row | column | mirror | ring | outline | matrix
        columns: 2
      - node: root          # the canvas itself
        direction: down
      - node: apps
        order: [web-app, orders-api]   # pin the first children; the rest follow
        gap: 80                        # the least space between children
```

`gap` is a floor. In a flow, grid, row, or column, the space between two
children grows to hold the arrows that cross it: a lane per arrow and room
for the widest label. Many arrows between two columns spread out on their
own; never raise `gap` to fix a crowded gutter.
