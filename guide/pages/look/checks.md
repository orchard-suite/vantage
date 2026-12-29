![The editor, with its checks under the text](pictures/checks.webp)

## What each part does

| Part | |
|---|---|
| **Errors** | Things that must be fixed, such as an arrow to a box that does not exist. They stop a save. |
| **Warnings** | Things worth a look. They do not stop a save. |
| **Layout score** | Out of 100. It drops when arrows cross, labels collide, or lines run through boxes. |
| **Notes** | Say what lowers the score and what to try. |

## Raise a low score

Split one crowded view into two that each answer one question. That helps more than moving boxes.

## Where it is

The editor's preview, and the **More** menu of a document.

## Who can use it

Anyone who can view the document sees its score.

## For agents

An agent checks with `vantage_validate` and looks at the picture with `vantage_render` before it says it is done.
