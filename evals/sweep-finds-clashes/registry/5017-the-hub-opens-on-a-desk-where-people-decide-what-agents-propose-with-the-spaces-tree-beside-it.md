---
record: VAN-5017
id: adr:01M8S2FNE1FXGM3CR4N66BRQNX
url: https://hub.example.com/w/vantage/decisions/VAN-5017
title: The hub opens on a Desk where people decide what agents propose, with the Spaces tree beside it
status: accepted
category: 5
decided: 2026-12-01
updated: 2026-12-04
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-01T15:10:01.149Z
related:
  - VAN-3060
  - VAN-0004
  - VAN-0002
  - VAN-3028
  - VAN-3024
  - VAN-3010
  - VAN-0005
  - VAN-3045
  - VAN-5002
amends:
  - VAN-5010
governs:
  - vantage/vantage box pages
  - vantage/vantage box viewer
amended_by:
  - VAN-3101
  - VAN-3126
  - VAN-5018
  - VAN-5019
  - VAN-5020
  - VAN-5024
  - VAN-5034
  - VAN-5039
---

## Context

Many people will move to Vantage from Jira, Confluence, Miro, and other tools. They need to feel at home. The hub also has to fit how work runs now: agents do most of the writing (VAN-0002), and people decide, steer, and check.

An audit of the hub on Dec 1 found it draws one graph of things (VAN-0004) as a dozen separate apps. Inbox and My work show the same groups. Mentions appears three times. There are two document libraries and two kinds of star. Records, items, and documents each have their own list and detail layout. The document viewer has its own shell without the sidebar or Cmd K. Cmd K is a search form. Nothing a person sets on a list is remembered. Agents show only as a face and a dot: no agent page, no presence, no filter.

Jira, Confluence, Miro, Linear, and current agent tools were studied. Three concepts were built as working prototypes on the hub's real data, each scanned for defects at six widths in light and dark: Spaces (Jira and Confluence's map in Linear's skin), the Desk (people decide what agents propose), and Atlas (the organization as a map toned by health). The owner chose the Desk, borrowing one element from Spaces: its tree of spaces as a sidebar.

## Decision

- **Home is the Desk.** Three parts. A queue of what waits on the reader, sorted by what they must do: Decide, Approve, Answer, Check. A review stage that draws the selected proposal on the thing it changes: a board with the moved and new cards, a record with the line it adds, a diagram with the boxes it adds. The reader approves all or the parts they tick, sends it back with a note, or asks, each one key. A Floor of every agent at work: what it holds, its step, its time and spend, with Steer and Stop. Approval is a state with a queue, never a chat turn (VAN-3028); a person's own ask on a thing they may write applies at once with Undo (VAN-5019).
- **The Spaces panel sits beside the rail.** It shows one space, and the flat list below opens from the rail (VAN-5018). A narrow rail holds Desk, Floor, the reader's starred spaces as tiles, and Search (VAN-5018, VAN-5020). The panel shows, in order: the reader's own space, with their photo; Starred; the organization's heading, which opens the organization's own space, with every space owned by the whole estate under it; then one heading per scope that owns a team space, A to Z, whatever the scope's kind. The heading is that team space: a click opens its Room. The scope's program spaces follow under it, A to Z. A scope is listed only when the reader sees a space it owns; a scope with no team space gets a heading that opens nothing. Scopes never nest in the panel and headings never fold: three clicks to reach a daily space was too many. Inheritance and governance still follow the scope tree, and the Standard page says what a space inherits from. Only the space the reader is in shows its pages: Room; Boards, one per kind of work, each named without the space's own name and folded unless the page is one of them; Records; Standard; and Docs, the space's tree of docs (VAN-5020). Each person may hide any space; hidden spaces wait under "Show hidden" at the panel's foot, and search, the palette, and links still find them. A mirror the reader holds nothing in starts hidden, and the reader's own choice wins. A name takes one line, with the whole name on hover. The panel folds away and the hub remembers it per person.
- **A space opens on its Room**, grouped by who holds what: one row per person and per agent, then what is next, what was decided, and its docs. Boards by state stay one switch away, as VAN-3060 says.
- **Agents are members.** An agent has a page with what it holds, its runs, spend, and delegations. Agents show in presence, as filter values, and in activity. Every activity line says who wrote it: a person, an agent, or proof. Field changes read old to new.
- **A standard says who set each line.** A line that reaches a scope through a topic it handed out stands in its own section, named for the topic and the space that holds it, and reads "Set by" that space, never "From" the scope that handed the topic. On the setting space's own standard, such a line says how far it reaches.
- **An item's page opens on the reader's move.** When an item waits on the reader, one card above everything else says in plain words what it needs, lists what is left (its unmet done-when lines and what its run left), and holds every act that answers it: try again, try again with a note, mark done where the reader may, and withdraw. Under it, activity reads newest first below one box to write a note. An agent's run folds into one row with its outcome, time, spend, and peak, its steps behind it; its claim, start, and stop lines fold with it. A run shows as working only while it works. The page names the reader as you.
- **One object grammar.** Every thing has a mark, a key chip that is a link (VAN-0005), a hover card, a peek that opens beside the list, and a page with one layout.
- **One list engine** draws items, records, documents, standards, and runs, with one Display popover. A person's display is theirs by default; an author may set the default for everyone.
- **Cmd K is a palette** with live results across every kind and commands. C creates any form, title first, with "Hand to an agent".
- **The viewer joins the shell.** Documents open inside it, with the canvas under floating islands.
- **On a phone** the Desk is one review card at a time, and the bottom bar holds Desk, Floor, Spaces, Search, and Create.

VAN-5010 still holds for one shell, one look, keys in monospace, and the ring and seal marks. Its home and space landing lines change as above.

### What this means for the code

- `packages/hub/src/web/`: the rail and Spaces panel in `frame.ts`; the Desk replaces the Inbox and My work pages; the Room replaces the program overview; one list and one peek for every kind; agent pages; the palette.
- `packages/viewer/src/`: the document page inside the shell.
- Mockups of every surface come before code changes.
- Work: VANR-175.

## Consequences

### Benefits

- The first screen answers what waits on the reader, with the first proposal already open.
- An agent's proposal is judged on the thing it changes, so a person sees the effect before they approve.
- People from Jira and Confluence get a tree of spaces, keys, breadcrumbs, and boards by state.
- One grammar and one list engine replace about a dozen separate layouts, so a new kind of thing needs no new page design.

### Costs

- The Inbox, My work, Mentions, and the program overview pages are rebuilt, not restyled.
- Drawing each kind of proposal on its artifact needs a diff view per form: board, record, diagram, page.
- The Floor needs live run data on every page, which adds load to the live stream.
- People who used the Inbox learn a new home.

## Alternatives considered

### Spaces: Jira and Confluence's map in Linear's skin

The easiest move for people who migrate. It looked like any other dashboard, and agents were only assignees. Its tree is kept as the Spaces panel.

### Atlas: the organization as a map

The best answer to where a program stands, and the only one that showed which scopes a record binds before it is accepted. A map is a weekly view, and people open the hub daily to act. It needs a list fallback at the size of the work estate.

### Keep the Inbox home and restyle it

The audit's problems are structural: overlapping pages, separate layouts per kind, a separate viewer, and agents with no place. A restyle leaves every one of them.
