## What each part does

| Part | |
|---|---|
| **Address** | A path such as `beacon/beacon-handbook`, a record such as `SHOP-2001`, or an item such as `BCN-10`. |
| **Outline** | `vantage_outline` lists what is there, with sizes. |
| **Find** | `vantage_find` answers lines that match. |
| **Read** | `vantage_read` opens one part, such as `BCN-10#done-when`. |
| **Patch** | `vantage_patch` changes one passage and leaves the rest. |
| **Write** | `vantage_write` saves a whole thing. |
| **Checkout and sync** | Copies a set of things into a folder and sends the changes back. |
| **help** | This guide. `vantage_find` with `in: help` searches it. |
| **guide** | The language for writing documents, and the rules for each kind of thing. |

## Limits

- A write says which version it read. When someone else changed the same lines, it is refused, never lost.

## Where it is

Any agent with the Vantage plugin or the hub's MCP server.

## Who can use it

Every agent, with the reach of its person.
