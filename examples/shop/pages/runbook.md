This page is for the [[shop>ops-team]]. It says what runs, what it leans on, and how a change reaches production.

## What runs {#what-runs}

![The whole shop on one picture](view:shop>end-to-end)

The application tier holds the [[shop>web-app]], the [[shop>orders-api]], the [[shop>catalog-api]], and the [[shop>order-worker]]. Secrets come from [[shop>key-vault]]. Telemetry goes to [[shop>app-insights]].

## Releasing {#release}

A push to main runs the tests. A green run builds an image and pushes it to the [[shop>container-registry]]. The cluster then syncs to it.

![From a push to live](view:shop>release)

1. Push to main.
2. Wait for the tests.
3. Watch the sync finish.

> A red test run stops the release. Fix forward; never skip the gate.

## Payment outage {#payment-outage}

When [[shop>stripe]] is down, orders are still accepted and wait on [[shop>order-events]]. The [[shop>order-worker]] retries them. See [orders go async](view:how-an-order-works>how-an-order-works#async).
