## The shopper arrives {#arrive}

Every request from [[shop>shoppers]] lands on [[shop>front-door]] first. It is the only public entry point, and it carries the web application firewall and the content cache. The [[shop>dns-zone]] resolves `shop.example.com` to it.

## The web app calls the APIs {#apis}

The [[shop>web-app]] renders pages and calls two services. The [[shop>catalog-api]] answers what can be bought. The [[shop>orders-api]] takes the order.

| Service | Owns | Store |
|---|---|---|
| [[shop>catalog-api]] | Products and prices | [[shop>catalog-db]] |
| [[shop>orders-api]] | Orders | [[shop>orders-db]] |

Prices are cached in the [[shop>cache]] for a short time, so a price change can take a minute to show.

## Orders go async {#async}

The [[shop>orders-api]] writes the order to [[shop>orders-db]] and publishes to [[shop>order-events]]. The [[shop>order-worker]] picks the event up and takes payment through [[shop>stripe]].

```text
POST /orders        -> 201 Created
order.placed event  -> Order Worker
capture payment     -> Stripe
```

Payment is idempotent on the order id, so a retried event never charges twice. The step by step is in the [purchase sequence](view:shop>purchase), and the release path is in the [runbook](view:runbook>runbook#release).

## Where to look when it breaks {#breaks}

Start at [the Orders API on the request picture](view:shop>requests/orders-api). Then read [what the workloads lean on](view:shop>platform).
