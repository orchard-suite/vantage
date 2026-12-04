## How a payment flows {#flow}

A customer pays through [[payments>checkout-api]], which charges [[payments>card-processor]].

## Where it runs {#where}

The API runs in eastus2 on the 10.40.0.0/16 network.

## How big the database is {#size}

The database is a GP_Gen5_4 with 35 days of backups.

## When a charge fails {#fails}

Look at [[payments>retry-queue]] and [[payments>fraud-service]].

## Escalation {#escalation}

Page the payments lead.
