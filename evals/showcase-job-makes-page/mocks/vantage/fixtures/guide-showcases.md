### Showcases

A showcase is one page that shows off finished work to the engineers
on it and to the people who use the product or answer for it: what is
now possible, and how it helps them or the customer (VAN-3143). It is a
showcase, never a report: it shows no grade, proof, or cost, and links
to no item. It is one HTML file on the item, and the item holds one
verdict about it. Nobody decides when to make one: the hub works out
which done items are owed a page.

**Which items get one.** An item's pieces are its parts that are not
steps, and the items it names as proof.

- A done item with pieces gets a page about its direct pieces. A piece
  that has a page of its own is one line there, in product words.
- A single item is told in the page of the item above it, and gets none
  of its own.
- A loose single item (a piece of nothing, or a piece beside pieces
  that have pieces) gets a small page only when it holds a picture.
- Done is done: an item reported done on a person's word counts. Its
  page shows what is new; it never states a grade.

**The verdict.** The card's `showcase:` line says one of three things:
`due` (owed a page; the showcase job is fired for it where it is
installed), `made` (by the job or a person, its edition, its first
sentence, and its link), or `none` (with why). `showcase: due`,
`showcase: made`, and `showcase: none` find them in any query
(guide#queries). `made` holds every item with a page, also one a new
edition is due for.

**The list.** `showcases` is every showcase you may open, newest first
by the day its item was done; `showcases/<workspace>` is one
workspace's. A line is the day, the key, the title, the workspace (in
the list across workspaces), the newest release that carries its work,
the page's first sentence, and the page's link:

```
showcases in shop: 2, newest first
2026-11-20  SHOPR-7  Prices answer fast  shop v1.2.0  Prices now answer from a cache.  https://hub.example/api/v1/items/SHOPR-7/files/f9/view
2026-11-03  SHOPR-4  Orders print labels  Each order prints its own label.  https://hub.example/api/v1/items/SHOPR-4/files/f2/view
```

The page stays on its item; the list is drawn from the items and is
never a copy. People read the same list at `/showcases` and at a
workspace's Showcases page, and an item with a page opens it from its
own page.

**Giving one.** Attach the page, then give the verdict, in one call:

```json
{"actions": [
  {"item": "SW-12", "attach": {"file": "/abs/path/showcase.html"}},
  {"item": "SW-12", "showcase": {"file": "showcase.html", "sentence": "Prices now answer from a cache, in under a second."}}
]}
```

- `file` is an HTML file on the item, by its name or id. `sentence` is
  the page's first sentence, at most 240 characters: the lists show it
  and search finds it.
- `{"showcase": {"none": "No screen changed and nothing to show."}}`
  says the item gets no page, with why.
- `{"showcase": false}` takes the page away. Only a person does that,
  and no job puts one back.
- Over HTTP it is `POST /items/SW-12/showcase` with `file` and
  `sentence`, `none`, or `remove: true`.
- The item must be done (409 otherwise).

**A person's page comes first.** A job and a person fill the same slot.
A job never replaces a page a person made or a verdict a person gave,
and a page a person removed stays removed. A job's own page is replaced
by its next edition when a piece under the item finishes or a new
release carries its work. Undoing the job's run takes its page away as
the person's act.

**The page.** It opens at `/api/v1/items/<key>/files/<id>/view` under
the bundle policy: its styles and pictures are packed inside the file
as `data:` addresses, it runs no script, and it loads nothing. Write it
light, with no page color of its own, so it reads in a browser and
pastes into an email. A chart is a picture in the file, never a
script.
