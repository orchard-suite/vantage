---
record: VAN-5026
id: adr:01M9276GMK7040PWBRMKZFYENR
url: https://hub.example.com/w/vantage/decisions/VAN-5026
title: The hub's pages are one React app on Orrery's stack, so Sprout's dock stays open across pages
status: accepted
category: 5
decided: 2026-12-04
updated: 2026-12-06
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-05T04:25:34.087Z
related:
  - VAN-5021
  - VAN-5025
  - VAN-5019
  - VAN-5002
  - ORC-0063
  - VAN-0002
governs:
  - vantage/vantage box pages
  - vantage/vantage box viewer
---

## Context

Sprout (VAN-5025) needs a dock that stays open while a person moves from page to page (VAN-5021). Today every hub page is a full page load: Hono writes the HTML, and about 56 page scripts, each an inline block that binds its listeners once, wire it up. A dock cannot survive a full load.

Sprout also reaches into every page: a selection toolbar, a ghost line in an empty field, a mark on a row, a drop target, and a change drawn on the page with Undo. With hand-wired page scripts, each of those is wired again on each page.

The chat interface Sprout must match is T3 Code's. Its code is MIT. Its chat parts are React components, tied to its own server protocol and to the rest of its app: the files that draw the chat import about 1,550 files and 395,000 lines, most of T3's web app and three shared packages. The server behind them answers 268 calls and is built for one person on one machine. Orrery, the suite's other large console, is a React 19 single-page app: Vite, Tailwind 4, TanStack Query, on Hono.

## Decision

1. **The hub's signed-in pages are one React single-page app on Orrery's stack:** React 19, Vite, Tailwind 4, TanStack Query, with client routing. The frame (rail, Spaces panel, top bar, palette, create) is mounted once and never reloads between pages.
2. **The server answers JSON.** Each page's server-side data becomes a route under the hub's API, and every page reads it through TanStack Query. The live streams (`/api/me/events`, a document's events) feed the same cache.
3. **Every page moves in one pass.** No page stays server-rendered beside the app, except those a person reaches without the frame: sign-in, guest links, embeds, exports, and error pages.
4. **The diagram reader stays its own bundle** and mounts inside a React component. It gains a teardown, so leaving a document closes its streams and listeners.
5. **Tokens keep one home.** Tailwind's theme reads the CSS variables `packages/render/src/tokens.ts` writes; no color, radius, or size is set in a class list that `tokens.ts` or `style.ts` does not name.
6. **Sprout's chat is T3 Code's chat, rewritten in this app and held to a feature list.** The same controls and the same behaviour, written for this app, the hub's protocol, and Vantage's tokens. T3's source is the specification: its tests are ported as this chat's tests, and its pure logic is ported as it stands where it leans on nothing of T3's own stack. The feature list names every feature of T3's chat, the upstream files that are its evidence, and each skip with its reason. A file here names the feature it builds, or the upstream file it ports, and the upstream commit it matched. `bun run t3-sync` reports parity by feature and every upstream change to a feature since that commit, to be judged: a feature to build, a fix that applies, or not ours. T3's name and marks are not used. Its MIT notice ships with the bundle. The controls take their behaviour (focus, placement, dismissal, keys) from Base UI, the headless library T3's controls are built on, and join their class lists with class-variance-authority and tailwind-merge. These three join the stack of point 1, for the chat's controls; their look still comes only from the tokens of point 5. An answer's formatted text is read by markdown-it, handed to React through the hast tools (hast-util-to-jsx-runtime, hast-util-to-html, html-url-attributes, property-information), and its code is colored by Shiki, whose grammars load one at a time as an answer names a language. These join the stack too, for the chat's formatted text. T3 reads Markdown with a parser compiled to WebAssembly, which the hub's content security policy does not run (its `script-src` allows no WebAssembly); this chat keeps T3's renderer, streaming, and copy as they stand and puts markdown-it under them, so that policy stays as strict as it is. HTML written in an answer is shown as text and never run, a picture, a video, or a sound from another site is not loaded and stands as a link, and a link that would run a script is only words. A step Sprout took reads in the hub's own words. A hub tool is a sentence about the thing it touched ("Read shop/till"), and counts as a read, a search, or a change by the catalog's list of tools that only read. A tool from another server reads as that server's name and its own, and counts as an integration used. T3's own tool sentences, its command labels, and its guesses from a tool's name are not ported: every tool here is named by its server, which those rules never read. The label of a step at work shines a few passes and then rests, since nothing on a hub page moves without end, and an opened group of steps is a plain pane that scrolls. The conversation is a plain pane that scrolls too, so a message just sent is held near the top by room after the last row, measured again on every draw. That room cannot go wrong the way T3's list could, so the message keeps its place through the turn's thoughts and tool calls, where T3 lets it go, until what follows fills the view. The page takes no resize messages from a frame, has no side pane, and opens no list of its own. The conversation is a named region and not a live one: a screen reader hears a turn from two quiet lines beside it. All three levels of reading aloud are built, and the chat reads how the turn stands, T3's own default, until a person can choose their level (VANR-355). The mark of a reader's last visit belongs to the conversation list, which shows what is unread. A mermaid block is drawn by pele, as in T3, and its picture passes through DOMPurify before it reaches the page; both join the stack, for diagrams. pele has no dependencies, runs no WebAssembly and no eval, and loads one part per kind of diagram, so the content security policy stays as strict as it is. Vantage's own importer reads four kinds of mermaid and an answer may hold any, so it is not what draws them. A diagram's colors are the tokens. A formula, in an answer or in a diagram's label, is set by KaTeX, which T3 already uses for a diagram's labels; it joins the stack, for math, and its styles and fonts are served by the hub and load with the first formula. T3 sets the formulas of an answer with a second typesetter compiled to WebAssembly, which the policy does not run, so KaTeX sets those too and the policy stays as strict as it is. T3's rules for what is a formula and what is money, a shell variable, or a citation in square brackets are ported onto markdown-it, with one change: a line that only looks like the start of a formula does not split its paragraph. What KaTeX draws passes through DOMPurify, and no formula writes a link, loads a picture, or sets an attribute. Math is a switch on the reader, as in T3, where a person can turn it off; here it is on for every answer until the chat has settings. Where a formula sits in the source, which T3 keeps for its editor, is not recorded. Opening a diagram or a picture large belongs to the images work (VANR-320). A table copied as a picture is drawn on the page's own thread, and T3's test of that picture needs a real browser, so it is checked in one and not ported. A picture, a video, or a sound draws in place only from the hub's own address, or from an address that carries the picture itself; T3's workspace files have no like here, and the hub's files stand in their place. Because an answer can then make a browser ask the hub for any address with no click, signing in and signing out answer only a person who opens them, never an address loaded as a picture, a video, a sound, or by a script. T3's menu on a picture (copy, download, open) and its image viewer are outside the feature list and are not built.

### The platform's questions

- Who uses it: every person on a hub, in the browser. Agents keep their tools; this changes none of them (VAN-5002).
- What is already here: the hub's API routes, its streams, its tokens, and Orrery's stack. Each is reused.
- Authority: unchanged. Every JSON route passes the same gate the pages did.
- What bounds a mistake: the gate on the server, never the client.
- How it gets there: the repository's landing; one release moves every page.
- How it is proven: component tests beside each page, and the routes' tests on the server.
- How we know it is healthy: browser telemetry for route changes, errors, and web vitals, as the hub's pages send today.
- Cost: one rewrite of the pages; no new running service.
- Size: unchanged.
- Where it is recorded: here, and the roadmap item it names.
- How it ends: the app is one bundle the hub serves; it is replaced the way it came in.

### What this means for the code

- `packages/hub/src/web/`: page templates and their scripts give way to JSON routes and a new web app package.
- `packages/viewer`: a teardown for the reader.
- `scripts/one-home.test.ts` covers the app's styles.
- Work: VANR-52 waits on the item that moves the pages.

## Consequences

### Benefits

- Sprout's dock, and anything else that must live across pages, stays open.
- One component model for every Sprout touchpoint, written once and used on every page.
- The suite's two consoles share one stack, so people and agents learn it once.
- The chat runs on this app's own stack and the hub's protocol, with no second state library, no second server, and no exception to the repository's rules.
- T3 Code's tests and pure logic carry its behaviour over, so parity is proven by what the chat does.

### Costs

- About 24,000 lines of page code are rewritten, and their HTML tests become component and route tests.
- A first visit loads the app before it shows a page.
- Two ways to render stay: the app, and the few server pages for guests, embeds, and sign-in.
- The chat is the same in controls and behaviour, never in code. The fine behaviour (scroll that holds while text streams, the composer's editing rules, the keys) is earned again here.
- Keeping the chat in step with T3 Code is standing work: each upstream change to a feature is read and judged, and the ones that apply are written again here.

## Alternatives considered

### Soft navigation over the server pages

Keep the pages, swap only the content region, and teach each page script to mount and unmount. Rejected: cheaper now, but every Sprout touchpoint is wired by hand on every page, the sprawl this record exists to stop.

### React for Sprout only

Soft navigation for the pages and a React island for the dock. Rejected: two interface stacks in one hub, and the page touchpoints stay hand-wired.

### The page in an iframe under a lasting shell

Rejected: selection, drag and drop, keys, and the address all cross a frame boundary.

### Copy T3 Code's web app

Rejected as a whole app: it is an agent workbench with its own server, and the hub needs only its chat. The chat is rewritten, as point 6 says.

### Copy the chat's files as they stand, and have the hub speak T3's protocol

Rejected: the chat does not come apart from the app. Its files import most of T3's web app, so the copy is nearly the whole app or a copy cut by hand in every file. The hub would also answer T3's 268 server calls, a contract that changes every week with no promise to hold.

### Port the chat file by file, with T3's protocol swapped for the hub's

Rejected: it was this record's first point 6. Nearly every file is changed by hand, so every upstream change to it is a merge by hand, at about 260 commits a week.

### Run T3 Code's own server and web app behind the hub

Rejected: its server knows one person, so the hub would run one server for each person, and the chat would be a second app inside the hub's page.
