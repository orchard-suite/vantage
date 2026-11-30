### Gestures: the shape of the sentence

A view answers a question, and the answer has a shape. Say the sentence to
yourself and pick the gesture that matches it. These are the primitives;
combine them freely, one per container.

| The sentence sounds like | Gesture | What to write |
|---|---|---|
| "A goes to B goes to C" | flow | `as: flow` (the default when children have arrows) with `direction` |
| "these are the peers" | grid, row, column | `as: grid` with `columns`, or `row`, or `column` |
| "prod on one side, test on the other, the same shape" | mirror | `as: mirror` with `order: [prod, test]` and `divider: true`; the halves flow toward each other |
| "everything hangs off this one thing" | ring | `as: ring` with `center: hub`; the others sit around it |
| "first these, then those, then those" | tiers | `layers: [[a, b], [c], [d, e]]` on a flow; named children sit in the tier you say |
| "this folder has these, which have these" | outline | `as: outline`; children stack and indent; give the container `style: { frame: none }` |
| "every row is a category and every column is a stage" | matrix | `as: matrix` with `matrix: { rows: [tags], columns: [tags] }`; children land by their tags |
| "here is the catalogue" | inventory | `size: icon` on the children and `as: row` or `grid` on the parent |
| "these two belong together" | highlight | `highlights: [{ nodes: [a, b], label: Public }]` keeps them adjacent and frames them |
| "this is in both sets" | overlap | one highlight whose members live in two containers; the frame crosses the boundary |
| "it happens in this order" | path | `paths:` with numbered steps and a narrative (below) |
| "several small pictures make one argument" | page | a `kind: page` view with panels |

There is no diagram type. A network view might be a ring with a mirror
inside it and a path across it. A cost view might be a grid of cards with
values and one highlight. Pick the gesture the sentence wants, then look.
