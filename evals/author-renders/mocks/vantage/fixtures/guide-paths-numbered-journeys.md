### Paths: numbered journeys

A path is a sequence of arrows with a number on each and a sentence for
each. The numbers go on the picture; the sentences go under it. A path can
name arrows the view already has, or add them.

```yaml
    paths:
      - title: A redirect from the legacy host
        color: blue                  # optional; each path gets its own
        steps:
          - { from: user, to: browser, text: The user opens the old address. }
          - { from: browser, to: dns, text: DNS resolves both hosts to Front Door. }
          - { from: dns, to: front-door, id: 3a, text: The rules engine matches the legacy host. }
          - { from: front-door, to: browser, id: 3b, text: It answers 301 to the new host. }
    narrative: true                  # default when paths exist
    legend: true                     # default: a legend of line styles appears when the view mixes them
```

Use `id` for branch steps (`4a`, `4b`). A first path that comes back to
where it started, through four or more top-level boxes, is drawn as a loop:
the box it passes through clearly most often sits in the middle, and the
rest go round it in path order. Give the canvas an `arrange` to keep a
layout of your own; `legend: false` turns the automatic legend off. The
legend sets its items in as many columns as fit the view, one under another
in a narrow one, and the canvas widens to hold it. Two paths on one view get two
colors and two narratives: the happy path and the failure path, or the
first request and the cached one.
