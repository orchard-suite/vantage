### Doc: a page of prose

A doc view is a page a person reads: a guide, a runbook, a specification.
It is Markdown in a file beside the document, and it sits in the picker
with the pictures. A page never copies the model. It points at it, so a
renamed box renames itself in every page, and a box or view that goes away
is an error the checker reports, the way a relation to an unknown node is.

```yaml
  - id: how-an-order-works
    kind: doc
    title: How an Order Works
    group: Guides
    question: What happens between a shopper pressing Buy and the money moving?
    file: pages/how-an-order-works.md   # a path relative to the document; or `text:` for a short page
    beside: map>requests                # optional: the picture kept beside the prose, here a view of the document `map`
```

In the Markdown:

| Write | To |
|---|---|
| `[[orders-api]]` | name a box; it shows the box's name, its description on hover, and opens the picture that draws it |
| `[[orders-api\|the API]]` or `[the API](node:orders-api)` | name a box in your own words |
| `![How a purchase flows](view:requests)` | embed a view's picture as a figure |
| `![The sign-in screen](assets/sign-in.png)` | embed a picture attached to the document, by its path inside the document folder (`./assets/sign-in.png` works too) |
| `![The status page](https://example.com/status.png)` | embed a picture from the web |
| `[the request picture](view:requests)` | link a view |
| `[the API on the request picture](view:requests/orders-api)` | link a view with a box selected |
| `[rule R-0019](view:rules#R-0019)` | link a heading of any page |
| `[above](#arrive)` | link a heading of this page |
| `## The shopper arrives {#arrive}` | give a heading its anchor; without one it takes a slug of its words |
| `[[decision:SHOP-2001]]` or `[why](decision:SHOP-2001)` | cite a decision record; on a hub it links to the record |
| `[[term:Cost Plus]]`, `[[term:cost-plus\|our price]]`, or `[our price](term:cost-plus)` | name a glossary term; on a hub it links the nearest definition, shown on hover (see Glossary) |
| `SW-12` or `SHOP-2001`, written bare | on a hub, a key that names an item or a record the reader may open links to it; any other key, and anything in code or already a link, stays as written |
| `[[map>orders-api]]`, `[words](view:map>requests)`, `![caption](view:map>requests)` | name a box, link a view or heading, or embed a view of another document of the same workspace: its slug, then `>`, then what you would write in that document |
| `::: restricted` on a line of its own, then the words, then `:::` on a line of its own | mark a restricted block: the page draws it as a marked block, and the open copy its person makes of a document in their restricted area leaves it out. A block nobody closes runs to the end of the page |
