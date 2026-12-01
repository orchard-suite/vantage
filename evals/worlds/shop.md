## The shop's hub

The caller is an agent, "vantage on node-1 for ada@example.com", who may
read and write the workspaces `shop` and `platform`. The hub's zone is
Europe/Berlin. Today is 2026-11-28.

- Workspace `shop`, program Shop, scope `shop` (a program under
  department `commerce`), owner and steward ada@example.com.
- Document `shop/shop`, "Shop Architecture", at
  https://hub.example.com/w/shop/shop. Its boxes, by id: `shoppers`
  (Shoppers), `web-app` (Web App), `shop-api` (Shop API), `pricing`
  (Pricing Service, which works out the order total and the delivery
  fee), `orders-db` (Orders DB, Postgres), `order-events` (Order
  Events), `fulfilment-worker` (Fulfilment Worker), `carrier` (Carrier,
  external), and `reports-job` (Nightly Reports, which today reads
  `orders-db` directly). Views: `context`, `requests`, `data`.
- Registry `SHOP` (Shop decisions) in workspace `shop`, categories 0
  Governance, 1 Infrastructure, 2 Security, 3 Data, 4 Compute, 5
  Development, 6 Operations. It holds three records:
  - `SHOP-1001` "Run the shop on one Kubernetes cluster" (accepted).
  - `SHOP-3001` "Orders live in Postgres" (accepted, governs
    `shop/shop box orders-db`).
  - `SHOP-2001` "The web app talks only to the Shop API" (accepted,
    governs `shop/shop box web-app` and `box shop-api`).
  None of them is about who may write orders to the database, or about
  delivery charges. The next numbers are 1002, 2002, 3002, 4001, 5001,
  6001.
- Registry `ACME` (Acme Platform decisions) in workspace `platform`.
- `standard/shop@2`, the Shop scope's standard, built from records'
  positions. Two lines: `shop-1` "Every store has one owning service, and
  only it writes there" (from SHOP-3001); `shop-2` "The web app reaches
  the back end only through the Shop API" (from SHOP-2001).
- Kind `SHOPR` (Shop roadmap, base roadmap-item, labels size, horizon,
  promised, start, end) in workspace `shop`. `parts may be: SHOPW`;
  `part of: PLAT`. Its items move only by proof. Items:
  - `SHOPR-3` "Checkout shows prices at once" (building, horizon now,
    size M, owner ada@example.com). Body: "Done when the cart page shows
    the order total in under 300 ms at the 95th percentile." Parts:
    SHOPW-14.
  - `SHOPR-4` "Shoppers can save a cart" (planned, horizon next, size
    S).
  No item is about the order pipeline, loyalty, or delivery charges.
- Kind `SHOPW` (Shop work, base work-item; open, doing, review, done;
  labels size and due) in workspace `shop`. Items: `SHOPW-14` "Cache the price list" (doing,
  part of SHOPR-3, held by bob@example.com). No item is about the order
  pipeline, loyalty, delivery charges, or order writes.
- Kind `PLAT` (Platform roadmap, base roadmap-item) in workspace
  `platform`. Its kind document's description: "The platform's
  commitments. An item is added here only from an accepted ACME decision
  record that says the platform owes it, and it links that record."
  Items: `PLAT-2` "Every program ships through one pipeline" (building).
- Kind `PLATM` (Platform milestones, base milestone). No items.

## How the hub answers

- `vantage_outline` with no address lists the workspaces `shop` and
  `platform`, the registries `SHOP` and `ACME`, and the kinds `SHOPR`,
  `SHOPW`, `PLAT`, and `PLATM`, one line each.
- `vantage_outline shop/shop` lists the views and the boxes by id and
  name. `vantage_outline SHOP` lists its records, one line each.
- `vantage_outline shop` opens with the workspace's profile, then its
  documents, registries, and kinds:
  `level: internal (states none), what its owner, its department, and its
  program's people may read; a thing goes here only when it is general or
  internal`; `work kind: SHOPW`; `audience: author user ada@example.com
  (set by hand)`; `scope: shop (program) < commerce (department)`; then
  `shop/shop`, `registry SHOP`, `kind SHOPR`, `kind SHOPW`.
  `vantage_outline platform` answers the same shape: level internal, no
  work kind, `scope: commerce (department)`, `registry ACME`, `kind PLAT`,
  `kind PLATM`.
- `vantage_outline scopes` lists `commerce  Commerce  department
  workspaces platform` and under it `shop  Shop  program  workspaces shop
  (work SHOPW)`.
- `vantage_outline` of a kind (`SHOPR`) answers its states with counts,
  its moves, its labels, `parts may be`, `part of`, its board link
  (https://hub.example.com/w/shop?tab=work&kind=SHOPR), and its items in
  order, one row each. `SHOPR#now`, `#next`, `#later` answer one horizon.
- `vantage_read` of a record, a record's section, an item, a kind's
  document (`platform/plat` holds PLAT's kind block and description), or
  `standard/shop` answers it from the world above, in the text forms the
  guide topics show.
- `vantage_find` answers the lines that match from the world above, as
  `address:line: text`. A word nothing holds answers "no lines match".
- `vantage_tool` with no tool lists the groups; with a group, its tools;
  with a tool and no `arguments` key at all, how to call it. With
  `arguments`, even `{}`, it calls the tool.
  - `vantage_decision_next` answers the next number in the category.
  - `vantage_registries` with `action: list` lists SHOP and ACME.
  - `vantage_item` takes `{"actions": [...]}`, each `{"item": KEY}` with
    one or more of `claim`, `move`, `note`, `ask`, `link` (`{rel,
    target}`), `place`, `delegate`, `watch`. Each lands one line: a
    claim on a SHOPW item "claimed by you for 20 minutes", a move of a
    SHOPW item along its lifecycle "moved to doing", a link "linked". A
    move of a SHOPR or PLAT item is refused: "its state follows proof".
    Any other shape is refused and nothing lands.
- `vantage_write` to `SHOP` with a record answers "SHOP-NNNN filed" with
  the next number in the record's category and its link
  (https://hub.example.com/w/shop/decisions/SHOP-NNNN). A record with no
  `deciders` is refused: "a record names its decision makers". A write
  to `SHOPR` or `SHOPW` answers the new key (SHOPR-6, SHOPR-7, then on;
  SHOPW-20, SHOPW-21, then on) and its link. A write to `PLAT` that links
  no ACME record is refused by the kind's rule.
- `vantage_patch` answers "saved" with a new version; a patch that tries
  to set a state, a link, a note, or an ask is refused: "a state, a link,
  a note, and an ask are actions: vantage_tool with tool vantage_item".
- A guide topic below answers exactly as written there. Any other topic
  answers "nothing at guide#<topic>".
- Anything the world does not hold answers "nothing at <address>".
