### Sequence view

```yaml
  - id: purchase
    kind: sequence
    title: Purchase
    participants: [shoppers, web-app, orders-api]   # optional explicit order
    steps:
      - from: shoppers
        to: web-app
        label: submit cart
        steps:                       # nested steps happen during this call
          - from: web-app
            to: orders-api
            label: POST /orders
            reply: 201 Created       # return arrow after the nested steps
        reply: confirmation page
      - loop: until settled          # alt | opt | loop | par
        steps:
          - from: order-worker
            to: stripe
            label: capture payment
      - alt: card accepted
        steps: [...]
        else: [...]
      - note: Payment is idempotent on order id.
        over: [order-worker, stripe]
      - { from: orders-api, to: order-worker, label: spawn, create: true }   # the worker's box appears here
      - { destroy: order-worker }                                           # its lifeline ends with a cross
```
