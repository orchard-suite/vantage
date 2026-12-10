---
record: VAN-2021
id: adr:01M8VNP88M2N933CJQW9WKFRNK
url: https://hub.example.com/w/vantage/decisions/VAN-2021
title: The released plugin signs in through the hub, and a set token rides its own header
status: accepted
category: 2
decided: 2026-12-02
updated: 2026-12-02
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-02T15:24:08.845Z
---

## Context

The released Claude Code plugin connects to a hosted hub's `/mcp`. It sent the person's token as a static `Authorization: Bearer ${user_config.hub_token}` header. The setting is optional, so a person who never set it sent `Bearer ` with nothing after it. The hub answered 401, and Claude Code would not sign them in: it turns its own OAuth sign-in off whenever a static Authorization header is set, even an empty one. The person was stuck.

The hub already is the authorization server for its own `/mcp`: resource metadata, client registration, PKCE, and a 401 that names the metadata. Only the plugin stood in the way.

Claude Code also keeps the plugin's settings and every token-named environment variable (`*_TOKEN`, `*_KEY`, `*_SECRET`, `*_PASSWORD`) out of a headers helper's environment. So the helper cannot see `VANTAGE_HUB_TOKEN` or `hub_token`. Static headers do expand both, and `${VAR:-${user_config.key}}` falls back from one to the other.

## Decision

The plugin sends no static Authorization header. With no token, Claude Code signs the person in through the hub: `/mcp`, Authenticate, a browser, then connected. That is the default way in.

A token is optional and still wins:

- `VANTAGE_HUB_TOKEN`, else the `hub_token` setting, goes in the static header `x-vantage-token: ${VANTAGE_HUB_TOKEN:-${user_config.hub_token}}`.
- The headers helper sends the token `vantage login` saved, as Authorization, only when the saved link names this server's hub.
- The hub tries `x-vantage-token` first, then Authorization. A token the person set wins. One the hub refuses still lets Claude Code's own sign-in through, because the hub answers 401 and the client's OAuth token arrives in Authorization.

## Consequences

### Benefits

- A person who installs the plugin with no token signs in with a browser and is connected. No token to make, copy, or paste.
- `VANTAGE_HUB_TOKEN` works again in the released plugin; before, Claude Code hid it from the helper.
- A saved login for another hub is never sent to this one.

### Costs

- The hub reads a second token header, `x-vantage-token`, on every surface.
- A saved login the hub refuses still stops with an error rather than a sign-in: Claude Code gives no fallback after a helper's Authorization fails.
- The order leans on Claude Code's expansion of `${VAR:-${user_config.key}}` in static headers.

## Alternatives considered

### Keep the static Authorization header

Any static Authorization, empty or not, turns Claude Code's sign-in off. That is the bug.

### Pass the setting to the helper

Claude Code never substitutes settings into a helper's command, never hands it a server's `env` block, and strips token-named variables from its environment. The helper cannot see the setting.

### Ask Claude Code from the helper whether the setting is set

The old helper ran `claude plugin list` and `claude plugin configure` on every connect. It only learns whether the setting is set, never its value, and it costs two processes per connect.

### Put the token in the URL

A token in a URL leaks into logs and the server list.

### Drop the setting and keep only sign-in

A machine with no browser, and a script, still need a token. The setting is the one way that keeps it in the system's secure store.
