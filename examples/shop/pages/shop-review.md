## The Shop in Five Minutes {#cover}

How a purchase moves, what it runs on, and what we change next quarter.

## The shop at a glance {#glance}

layout: drawn

![Four services carry every order](slides/glance.html)

Notes: The one picture to remember. Each service is one step of an order.

## Why it matters {#why}

Every order touches four services and two stores. When one slows down, shoppers notice first.

## Who uses it {#who}

![Who uses the shop](view:shop>context)

Notes: Shoppers buy through the web app. The ops team runs it, and GitHub deploys every change.

## The numbers {#numbers}

```stats
- value: 4
  label: services an order passes through
- value: 2
  label: stores that hold an order
- value: 99.9
  unit: "%"
  label: of orders paid on the first try
```

## Orders this week {#week}

```chart
type: bars
data: orders
x: day
y: orders
```

## The week in numbers {#week-numbers}

```stats
data: orders
items:
  - { name: orders, title: orders this week, of: sum, column: orders }
  - { name: busiest, title: on the busiest day, of: max, column: orders }
  - { name: paid, title: paid on the first try, of: avg, column: paid }
```

## How an order moves {#order}

- A shopper presses Buy on the [[shop>web-app]].
- The [[shop>orders-api]] writes the order and publishes an event.
- The [[shop>order-worker]] takes payment through [[shop>stripe]] later.
  - A failed payment retries three times, then asks the shopper.
- The shopper gets a receipt by mail.

> Payment never makes the shopper wait.

## What runs where {#tiers}

### The edge

[[shop>front-door]] takes every request and sends it to the right app.

### The apps

The [[shop>web-app]], the [[shop>orders-api]], and the [[shop>catalog-api]] run as containers.

### The data

Each API owns its own store. Nothing reads another API's tables.

## The request path {#requests}

layout: view

The path a purchase takes, from the edge to the stores.

![The request path](view:shop>requests)

## Changes next quarter {#next}

| Change | Why | When |
|---|---|---|
| Move the cache to its own tier | It is shared by both APIs today | April |
| Retry payments from the worker | Fewer shoppers see a failure | May |
| Split the catalog store | Reads crowd the writes | June |

## What we said {#quote}

> Every order should feel instant to the shopper, even when the payment takes a minute.

The shop's first design note

## Questions {#questions}
