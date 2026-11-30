## Quality loop

After every change to a view, validate and render. A change to a fact or
a sentence needs neither: the write itself checks it. The result carries a score and
notes per view: crossings, arrows through boxes, label overlaps, extreme
aspect ratio, boxes without arrows, and what a reader trips on: labels away
from their line or as near another, labels on a frame or cut by a line,
lines running a few pixels apart or on top of each other, lines along a
border, short kinks, arrowheads that touch, badges on labels, cut-off text,
lines through a container's title, and long detours.
Read the notes and act on them:

- Many crossings: split the view into two questions, or pin an `order`.
- Arrows through boxes: collapse a container, or move the relation to a view
  where its endpoints are closer.
- Extreme aspect ratio: `direction: down`, or collapse the widest container.
- Unconnected boxes: remove them from the view or give them a relation.
- Never delete content to improve a score. Report the real number instead.
- A page that names a box, a view, or a heading that does not exist is an
  error. Fix the name or remove the reference.

When a view looks mechanical, ask the engine for alternatives. `explore`
lays the same view out several ways (other direction, the biggest container
as grid, mirror, ring, or collapsed) and returns one picture with every
candidate captioned and scored, plus the hints to paste for each. Choose by
eye, paste the hints, render again.

Always look at the rendered picture before you are done. The metrics catch
structure; only the picture catches the story.
