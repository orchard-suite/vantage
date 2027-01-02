# Deploying the hub

One image, `ghcr.io/orchard-suite/vantage`, four commands: `web`, `worker`,
`migrate`, and `connector`. One Postgres. One blob location (a shared volume, or Azure Blob).
Web and worker pods are stateless; replicas are a number. The Helm chart in
`deploy/helm/vantage` installs all of it.

## Configuration

Every setting is an environment variable, validated at start. A missing or
malformed value stops the process with the variable named.

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | Postgres connection string (the primary) |
| `DATABASE_AUTH` | `password` (default): the password in `DATABASE_URL`. `azure`: an Entra token for the pod's workload identity is the password, so the URL carries the user and no password |
| `DATABASE_READ_URL` | Optional; a read replica or a service over all instances, for reads that tolerate a moment of lag. `migrate` and `index-reconcile` read what they just wrote, so they never use it |
| `PUBLIC_URL` | The URL readers use; links, embeds, and OIDC redirects are built from it |
| `AUTH_MODE` | `oidc` (Entra or any issuer), `proxy` (trusted `X-Forwarded-User` and `X-Forwarded-Groups` from a front door), `none` (local development only) |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_GROUPS_CLAIM` | Required when `AUTH_MODE=oidc`; groups map to teams |
| `OIDC_CLIENT_ASSERTION_FILE` | Instead of `OIDC_CLIENT_SECRET`: a file holding a signed token the issuer trusts as the client's credential, read on every use (Entra workload identity) |
| `OIDC_API_SCOPE` | Optional; the scope the hub exposes at the issuer (Entra: `access_as_user`). Set with `OIDC_ISSUER`, every bearer route also takes access tokens the issuer signs for the hub, under `oidc` or `proxy` sign-in, so an agent or a module acts as the person (see "Agents that sign in with the issuer" and "Modules") |
| `OIDC_API_AUDIENCE` | Optional; the hub's application URI, accepted as an audience beside `OIDC_CLIENT_ID`. Default `api://<OIDC_CLIENT_ID>`. A front door hub with no `OIDC_CLIENT_ID` names itself with this alone. When the front door hands an app the person's own token, set `OIDC_CLIENT_ID` to the front door's client too, or register that client as a module: a token through any other client is an agent's, and the hub refuses it what only a person's press may do, such as Explain on an approval |
| `OIDC_OBJECT_ID_CLAIM` | The claim that carries a person's object id in the identity provider. Default `oid`, Entra's. The hub keeps it from each sign-in, and a search index names people by it (VAN-3084) |
| `OIDC_PERSON_CLAIM` | The claim that names a person the same in every app's tokens. Default `sub`; set `oid` on Entra, whose `sub` differs per app. A browser sign-in, a front door, and every app's token then reach one user (VAN-2006) |
| `SIGN_IN_GROUPS` | Optional, comma separated; only people in one of these groups (the OIDC groups claim, or the front door's groups header) may sign in |
| `PROXY_PHOTO_URL` | Optional, with `AUTH_MODE=proxy`: where the front door serves a person's photo by the name it sends in `X-Forwarded-Photo`. See "Behind a front door" |
| `TEAM_WORKSPACES` | `everyone` (default) or `granted`: only admins and the people an admin lets make team workspaces |
| `PUBLICATION_APPROVAL` | `true`, the default, runs a publication only once an admin approves it, and again after someone who is not an org admin changes where it sends. `false` lets one run at once, except one that carries a stored key: that always waits (Keeping a hub inside the organization). An admin may set it in Hub settings, which then wins; this is the default |
| `CONNECTOR_APPROVAL` | `true`, the default, takes a connector's pushes only once an admin approves it, and again after someone who is not an org admin changes its kind, app, or settings. `false` takes them at once, except from one the shared pool runs: that always waits. An admin may set it in Hub settings, which then wins; this is the default |
| `TRUSTED_HOPS` | How many proxies you run between the internet and the hub, each adding the address it was called from to the end of `X-Forwarded-For`; default `1`. The hub reads a caller's address that many from the end and believes nothing before it, since a caller may write that part. `0` reads the connection itself, for a hub with no proxy. Every `request.end` line carries the `address` it read: when they are all the same, or all inside your network, the number is wrong |
| `TRUSTED_ADDRESS_HEADER` | The header your edge sets to the caller's address, over anything the caller sent, such as `Cf-Connecting-Ip` behind Cloudflare. Read before `TRUSTED_HOPS`; use it when a proxy between the edge and the hub drops `X-Forwarded-For`. Name one only when callers from the internet can reach the hub no other way, since a caller who goes around the edge may write it |
| `CONNECTOR_ISSUER` | Optional; the issuer that signs connectors' app-only tokens. Default `OIDC_ISSUER`. A hub in proxy mode sets it to let connectors sign in (see "Connectors") |
| `CONNECTOR_AUDIENCE` | Optional; the audience a connector's token must name. Default `OIDC_API_AUDIENCE`, else `api://<OIDC_CLIENT_ID>` |
| `CONNECTOR_ROLE` | The app role a connector's token must carry; default `Vantage.Connector` |
| `GUEST_LINKS` | `false` turns guest links off across the hub: none are made and none open; default `true` |
| `SESSION_SECRET` | At least 32 characters; seals the session cookie |
| `SECRETS_KEY` | At least 32 characters; seals publication target secrets at rest |
| `BLOB_DRIVER`, `BLOB_PATH`, `AZURE_BLOB_URL` | `fs` with a path, or `azure` with a container URL |
| `SECRET_DROP_VAULT`, `SECRET_DROP_VAULT_ID`, `SECRET_DROP_MINUTES` | the Key Vault a secret typed on a step card goes to, by its address and its resource id, and how many minutes one is kept (60). The hub's identity holds a role there that sets, deletes, and purges secrets and reads none, and may assign Key Vault Secrets User to a person on one secret. Unset, no step asks for a secret |
| `WORKER_EMBEDDED` | `true` runs the worker inside the web process. A render holds the process for as long as it takes, so only use it where nobody reads while it runs (local development) |
| `PORT` | Default 4848 |
| `LOG_LEVEL` | `debug`, `info`, `warn`, `error`; JSON lines on stdout |
| `TIME_ZONE` | The estate's time zone, an IANA name (`Europe/Berlin`); default `UTC`. Instants are stored in UTC; every day, month, and clock time the hub works out for itself is read in this zone. That covers a record's Last updated when a write leaves it out, an imported record's date, a published copy's date, the dates and times on pages, outlines, and text answers (shown with the zone's short name, `19:20 CST`), every schedule (`REVIEW_CRON` and a publication's cron read the zone's wall clock), and the AI token limits (a day resets at midnight and a month on the first, in this zone). A day a person gives is kept as given. The hub refuses to start on a name that is not a zone |
| `DUE_SOON_DAYS` | Default 3; a work item whose `due` date falls today or within this many days after it is due soon, read in `TIME_ZONE` |
| `FRESHNESS_DAYS` | Default 7; boxes observed longer ago are dimmed |
| `RETENTION_VERSIONS` | Versions kept per document; older ones and their artifacts are collected. An admin may set it in Hub settings, which then wins; this is the default |
| `PURGE_GRACE_DAYS` | Days a disabled workspace waits before purge. An admin may set it in Hub settings, which then wins; this is the default |
| `RENDER_THREADS` | Render threads per process; unset, one per core the container may use (its CPU limit), at most 8. Drawing runs on them, never on the event loop, and a worker draws one document's views across all of them. `0` draws in place (tests) |
| `RENDER_TIMEOUT_SECONDS` | Default 300; a render task past it fails and its thread is replaced |
| `RENDER_QUEUE` | Default 200 render tasks waiting per process; past it a request answers 503 with `retry-after` and a job retries |
| `WORKER_CONCURRENCY` | Default 4 jobs one worker runs at once; merging pushed batches keeps going while renders draw |
| `WORKER_LANES` | The lanes workers take jobs by, as JSON: `[{"name": "people", "kinds": ["render", "overlay"], "slots": 4}, {"name": "rest", "kinds": ["*"]}]`. One lane may take `*`, the kinds no other names; `slots` defaults to `WORKER_CONCURRENCY`. Set it on every pod. Unset, one lane takes every kind (see Lanes) |
| `WORKER_LANE` | The lane a worker serves, one of `WORKER_LANES`; needed when there are several |
| `LANES_PORT` | A port the web pods answer `GET /lanes` on: each lane's due jobs and how long its oldest has waited, for an autoscaler inside the cluster. Default 0 opens none |
| `JOB_LEASE_SECONDS` | Default 120; a worker renews the lease on what it runs, and another worker takes back a job whose lease lapsed |
| `SHUTDOWN_GRACE_SECONDS` | Default 20; a stopping worker waits this long for its jobs, then puts them back in the queue. Keep the pod's termination grace above it |
| `HISTORY_DAYS` | Default 30; finished jobs, connector and publication runs, notifications, and the words searched for (unless a space sets its own `searchDays`) older than this are pruned. The audit log is kept |
| `OBSERVED_RETENTION_DAYS` | Default 3; an entity or relation a connector stopped reporting is dropped after this many days |
| `DB_CORES` | Default 4; the database's cores. The whole hub holds eight connections for each, and every web and worker process takes its share, to each of the primary and the read URL (see Connections) |
| `DB_PROCESSES` | Default `web=2,worker=2`; the most processes of each role the hub runs (an autoscaler's maximum, every lane's pods added up), so each share is sized for them all. A web that runs its worker itself counts none for it. Set it on every pod |
| `DB_STATEMENT_LIMITS` | Default `people=5000,agents=10000,in=1000,jobs=60000,loops=30000`; how long a statement of each kind of work runs, in ms, before the database stops it and the caller is told to try again. The longest is every session's own limit too |
| `DB_WAIT_LIMITS` | Default `people=2500,agents=5000,in=1000,jobs=30000,loops=15000`; how long each kind of work waits for a free connection, in ms, before it is told to try again |
| `DB_POOL` | Default 10 database connections for a command that runs once (`migrate`, `restore`, `index-reconcile`) |
| `DRAIN_SECONDS` | Default 5; a stopping web pod answers 503 on `/readyz` this long before it closes |
| `FARO_URL`, `FARO_API_KEY` | The Grafana Faro collector the hub pages' browser telemetry is relayed to, as `vantage-web`, through `POST /api/telemetry`; the browser never holds the key. Without both, batches are accepted and dropped, counted in `vantage.browser.batches` by outcome. Exported and embedded copies carry no telemetry |
| `SLIDE_RENDERER_URL` | The slide renderer that draws a deck's HTML slides (see The slide renderer). Unset, an HTML slide shows as an empty frame, and a picture or a PDF an app sends with a request is deleted, since nothing can read it for secrets |
| `DISPATCH_URL`, `DISPATCH_TOKEN` | Dispatch's API base and a token its desk issued; together they deliver notifications through Dispatch (see Notifications). Unset, notifications are stored only |
| `DISPATCH_CLIENT_ID` | The client Dispatch signs its events in with. With it, people answer a request's notice by replying to it, and a space may take requests by mail (see Answers and mail). Unset, neither |
| `TALLY_URL`, `TALLY_TOKEN` | Tally's API base and a token for its gateway reader; together the Money room reads what the AI gateway counted for each key and what each person's machines sent Tally, beside what agent runs reported, and shows the gaps. A run that finishes takes its agent time from Tally, counted from when its work on the item began, and its cost when it sent none (VAN-3124); Tally lets the token do that when its `RUN_TOKENS` holds the token's SHA-256. With no `TALLY_URL` it shows only what runs reported; with the URL and no token the hub starts, and the room says the gateway could not be read |
| `BROKER`, `BROKER_CONFIG` | The estate's broker, `azure-service-bus` or `http`, and its settings as JSON; every item, delegation, and status edition event goes onto it (see Events on the broker). Unset, nothing is kept for one |
| `JOB_RUNNER` | The agent runtime that runs installed jobs, as JSON (see Jobs an agent runtime runs). Unset, an install can be made and switched but nothing fires |
| `SITE_CHECKS` | The estate's own checks a public site passes before it leaves, as a JSON array (see Checks on a public site). Set it on the workers. Unset, a site passes the built-in checks alone |
| `CATALOG_PUSH` | Where the hub pushes its inventory and its approvals, as JSON (see The catalog's inventory). Unset, it pushes nothing |
| `INDEX_TARGET`, `INDEX_TARGET_CONFIG` | The enterprise search index the hub keeps equal to what people may open (VAN-3084), by its index target's id, and its settings as JSON (see The search index). Every save queues a push to it. Unset, nothing is queued |
| `INDEX_RECONCILE_CRON` | Five-field cron for the pass over the search index, on the wall clock in `TIME_ZONE`; default `30 2 * * *`, once a night. It runs in every minute the cron names, never two at once. Runs only while `INDEX_TARGET` is set (see The search index) |
| `MEMBER_ORIGINS` | The estate's other apps that show Sprout's panel beside their own pages, as comma separated origins (`https://catalog.example.com`), each under the same domain as the hub. The app's own setting names this hub. Unset, no app can show it |
| `CATALOG_ASK` | Where the hub reads the approvals that wait on a person in other systems, and decides them, as JSON (see Approvals from other systems). Unset, the Desk shows only the hub's own |
| `DAY_CALLS` | The kinds the catalog keeps the calls to a queue under, as JSON (see Calls in a person's day); needs `CATALOG_ASK`. Unset, no day shows a call to a queue |
| `DESK_MAIL` | The kind the catalog keeps the mail of its people with customers under, as JSON (see Customer mail on a desk); needs `CATALOG_ASK`. Unset, no desk shows customer mail |
| `DESK_PRESENCE` | The kind the catalog keeps whether each person is free under, as JSON (see Who is free on a desk); needs `CATALOG_ASK`. Unset, a desk shows who has the hub open |
| `AI_BASE_URL` | The model API the organization pays for, ending in its version (`https://gateway.example/v1`). Set, authors may revise a document from its open comments and draw a new diagram from a description on the New page; unset, both are off. Claude models are called on `/messages`, the rest on `/responses`, and `/models` lists the models offered |
| `AI_API_KEY`, `AI_MODEL` | Required with `AI_BASE_URL`: the organization's one key (or `AI_KEY_FILE`), and the model a revision, a generation, or Sprout uses unless the person picks another |
| `AI_KEY_FILE` | A file holding the key in place of `AI_API_KEY`: the key alone, or JSON whose `token` field holds it. The hub reads it on each use, so a key that rotates is followed without a restart. The chart mounts it from `ai.keySecret` |
| `AI_KEY_KIND` | Default `key`: an API key sent to `AI_BASE_URL`. `claude-subscription`: a Claude subscription's long-lived token (`claude setup-token`), which runs Sprout alone and needs no `AI_BASE_URL`; revisions and generations need a key. With either, the worker's one-turn helpers run (the Explain writer, the title judge, the morning read, and list tidying), each Claude Code for one turn with no tools, and their cost counts toward each person's limits. Sprout's chats never run in the hub: they run in a sandbox on the shared host or on a person's own machine (see Sprout's chats) |
| `AI_KEY_HEADER` | Default `x-api-key`; the header the key goes in. `Authorization` sends it as a bearer token |
| `AI_DAILY_USD` | Default 5; what each person may spend on the model in a day, in US dollars, across revisions, generations, and Sprout, until an admin sets the limits in the admin console's Money room, under Hub AI, which then replace it. Limits are counted in money. The chart sets it from `ai.dailyUsd`. It replaces `AI_DAILY_TOKENS` and `ai.dailyTokens`, from when limits were counted in tokens: a hub or a chart that still sets one refuses to start and says so, and limits an admin had set in tokens are kept as a dollar for each million tokens |
| `AI_PRICES` | The prices the hub counts money by, where they differ from the list prices it knows or for a model it does not know, as JSON: a model id, or the start of one, to its US dollars for a million tokens (`{"gateway-large": {"input": 3, "output": 12}}`; `cacheRead`, `cacheWrite`, and `cacheWrite1h`, for input cached for an hour, follow `input` when left out). A model with no price is counted at the dearest the hub knows, so a limit is never reached late. A Sprout turn is recorded at the cost Claude Code reports for it. The chart sets it from `ai.prices` |
| `SPROUT_TURN_STEPS` | Default 40; the steps one Sprout turn may take. A step is one answer of the model, with the tools it calls. Past it every tool is refused and Sprout is told to say what it did and what is left; a turn that goes on for three more steps is stopped. The chart sets it from `sprout.turn.steps`. An admin may set it in Hub settings, which then wins; this is the default |
| `SPROUT_TURN_USD` | Default 5; what one Sprout turn may cost, in US dollars. A turn never spends more than its person, or the organization, has left, when that is less. At the limit the turn ends the way it does at its step limit. The chart sets it from `sprout.turn.usd`. An admin may set it in Hub settings, which then wins; this is the default |
| `SPROUT_BIG_JOB_USD` | Default 20; what a turn that turns out to be a big job may cost, in US dollars. A turn that nears `SPROUT_TURN_USD` or `SPROUT_TURN_STEPS` and still gets somewhere moves to this budget by itself and goes on. It still never spends more than its person, or the organization, has left. An admin may set it in Hub settings, which then wins; this is the default |
| `SPROUT_BIG_JOB_STEPS` | Default 400; the steps a turn that turns out to be a big job may take. An admin may set it in Hub settings, which then wins; this is the default |
| `SPROUT_BUILDER_USD` | Default 40; what one stretch of a builder may cost, in US dollars. At it the hub starts the builder again by itself, in the same conversation, and asks nobody. An admin may set it in Hub settings, which then wins; this is the default |
| `SPROUT_HOSTED_PER_PERSON` | Default 5; the conversations one person holds open on the shared host at once. A quiet one holds no sandbox and does not count, and neither does a job's. Their next waits until one goes quiet, and its chat says so and names their own machine as the way to run more. The chart sets it from `sprout.hostedPerPerson` |
| `TOOLSHED_URL` | The estate's Toolshed, which says what each person holds, on laptops and in sessions (ORC-0080): a person's settings show their own, and the Control room shows everyone's. Unset, neither shows any. Set it, with its token, on the web and on every worker: a worker reads whose tools moved, and what a job or a builder is handed. The hub keeps the last answer it read, and a process without the two goes by that |
| `TOOLSHED_TOKEN` | The token Toolshed gave the hub, sent as a bearer. A viewer's (`toolshed token vantage viewer`) reads; an admin's (`toolshed token vantage admin`) also lets a Platform admin give a tool or take it back from the Control room, in their own name. The Toolshed decides which gives wait for a second yes. Every five minutes the hub also reads whose tools moved with a change of team, and tells the Platform admins. Needed with `TOOLSHED_URL`; a secret |
| `DEVICE_CA` | The estate's device authority, its root certificates as PEM. With it, Tender, the suite's device agent, may tell how the computers people run chats on are doing (`/tender/v1/readers/vantage`, behind each device's own certificate), and the admin page Running now shows it. Roots are public, so the text goes in the chart's `config`. The hub reads each authority's revocation list at the address its certificates name, so it must reach it. Unset, the hub takes no device |
| `DEVICE_ID_FROM` | Default `cn`; where in a device's certificate its id is, tried in order: `cn`, `email`, `upn`, `dns`, `uri`, or `uri:<scheme>` |
| `DEVICE_PERSON_FROM` | Default `email,upn`; where its person's address is, the same way. A person is found by the address they sign in with |
| `RECORDING_MAX_SECONDS` | Default 900 (15 minutes); the longest voice walkthrough an author may save |
| `RECORDING_MAX_MB` | Default 50; the largest voice walkthrough an author may save. The front door must let a request body this size through (for ingress-nginx, `nginx.ingress.kubernetes.io/proxy-body-size`); a take is about 4 MB per 15 minutes. Saved, refused, and deleted recordings are counted in `vantage.recordings` by outcome, and their bytes in `vantage.recording.bytes` |
| `AGENT_SETUP` | Optional; how readers connect an agent, as a JSON array of ways the sidebar's "Connect an agent" fold shows. Each way names a `client` (`claude-code`, `claude-desktop`, `copilot`, `other`) and one of `run` (a command to copy, such as a plugin install) or `open` (an https link, such as the Copilot agent's chat in Teams), with an optional `name`, `hint`, and `label`. A `claude-desktop` way with neither shows the hub's address to paste as a custom connector, which signs in through the hub. Unset, the box shows the MCP address. The chart sets it from `agents` |
| `OTEL_*` | Standard OpenTelemetry exporter variables; spans cover requests and jobs |

Health: `GET /healthz` (liveness; the body names the running release as `version`, the same release the reader's menu at the sidebar's foot shows), `GET /readyz` (503 only while the pod is stopping; the database and blob checks are reported in the body and logged as `readyz.degraded`, because a shared outage is not a reason to take every pod out).

## Install with Helm

The chart in `deploy/helm/vantage` is the install package. Its defaults are
the recommended setup: two web pods and two worker pods that roll one at a
time, a Postgres cluster with a primary and a standby, and one volume for
rendered files that every pod mounts.

1. Install the CloudNativePG operator once per cluster (or set
   `database.mode=external` and bring your own Postgres):
   `helm install cnpg cloudnative-pg --repo https://cloudnative-pg.github.io/charts -n cnpg-system --create-namespace`.
2. Make the hub's secret: `SESSION_SECRET` and `SECRETS_KEY`, 32 or more
   characters each, plus `OIDC_CLIENT_SECRET` with OIDC, and `DATABASE_URL`
   with an external database. Name it in `secrets.existingSecret`.
3. Install: `helm install vantage deploy/helm/vantage -n vantage --create-namespace -f my-values.yaml`.
   Pods wait for the database on first start; each pod's init container runs
   the migrations under a lock.

With Argo CD, point an Application at this repository's `deploy/helm/vantage`
with `targetRevision: released`: every release reaches the cluster on its
own, chart and image together. The release workflow moves the branch
`released` to a release's commit only after the hub image that commit's
chart names is published and signed, so Argo never renders a chart whose
image is not there yet. Never follow a range over the release tags: a tag
is cut before its image is built. To hold the cluster at one release, set
`targetRevision` to its tag, such as `v3.3.0`. Argo renders without the
cluster, so use `secrets.existingSecret`, never `secrets.generate`.

### What the defaults buy

| Part | Default | Why |
|---|---|---|
| Web | 2 pods, rolling `maxUnavailable: 0`, disruption budget 1, spread across nodes | An upgrade, a drained node, or a lost node never takes the site down |
| Worker | 2 pods, 4 jobs each, 2 render threads each | Renders and source runs go on through an upgrade; a dead worker's jobs come back to the queue when their lease lapses |
| Database | CloudNativePG, 2 instances on different nodes | The standby takes over when the primary's node goes; it also serves reads |
| Files | One `ReadWriteMany` volume | Every pod reads and writes the same rendered files; a render swaps its files in one transaction |

### Storage

`storage.driver=fs` mounts a volume at `/data/blobs`. It must be
`ReadWriteMany` for more than one pod per tier: Longhorn, NFS, CephFS,
Azure Files, or EFS. `storage.driver=azure` uses an Azure Blob container
signed in with workload identity (`serviceAccount.annotations`). Pictures
and icons people uploaded live there and cannot be rebuilt; back it up.

### Database

`database.mode=cnpg` makes a `Cluster` in the release's namespace. With two
or more instances and `readReplicas` on, reads that tolerate a moment of
lag (page lists, search, the bundle) go to the `-r`
service, which reaches every instance, and writes, jobs, and anything read
right after a write go to the primary. `database.cnpg.import` copies another
Postgres in at the first start, for a move. `database.dumps` writes a
nightly `pg_dump` to its own volume for a backup tier that copies files.

To restore one, point `DATABASE_URL` at an empty database and run
`vantage-hub restore <dump.sql.gz>` before the hub starts. It loads the dump
in one transaction, counts every table's rows in the dump and again in the
database, applies the migrations, and records the restore in the hub's own
`restores` table, matched or not; it exits 1 when a table's rows differ.
`GET /api/v1/admin/restores` lists every restore the hub has been through.
It refuses a database that already holds a table. The dump carries the
database only: restore the blob store from its own backup.

`database.mode=external` uses a Postgres you bring: one server can hold the
hub's database beside other services', each with a database and a role of
its own. With `database.auth=azure` the hub signs in to an Azure Database
for PostgreSQL as the pods' workload identity, with no password anywhere:

1. On the server, make the identity a role and give it the database:
   `select * from pgaadauth_create_principal('<identity name>', false, false);`
   then `grant all on database vantage to "<identity name>";` and, in that
   database, `grant all on schema public to "<identity name>";`.
2. Set `database.external.url` to
   `postgresql://<identity name>@<server>.postgres.database.azure.com:5432/vantage?sslmode=require`.
3. Give the pods the identity: `azure.workload.identity/client-id` in
   `serviceAccount.annotations`, and the label
   `azure.workload.identity/use: "true"` in `web.podLabels` and
   `worker.podLabels`.

The hub asks for a new token each time it opens a connection, so an expired
token never stops it. Connect to the server itself, never through its
built-in pooler: live updates use `LISTEN`, which a pooler in transaction
mode drops. The managed server keeps the backups, so `database.dumps` is
refused with this sign-in.

The hub opens every session with `jit` off, as a startup parameter. Its
queries read few rows through many conditions, and a server that compiles
such a query first spends seconds on one that runs in milliseconds. A
pooler in front of the database must pass `jit` through; one that refuses
a startup parameter it does not know refuses the hub.

The Health room splits each kind of work's database time into the
database's own and the trips to it only where the server keeps its own
statement counters. On a managed server, add `pg_stat_statements` to its
preloaded libraries and its allowed extensions (on Azure, the server
parameters `shared_preload_libraries` and `azure.extensions`), then run
`create extension pg_stat_statements;` in the hub's database as an admin.
Without it the room says the database keeps no counters, and every split
reads unread.

Search finds a word anywhere in an item's title by an index of three-letter
pieces, which needs Postgres's own `pg_trgm`. The hub's migrations make the
extension and the index themselves. A managed server must allow the
extension first (on Azure, add `PG_TRGM` to the server parameter
`azure.extensions`), and the hub's role must be able to create in its
database. Where it cannot, the migrations go on without them, and a search
finds the same items but reads every item to do it. To add them later, run
`create extension pg_trgm;` and then the `create index item_rows_typed`
statement of `packages/hub/migrations/0405_typed_words.sql`.

What grows and where it stops:

- Observed items are one row each, keyed by source; a run writes only the
  rows whose content changed, so writes and replication follow the changes
  of a source, not its size.
- The job table holds what is queued and running plus `HISTORY_DAYS` of
  history; it is pruned daily.
- Connections: the whole hub opens at most eight for each of the database's
  cores (`DB_CORES`) to the primary, and as many to the read service,
  however many pods run, as long as `DB_PROCESSES` names the most of each.
  A web pod splits its share among people's pages, agents' calls,
  check-ins, and its own loops: each of the first three keeps a floor of
  its own and borrows free ones, and the loops hold one at most. A worker
  holds a small fixed share, so background work never takes
  a connection a page is owed. A pod that would get fewer than it works
  with takes the least it needs, and the hub logs `db.shares.over` at
  start: give the database more cores, or run fewer pods. Keep
  `max_connections` (default 200) above twice that total plus headroom;
  past that, add a pooler in session mode, because live updates use
  `LISTEN`.
- Past one primary's write capacity, the next step is a bigger primary
  (`database.cnpg.resources`) or a managed Postgres; the hub's schema has
  no cross-row writes that would stop a move.

### Capacity and sizing

Measured on a small self-hosted cluster (VMs on older server-class cores)
with the chart's defaults: two web pods, two worker pods, and a
two-instance database. Each step ran 60 seconds of mixed load from
`scripts/bench/load.ts`: readers opening bundles and views (each pauses 200
to 500 ms between requests), live streams, MCP clients reading and
rendering, authors saving one shared document, and sources of 10,000
entities pushing every 10 seconds, over 61 documents.

| Readers / streams / MCP / authors / sources | Requests a second | Bundle p50 / p95 | MCP read p50 / p95 | Save p50 / p95 | Errors |
|---|---|---|---|---|---|
| 25 / 50 / 4 / 2 / 2 | 60 | 65 / 160 ms | 65 / 145 ms | 145 / 438 ms | 0 |
| 50 / 100 / 8 / 4 / 4 | 77 | 156 / 383 ms | 149 / 390 ms | 477 ms / 4.6 s | 0 |
| 100 / 200 / 16 / 6 / 6 | 129 | 538 ms / 1.3 s | 566 ms / 1.4 s | 770 ms / 6.3 s | 0 |
| 200 / 400 / 24 / 8 / 8 | 124 | 1.5 / 2.6 s | 1.7 / 3.0 s | 2.0 / 3.9 s | 0 |

Two web pods top out near 125 requests a second; past that, answers slow
down and nothing fails. The slow saves are authors racing on one document:
each conflicting save is merged or refused, by design. A rolling restart of
the web pods, a rolling restart of the workers, and killing the database
primary under the first step's load failed no request; the slowest answers
took about 30 seconds while the standby took over.

What each container used at the busiest step:

| Container | CPU | Memory | Default request / limit | For a busy install |
|---|---|---|---|---|
| Web | up to 1.6 cores | up to 350 MiB | 200m, 384Mi / 2, 1Gi | request 1 CPU, 512Mi |
| Worker | up to 1.75 cores | up to 1.5 GiB | 250m, 512Mi / 2, 2Gi | request 1 CPU, 1.5Gi; limit 2Gi |
| Database (primary) | up to 1.3 cores | up to 600 MiB | 250m, 512Mi / 2, 2Gi | request 1 CPU, 1Gi |

The defaults suit a quiet install, which idles near 20m CPU and 250 MiB per
web pod. Add web pods for more readers (`web.autoscaling` scales on CPU);
add worker pods or `worker.renderThreads` when pushes and saves queue
renders (`vantage.jobs.due` climbs). To repeat a run, give the load
client room for every connection: Bun holds at most
`BUN_CONFIG_MAX_HTTP_REQUESTS` requests open (256 by default), and the
script refuses a run that needs more.

Sprout's chats take nothing from the hub's pods: each runs in a sandbox on
the shared host or on its person's own machine, which is sized there. The
hub keeps their words and their line of messages, as it keeps any record.

### Lanes

Every job shares one line by default, so a person's picture can wait
behind a night of bulk redraws. `worker.lanes` splits the workers into
lanes (VAN-4002): each lane is a deployment of the same image,
`<fullname>-worker-<name>`, that takes only its job kinds. One lane may
take `"*"`, every kind no other lane names. A lane takes the worker's
settings and overrides any of `replicas`, `concurrency`, `resources`, and
`podDisruptionBudget`.

```yaml
worker:
  lanes:
    - name: people
      kinds: [render, overlay, review, revise, generate, ingest, mirror-once, publication-run, due-notices, bundle-notices, space-lists, job-check, job-grant, exception-end, run-notice]
      scaling: { mode: keda, min: 2, max: 6, waitSeconds: 5 }
    - name: bulk
      kinds: [redraw, release-redraw, gc, purge, drop-files, load-census, insights, routines, job-pass, job-stale, job-rules]
      concurrency: 2
      scaling: { mode: keda, min: 1, max: 4, waitSeconds: 60 }
    - name: outside
      kinds: ["*"]
      concurrency: 2
      scaling: { mode: fixed, replicas: 1 }
```

Each lane scales one of three ways:

- `fixed`: `replicas` pods.
- `cpu`: a HorizontalPodAutoscaler on CPU (`cpuPercent`, default 70), from
  `min` to `max`.
- `keda`: a KEDA ScaledObject on how long the lane's oldest due job has
  waited, a pod for each `waitSeconds` of it, from `min` to `max`. The web
  pods answer each lane's wait at `:lanesPort/lanes` (default 9091),
  which the service names and the ingress never routes to; with
  `networkPolicy` on, `worker.kedaNamespace` may reach it. Needs KEDA in
  the cluster.

A worker that waits on the file store or an outside service uses no CPU,
so `keda` is the way that grows a lane when its jobs wait. The lane that
takes `render` never scales below one pod; the chart refuses a floor of
none. A lane whose floor is one pod gets no disruption budget, since one
would block every node drain. Each lane's wait is also the
`vantage.jobs.lane.wait` metric, by lane, beside `vantage.jobs.lane.due`.
Each worker holds `database.pool` connections, so a lane's ceiling counts
toward `max_connections` like any pod.

### Upgrades without downtime

A release rolls the web pods one at a time: the new pod migrates, starts,
and turns ready before an old one stops. A stopping web pod answers 503 on
`/readyz` for `drainSeconds`, ends its live streams with a reconnect hint
(the viewer reconnects to another pod and fetches anything it missed), and
lets requests in flight finish. A stopping worker waits
`shutdownGraceSeconds` for its jobs, then hands the rest back to the queue.
The database's own upgrades restart the standby first, then switch the
primary role over.

A migration must keep the previous release working, because its pods serve
until the rollout replaces them: add columns and tables, never drop or
rename in the same release that stops using them.

## Local

```sh
export DATABASE_URL=postgres://localhost:5432/vantage PUBLIC_URL=http://localhost:4848 AUTH_MODE=none \
  SESSION_SECRET=$(openssl rand -hex 32) SECRETS_KEY=$(openssl rand -hex 32) BLOB_PATH=./data/blobs WORKER_EMBEDDED=true
bun packages/hub/src/main.ts migrate
bun packages/hub/src/main.ts web
```

Sign the laptop's MCP server in with `vantage login http://localhost:4848`;
it then serves the hub's tools beside the local ones. Any other MCP client
connects to `/mcp` with a bearer token from `POST /api/v1/tokens
{"name":"agent"}`. The hub never runs a model.

`bun packages/hub/src/main.ts scenario` in place of `migrate` migrates an
empty database and fills it with the scenario's made-up data (DEV-3004):
six people, three spaces with a year of work, documents, records, and
comments, with `person-1@example.com` as the admin. `--shape <file>` builds
to a census's shape (`scripts/scenario/counts.ts`), and `--scale <n>` times
it. It refuses a database that already holds an item.

### A test environment

`dev.yaml` runs the hub in an environment of a dev cluster: `dev deploy
cluster`. dev carves the environment its own database and file store, and
the pods start through `deploy/dev/hub/start.sh`, which the image carries
as `/dev-start.sh`. The database is a clone of one template, which dev
builds with the `scenario` command and builds again when the scenario or
a migration changes, so every new environment opens with the same data.
The worker of each environment draws its documents into its own file
store. An environment made before a change keeps its own data.

## Keeping a hub inside the organization

A hub only an organization's own people use sets four things. In the
chart they are `auth.signInGroups` and the `governance` block.

| Rule | Setting | What it does |
|---|---|---|
| Only our people sign in | `SIGN_IN_GROUPS` | The issuer signs a person in; the hub then refuses anyone in none of the named groups, and makes no account for them |
| Team workspaces stay few | `TEAM_WORKSPACES=granted` | Everyone still gets a personal workspace. Admins make team workspaces from the sidebar, and give the right to others on a person's page in the admin console |
| Nothing leaves on its own | `PUBLICATION_APPROVAL=true` (the default) | Authors set publications up; each one runs only after an admin approves it on the Desk or the Admin page, and again after a non-admin changes its destination |
| Nothing comes in on its own | `CONNECTOR_APPROVAL=true` (the default) | Authors add connectors to their workspace; each one's pushes are refused until an admin approves it on the Desk or the Admin page, and again after a non-admin changes its app or what it reads |
| A stored key goes only where an admin said | No setting: it always holds | A publication that carries a stored key, and a connector the shared pool runs, wait for an admin with the two settings above off too. Either one makes the hub use its own keys on an address an author typed |
| No guest links | `GUEST_LINKS=false` | Nobody makes a link for people without an account. To show a diagram outside, a person exports a copy |

## What stops a stranger

Every route asks for a sign-in unless it is on one list
(`packages/hub/src/guard/doors.ts`), and a test walks every route the hub
has to hold that true. What can still be guessed is counted, in the
database, so every pod shares one count:

| What a stranger could guess | What stops it |
|---|---|
| A guest link's passcode | Five tries are free. Each wrong one after that makes everyone at that link wait, from a minute up to an hour. After 30 wrong ones the link closes for good, and its maker and the admins are told |
| The short code a device shows | Eight letters, good for fifteen minutes, taken only from someone signed in, and counted for each person |
| A token, or a session | Too long to guess. An address that tries many different ones reaches the admins |

A wrong guess is counted before it is judged, so a thousand sent at once
get no more tries than one after another. Nobody is locked out by address:
an office shares one, and a guesser has many.

When the hub believes someone is guessing it tells every admin, in the
Inbox and by email, once for each kind in six hours. Admins find each one
under **Admin**, then **Changes**.

The first person to sign in becomes the admin; sign in first yourself.
Admins see every publication across the organization on the admin
console (`/admin`), with where it sends what, and stop any of them. A stopped
publication runs again only when an admin lets it.

With Entra ID, also lock the door on the Entra side, so a person outside
the groups never gets a token for the hub at all:

1. Register a single-tenant app with the redirect `<PUBLIC_URL>/auth/callback`.
   `OIDC_ISSUER` is `https://login.microsoftonline.com/<tenant id>/v2.0`.
   Give it a client secret, or, where the tenant allows none, a federated
   credential for the web pods' service account
   (`system:serviceaccount:<namespace>:<service account>`, issuer the
   cluster's OIDC issuer). With the federated credential, put the app's
   client id on the service account (`azure.workload.identity/client-id`),
   label the web pods `azure.workload.identity/use: "true"`, and set
   `OIDC_CLIENT_ASSERTION_FILE=/var/run/secrets/azure/tokens/azure-identity-token`:
   the hub then signs in to Entra with the pod's own token, and there is no
   secret to keep or rotate.
2. On its enterprise application, set "Assignment required" to yes and
   assign the group of people who may use it. A dynamic group on member
   accounts (`user.userType -eq "Member"` or a rule on employee fields)
   keeps invited guests of the tenant out.
3. Send the groups claim as "Groups assigned to the application", with the
   group's display name for cloud groups (`cloud_displayname`). The claim
   then holds only the assigned groups, by name, so it never overflows, and
   teams in the hub carry readable names. Put the same name in
   `SIGN_IN_GROUPS`.
4. Keep Microsoft Graph's delegated `User.Read` on the app, admin
   consented (a new registration has it). An Entra sign-in asks for it
   and reads the person's photo with it, so every face of theirs on the
   hub draws it; a photo they change shows at their next sign-in. A
   person with no photo, or a sign-in Graph refuses, is drawn by their
   initials, and each read is logged as `photo.read` with its outcome.

A person removed from the group cannot sign in again, but a session they
already hold lasts its seven days, and personal tokens last until they
expire or an admin disables the person. Disable a leaver on the Admin page.

## Agents that sign in with the issuer

An agent platform that signs each person in with OAuth itself, such as
Microsoft Copilot Studio, needs no Vantage token. Expose a scope on the
hub's app and set `OIDC_API_SCOPE`; `/mcp` then takes the issuer's access
token for that scope as the person who signed in, the same user their
browser sign-in made, under the same `SIGN_IN_GROUPS` rule.
A token through any client but the hub's own and the modules an admin
registered (see "Modules") is an agent acting for that person: the hub
makes one agent per person and client the first time it calls, names it
from the token's `app_displayname` or its client id, and names it beside
the person on everything it changes. An agent never does what only a
person's own hand may, such as attesting a goal. A job's agent identity
acting on behalf of a person through Graft signs in this way.
The agent platform is set up by hand with the values below; the hub's
resource metadata names the hub itself (see "Agents that sign in through
the hub").

With Entra ID:

1. On the hub's app, set the application ID URI to `api://<client id>`,
   add a delegated scope `access_as_user`, and set the access token version
   to 2 (`requestedAccessTokenVersion: 2`).
2. Add the `groups` (with `cloud_displayname`) and `email` optional claims
   to the access token as well as the ID token, so the hub sees the same
   groups an agent's token carries. Set `OIDC_PERSON_CLAIM=oid`: Entra
   gives each app its own `sub` for a person, and `oid` is the same in
   all of them.
3. Register the agent as its own app: a confidential client with the
   agent platform's callback as its redirect, given the delegated
   permission `access_as_user` on the hub's app, admin consented. Give the
   agent its client id and secret, the authorization URL
   `https://login.microsoftonline.com/<tenant id>/oauth2/v2.0/authorize`,
   the token and refresh URL `.../oauth2/v2.0/token`, and the scopes
   `api://<client id>/access_as_user offline_access`.

When an agent connects, `/mcp` sends it a few lines of instructions: how to climb from an outline to one part, to save every diagram a person asks for with `vantage_write`, and to answer with the link the write gives, `<PUBLIC_URL>/w/<workspace>/<document>`. It lists seven tools and `vantage_tool`, which lists and calls the rest; `/mcp?tools=all` lists every tool, for a client that loads tools on demand itself. Each call is logged as `mcp.tool` with the characters it took and answered, and counted in `vantage.agent.calls` and `vantage.agent.chars` by tool. Some clients, Copilot among them, never show a picture a tool returns, so the link is how the person sees the diagram.

The token lasts about an hour and the agent refreshes it. A person removed
from the assigned group gets no new token, so they lose access within the
hour.

## Modules

A module is an app that keeps its own content and tracks its items in the
hub through the nine verbs (VAN-5001). It calls the hub two ways
(VAN-2005):

- **As itself**, for its own work: loading its kinds file from its
  pipeline (`PUT /api/v1/kinds/<prefix>`), putting items by its own key,
  and reading the change feed. An app-only token from the issuer with the
  role `Vantage.Module`, scoped to the kinds an admin registers for it.
  It never moves or holds an item.
- **As the person**, for what a person does in its screens: a move, a
  hold, a note. A token the issuer gives the module for that person, for
  the hub's scope. The hub judges the move against the person and writes
  the module's client on the event.

With Entra ID:

1. Set up the hub's app as in "Agents that sign in with the issuer"
   (`OIDC_API_SCOPE`, `OIDC_PERSON_CLAIM=oid`), and add the app role
   `Vantage.Module` to it.
2. Register the module as its own app. Give it the role `Vantage.Module`
   and the delegated permission `access_as_user` on the hub's app, and
   consent both as an admin. Give it a workload identity (a federated
   credential for its service account) rather than a secret.
3. An admin registers its client and kinds on the hub:
   `POST /api/v1/apps` with `clientId`, `name`, the `workspace` its kinds
   live in, and `kinds`.
4. The module gets the person's token from Entra. A module that signs the
   person in asks for `api://<hub client id>/access_as_user` on that
   sign-in. A module whose own API sits between the person and the hub
   trades the token its front end sent with the on-behalf-of grant
   (`grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer`,
   `requested_token_use=on_behalf_of`) for the same scope.

The token lasts about an hour. A person who loses access at the issuer
gets no new one.

## Agents that sign in through the hub

An MCP client that signs people in with OAuth, such as a custom connector in
Claude, needs nothing set up: the hub is the authorization server for its
own `/mcp`. The client finds the hub from `/mcp`'s 401 and
`/.well-known/oauth-protected-resource/mcp`, registers itself at
`/oauth/register`, sends the person to `/oauth/authorize` to approve it (they
sign in there the way they sign in to every page), and trades the code at
`/oauth/token`. It gets an hour-long personal token and a refresh token that
rotates on every use and lapses after 30 days unused. Each person sees the
apps they connected under Settings, Tokens and connections, and can disconnect any of them.
To offer it in the sidebar, add `{ client: claude-desktop }` to `agents`: it
shows the hub's address to paste, with the steps.

## Past sessions

Before a session named its own run on every call (VAN-3167), the hub kept
its work as pieces: a run for each connection, and one run for all of an
agent's calls that named none. Each machine that ran sessions joins its
own from the transcripts it keeps, with the script the plugin ships:

```sh
bun "<plugin folder>/scripts/sessions-join.mjs" --dry   # says what it would join, and sends nothing
bun "<plugin folder>/scripts/sessions-join.mjs"
```

It runs with bun or node. It signs in with the machine's login file
(`~/.config/vantage/hub.json`) and reads the transcripts under
`~/.claude/projects`; `--projects <folder>` names another folder, and
`--days <n>` keeps it to transcripts changed in the last days. It sends
each session's times, the first line its person asked, its folder, and
the pieces that were its, and no other word of a session.

Run it on the machine the sessions ran on, signed in as that machine's
agent (`vantage login`). An agent's unnamed calls are its machine's to
place: the hub offers them to no other machine and to no token that
names no agent. It says what it could not place, and those events stay
where they are: a script nobody ran in a session, a bulk act, a call two
sessions could each have made. Run again, it joins only what is left.

## Connectors

A connector belongs to one workspace and runs outside the hub, as its own
app. Only that workspace's readers see it and what it observed. The hub
holds no credential for it: the issuer vouches for the app, and the hub
matches the app's client id to the connector. What a connector can read is
exactly what its app can read, so scope the app, not the hub.

On the hub, with Entra ID:

1. On the hub's app, add an app role `Vantage.Connector` (allowed member
   type: applications). Keep the application ID URI `api://<client id>`,
   and set the app's access token version to 2 (`requestedAccessTokenVersion`
   in the manifest), so its tokens name the `/v2.0` issuer.
2. Connector sign-in uses `OIDC_ISSUER` and `api://<OIDC_CLIENT_ID>` (or
   the bare client id) by default. A hub in proxy mode sets
   `CONNECTOR_ISSUER` (`https://login.microsoftonline.com/<tenant id>/v2.0`)
   and `CONNECTOR_AUDIENCE`: the hub app's client id, which a version 2
   token names as its audience (a version 1 token names the application ID
   URI instead, with the issuer `https://sts.windows.net/<tenant id>/`).
3. For the shared pool, add a second app role, `Vantage.ConnectorPool`
   (allowed member type: applications; `CONNECTOR_POOL_ROLE` renames it).
   Register one app for the pool and grant it only that role, admin
   consented. The pool's app reads nothing; it leases runs.

### The shared pool

A connector with an interval (`every`, in minutes) runs in the shared
pool: a few runners beside the hub that run every such connector in the
organization. Memory follows how many runs happen at once (`replicas` x
`concurrency`), not how many connectors exist, so adding connectors never
adds pods. The hub's worker queues each connector's run when its interval
comes round, spread over the interval so connectors do not all start in
the same minute; an author's **Run now** (the Connectors tab,
`POST /api/v1/workspaces/<ws>/connectors/<id>/run`, or the
`vantage_connector_run` tool) queues one at once. At most one run of a
connector waits and only one runs, so a burst of clicks costs one run. The
pool leases each run over `/api/v1/connector-pool/` with its own app, and
runs it as the connector's own app: every connector app trusts the pool's
service account with a federated credential, so the pool's one projected
token signs in as any of them, and a connector reads exactly what its app
may read. The hub holds no credential either way. Each run asks for its
app's token on every call to the hub and again on a 401, so a run longer
than a token lives (about an hour) still pushes; give a big copy a
`--timeout` it needs, not a longer token. Runs in one pool process that
read one Jira site share its pacing: when the site says it is busy, they
all wait as it names, so many connectors with one API token slow down
instead of failing.

A secret a pool connector names is a Key Vault secret URL
(`https://<vault>.vault.azure.net/secrets/<name>`), which the run reads as
the connector's app, so grant each app `Key Vault Secrets User` on its
secrets alone. The pool reads no environment variable for a connector: in
a shared runner every connector would see every other one's. A kind that
reads as the machine it runs on (`kubectl`) cannot run in the pool; it
keeps a runner of its own.

`CONNECTOR_MIN_EVERY_MINUTES` (default 5) is the shortest interval, and
`CONNECTOR_MAX_PER_WORKSPACE` (default 20) the most connectors a workspace
holds.

For each connector:

1. Register an app for it. Grant it the application permission
   `Vantage.Connector` on the hub's app, admin consented, and only the
   reads it needs (for Azure Resource Graph, Reader on the subscriptions or
   resource groups it covers; for a secret, Key Vault Secrets User on that
   secret). In a cluster, give it a federated credential for the pool's
   service account (`system:serviceaccount:<namespace>:connector-pool`,
   audience `api://AzureADTokenExchange`) instead of a secret.
2. An author adds the connector to the workspace:
   `POST /api/v1/workspaces/<ws>/connectors` with `name`, `connector` (the
   kind), `config`, `clientId` (the app's client id), and `every` (minutes
   between runs in the pool). It waits on
   every org admin's Desk until one approves it. That is all; the pool runs it.
3. Only a connector with no interval (a `kubectl` one, or one you run from
   a pipeline) runs on a schedule of its own, with the same image:
   `connector run <connector id>`, with `VANTAGE_HUB`, `VANTAGE_TOKEN_URL`
   (`https://login.microsoftonline.com/<tenant id>/oauth2/v2.0/token`),
   `AZURE_CLIENT_ID`, `VANTAGE_SCOPE` (`api://<hub client id>/.default`),
   and either the workload identity token file (`AZURE_FEDERATED_TOKEN_FILE`,
   set by the workload identity webhook) or `VANTAGE_CLIENT_SECRET`. The
   Azure connector reads Azure with the same identity. A secret the
   connector's settings name by reference (the Orrery `token`, the
   Cloudflare `token`) is the runner's environment variable of that name.
   The chart runs it for you: list it under `connectors.runners` with its
   connector id, its app's client id, and its secrets as `env`, and set
   `connectors.tokenUrl` and `connectors.scope` once. Turn the pool on with
   `connectors.pool.enabled` and `connectors.pool.clientId` (the pool's
   app). Each runner of its own is a
   CronJob with the hub's image and its own service account,
   `connector-<name>`, whose projected token is the assertion; federate the
   app with `system:serviceaccount:<namespace>:connector-<name>`, audience
   `api://AzureADTokenExchange`, and it needs no secret at all.

Another workspace that wants the same data adds its own connector, with the
same name and the same app if it likes; the two never share what they
observed. A run that fails before it pushes shows on the workspace's
Connectors tab with its error.

## The slide renderer

A deck's slide may be HTML its author wrote, shown exactly as written
(VAN-3033). The hub makes each such slide one page that carries all it
draws. A reader's browser shows that page live, in a locked frame, the
moment the deck is saved. The slide renderer draws the same page to a
picture in the background, for an agent's look at a slide and for every
export. It also reads the words in a picture or a PDF an app sent with a
request, so the hub can sweep them for secrets: one file at a time, below
every draw, by poppler and tesseract. It is headless Chromium in a pod of its own, from the same image
package as the hub (`ghcr.io/orchard-suite/vantage:renderer-v<version>`),
signed the same way. Turn it on with `renderer.enabled: true`; the chart
then points the hub at it (`SLIDE_RENDERER_URL`).

It runs apart from the hub because it draws HTML an agent wrote and opens
files a person sent. It mounts
no secret and no service account token, runs as a non-root user on a
read-only root with a memory-backed scratch folder, and its own network
policy, made whether or not `networkPolicy.enabled` is set, lets it take
calls only from the hub's web and worker pods and reach nothing at all. Each slide also loads under a policy that
lets it read only its own files and run no script.

| Value | Default | What it does |
|---|---|---|
| `renderer.enabled` | `false` | Off, an HTML slide shows live in the viewer, and as an empty frame in exports, and a picture or a PDF sent with a request is deleted unread |
| `renderer.browsers` | `4` | Browsers one pod keeps open, each drawing one slide at a time; draws in the background leave one free for a caller who waits, and each takes about half a gigabyte while it draws |
| `renderer.resources` | 768 MiB request; 8 CPU and 3 GiB limit | |

The hub keeps each picture by the hash of the slide's page, so a slide is
drawn once however often its deck is. A render never waits on a draw: a
job after it draws what is missing, and a draw an agent waits on goes
first. A slide takes about one to two seconds to draw. Every face a slide
names first is one it carries or one of the slide font set, which the hub
serves at `/assets/fonts/` and the image keeps at the same path, so the
viewer and the picture draw with the same files.

## Notifications

The hub stores every notification (drift found, a review changed
something, a publication failed, a person mentioned) and delivers none
itself. Dispatch delivers them: email, Teams, a person, a group, or an
escalation chain. Give the hub `DISPATCH_URL` and `DISPATCH_TOKEN` (a
token the Dispatch desk issued, named for this hub, which Dispatch shows
as the producer). Without both, notifications are stored only. Workers and
web pods both send: workers for drift, reviews, and publications, web
pods for mentions.

Each notification is one event, `POST <DISPATCH_URL>/v1/events`:

| Kind | Sent when | Severity | To |
|---|---|---|---|
| `vantage.drift` | A document's disagreement with its sources changed | warning | Each person who can read it and turned drift on, alone |
| `vantage.review` | The scheduled review changed documents | info | The workspace's `to` |
| `vantage.publication_failed` | A publication run failed | warning | The workspace's `to` |
| `vantage.mention` | A comment mentioned a person | info | That person's email alone |
| `vantage.item.question` | An item, or the run of one, asks a person something | info | That person's email alone |
| `vantage.item.waiting` | An item waits on a person's move | info | That person's email alone |
| `vantage.item.ended` | Work a person started is done or parked | info | That person's email alone |
| `vantage.item.request` | A request a person follows took a public step, or its asker wrote on one they own or hold | info | That person's email alone |

Every other kind of item notice is a `vantage.item.<kind>` event of the
same shape. A question's event also holds a `brief`, the question and its
choices in full, and, where one press can answer it, `actions`: a button
for each choice. A step of a request carries a second link, which stops
that request's notices with no sign-in, and a request that was resolved
carries two, a yes and a no to whether it is solved, so the front door
must let `/unfollow/` and `/solved/` past (below). A person who never signed in is mailed of a
request they asked for, and of nothing else.

To let a person answer in Teams, Dispatch's bot must call this hub as
them. Register the client the bot's OAuth connection signs in with as a
module (`POST /api/v1/apps`, above; it needs no kinds): a token through
any other client is an agent's, and an agent may not answer for its
person. Then add `<producer>=<PUBLIC_URL>` to Dispatch's `BOT_ACTS_FOR`,
where `<producer>` is the name of this hub's token there, and give the
Azure Bot an OAuth connection of the same name for the hub's
`access_as_user` scope. Without it the notice still arrives, and its link
opens the question's card. A Dispatch before 2.10.1 cannot take an
answer.

The event's `key` is the notification's id, its link opens Vantage, and
every event carries the label `workspace` (the workspace's slug). A Dispatch
subscription can take a workspace's events by that label with no `to` at
all; `to` addresses them directly. A workspace sets it under
`settings.notifications` (`PATCH /api/v1/workspaces/<ws>`):

| Setting | What it holds |
|---|---|
| `to` | Up to 20 of `{"person": "<email>"}`, `{"group": "<slug>"}`, `{"chain": "<slug>"}`; groups and chains are Dispatch's |
| `kinds` | The kinds the workspace sends, such as `review`, `publication-failed`, `status`; default only the kinds that ask someone to act, so `publication-failed`. `request` is not its to turn off: each person does that alone |

A workspace stores every notification either way; `kinds` only decides
what it sends to Dispatch.

While an organization rolls the hub out, an admin may name who its
notices reach (VAN-6004): `PUT /api/v1/admin/notices` with
`{"only": ["person@example.com"]}`. Anyone else is neither told in their
inbox nor sent anything, and a workspace's `to` reaches only its people on
the list, never a group or a chain. `{"only": null}` reaches everyone
again; nothing held back is sent later. `GET /api/v1/admin/notices` reads it.

Each person picks a channel per kind under "What you hear" on the
Notifications settings (`PUT /me/notifications`): email, the inbox alone, or off
(VAN-6003). Email starts only for a step of a request they follow
(VAN-3155) and for what an admin must handle (VAN-6007):
a failed publication and a request to read a bundle they steward. The
rest starts in the inbox, the moves and questions that wait on them and
the end of work they started among it, since the Desk shows those; a refused act is news too: the agent
is told to propose, and its proposal is what waits. A run's refusals under
one delegation are told once. Drift starts off; it is
sent only when the disagreements change, never again for the same ones.
A person who has the item or its run in front of them gets no notice of
it. No setting on the hub or the workspace changes a person's channels.

Dispatch's answer, or its refusal, is stored on the notification
(`GET /api/v1/workspaces/<ws>/notifications`), so a refused event (a group
Dispatch does not know) shows where it happened.

### Answers and mail

A person answers a notice of a request by replying to it, and a space
takes requests at a mail address of its own. Dispatch reads the mailbox;
the hub decides what an answer may do. To turn both on:

1. Give Dispatch a mailbox to read (`MAIL_INBOX`, the mailbox of its
   `MAIL_FROM`), one that takes plus addresses or aliases.
2. Name the hub's door in Dispatch's `ANSWERS_TO`:
   `<producer>=<PUBLIC_URL>/api/v1/events|<the hub's scope>`, where
   `<producer>` is the name of this hub's token there.
3. Let the client Dispatch signs in as hold the hub's module role, and
   register it with `POST /api/v1/apps`; it needs no kinds.
4. Set the hub's `DISPATCH_CLIENT_ID` to that client. No other app may
   hand the hub an answer or a mail, since each speaks for a person.

An owner then names the space's address in its settings, such as
`desk+shop@example.com`. The hub registers its addresses with Dispatch
(`PUT <DISPATCH_URL>/v1/addresses`) as one is saved, and again in the
daily clean-up. Dispatch's reason shows when it refuses one.

`vantage.answers` counts each reply and mail by `kind`, `outcome`
(`taken`, `dropped`, `refused`), and `reason`: `unvouched`, `stranger`,
`not-theirs`, `empty`, `may-not-file`, `ended`. What a machine sent never
reaches the hub: Dispatch drops and counts it.

## Events on the broker

With `BROKER` set, the hub puts every item event (items, proposals, and
insights), every standing delegation's grant and revoke, and every status
edition it saves or publishes onto the estate's broker, as a CloudEvents
1.0 envelope in structured JSON with the suite's extension attributes
(`actor`, `authority`, `cause`, `effects`). Each event is written to an
outbox in the same transaction as the change, and a worker delivers it,
trying a failure again after 15 seconds, doubling to an hour, until the
broker takes it; a write never waits on the broker. A worker sweep every
five minutes is the net for a delivery job that went missing. The
`migrate` job, web pods, and workers read the setting when they start, so
set it on all three. Without it nothing is kept, and the change feed
(`GET /api/v1/changes`) and Dispatch's notices are all there is.

An Azure Service Bus topic:

```json
{ "namespace": "acme-events", "topic": "vantage", "auth": "workload" }
```

| Setting | What it holds |
|---|---|
| `namespace` | The namespace, or its host `acme-events.servicebus.windows.net` |
| `topic` | The topic every event goes to; each event is one message whose id is the event's, so the topic's duplicate detection drops a second send |
| `auth` | `workload` (default): the hub's workload identity, which needs the Azure Service Bus Data Sender role on the topic. `connection`: a connection string with a send rule, signed into a shared access signature for each send |
| `secret` | With `connection`: the secret reference that holds the connection string, a stored secret's name or `env:NAME` |
| `endpoint` | Optional; another endpoint, for an emulator |

The workload identity is the one the hub's pods sign in as. On a cluster
with Azure's workload identity webhook, that is the service account's
`azure.workload.identity/client-id` annotation and the pods' label. On a
cluster without it, set `workloadIdentity.clientId` and
`workloadIdentity.tenantId` in the chart: it projects the service
account's token into every hub pod and names the identity, which trusts
`system:serviceaccount:<namespace>:<the hub's service account>`.

Any endpoint that takes CloudEvents over HTTP (an estate's own forwarder,
Event Grid's CloudEvents endpoint):

```json
{ "url": "https://events.example.com/vantage", "secret": "env:EVENTS_TOKEN" }
```

`secret` is optional and sent as a bearer token, or in `header` when that
names another. Each event is POSTed as `application/cloudevents+json`.

A published status edition's event, `vantage.status.published`, carries
its title, link, words, and facts, so the estate's subscription can post
it to a Teams channel as it is.

The other way in: `POST /api/v1/events` takes one CloudEvent of type
`vantage.request.filed` from a module app an admin registered for a
request kind, and files the request, with its type, the labels that type asks, and its files, each swept for secrets first (a picture or a PDF needs the slide renderer, or it is deleted). An event may be 34 MB, so let the front door pass one that large.
A forwarder that carries mail sets `by: mail` in its data, so the
request says it came by mail.
Its `source` must be `app:<client id>` of the app that signs the request; the forwarder that carries
events from the broker to the hub is such an app, registered like any
module. Route `/api/v1/events` around the front door with the rest of
`/api/v1/` (bearer tokens only).

A step ends by itself when the estate says the thing it waits on
changed. Have the forwarder, or the catalog's action for the event, send
`vantage.things.changed` with data `{ "things": [...] }`: the address
of each thing that changed, as its own system names it. For a new
version of a Key Vault secret that is the secret's URL, the `Id` in
the event Azure sends. The hub looks again at each open step whose
check reads or watches one of them, and ends a step only on what the
look reads; the event carries no authority. With no event wired, a
step still ends when its card is opened and on the hub's own clock.
A step the hub cannot read keeps the report on its row, and the agent
that asked is told to try.

A step whose check reads the catalog needs two things of the catalog.
The token the hub asks the catalog with (`CATALOG_ASK`) holds the
catalog's `catalog.read` permission, so the hub reads one thing as the
step's own person; without it the row says the hub cannot see. And the
catalog names this hub among the products it tells when a thing it
keeps changed (`orrery.entities.changed`), so the look runs at once and
the hub's clock is only the net.

A tracker mirror reads a ticket when its tracker says it changed. Point
the tracker's webhook (Jira: issue created, updated, and deleted) at the
estate's broker, and have the forwarder send each as one event of type
`vantage.tracker.changed` with data `{ "site": "<tracker url>", "keys":
["<ticket key>", ...] }`, at most 1000 keys, from a registered app. Each
live mirror of those tickets' project reads them again by key. Once a
mirror has heard an event in the last day, its interval rests and its
timed read runs every 60 minutes as the net; `mirror.events.missed` in
the worker's log names each change it found that no event did.

## Sprout's chats

Vantage runs no chat of its own (VAN-5033 is retired). Each conversation
runs on a host (`docs/host-contract.md`): in a sandbox of its own on the
shared host, an agent runtime such as Graft whose line the hub holds (see
Jobs an agent runtime runs), or on a machine of its person's. An admin
turns each on in Sprout's settings: `hosts.shared` with `hosts.template`,
the agent template every conversation that names no place runs on, and
`hosts.own_machines`. Picking that template opens it to everyone; an admin
gives each other agent at Admin, Agents and skills (ORC-2008). A person with no place for a chat, on a hub with neither
or without the template, is told Sprout is off for them and which admins
to ask.

What an admin holds Sprout back from in an app, and an older version of a
person's tools that is still switched on, are kept by the runtime. It reads
the first with the conversation (`docs/host-contract.md`), and the second
with the switch (`/api/v1/switches/<template>?person=`), whose answer names
the version and its mark. Graft does both from version 22.32.0. An older
one gives every tool in full, at its newest version.

## Jobs an agent runtime runs

With `JOB_RUNNER` set, the hub fires the jobs an admin installs (VAN-3106)
to the estate's agent runtime, such as Graft. Each fired job runs as a
conversation on the runtime's shared host line (`docs/host-contract.md`,
ORC-0077 point 1):

```json
{ "events": "https://graft-events.example.com/v1/events", "token": "env:JOB_RUNNER_TOKEN", "pages": "https://graft.example.com", "gate": "https://graft-gate.example.com", "reader": "Graft" }
```

| Setting | What it holds |
|---|---|
| `events` | The runtime's events port, where the hub opens live sessions and Sprout's seats |
| `token` | The secret that holds the bearer token the runtime takes from the hub: a stored secret's name or `env:NAME` |
| `pages` | Optional; the runtime's page origin. A person's page load passes through `<pages>/api/consent` there, silently and once, when the runtime holds no grant for them (VAN-3114), and the hub asks the runtime `GET /v1/people/<address>/pass` beside `events` with the same token. Unset, the hub asks nothing and sends nobody |
| `gate` | Optional; the runtime's gate, where Sprout calls a person's outside tools (ORC-0063, ORC-0067). With it, a conversation that opens tells the runtime `POST /v1/live` beside `events`, with the same token, and calls each tool at `<gate>/tools/<id>/call` with the secret the runtime answers. Unset, the hub opens no live session and Sprout holds the hub's tools alone |
| `reader` | The name of the runtime's own agent here; default `Graft` |

#### How long a tool may take

The runtime says how long one call of a tool may take: `timeout_ms` beside
the tool in its answer to `POST /v1/live`, which Graft takes from the
tool's `timeout` from version 24.0.0. The hub waits that long for each
call it makes in a live session, up to 30 minutes.

| Call | How long the hub waits |
|---|---|
| A tool with a `timeout_ms` | That time, at most 30 minutes |
| A tool with none | 60 seconds |
| A person's **Send** on a card, for an act a chat on the shared host holds | Until the runtime answers, at most 30 minutes. The runtime's hold names no time |
| Files pages and file search | 10 seconds, so the page shows |
| The worker's own reads and saves | 60 seconds. It tries again |

A call may be silent the whole time, so everything between has to allow
that. The hub cannot set these; the deployment does:

- **Between the hub and the runtime** (`events` and `gate`), and between
  the gate and the product: a proxy's read or idle limit must be past the
  longest `timeout` on the shelf. A call inside the cluster, service to
  service, has no proxy to change.
- **In front of the hub**: the same, for `/mcp`, where an agent's call of a
  hub tool waits on the outside tool behind it, and for `/api/sprout`,
  where a Send waits. For ingress-nginx, whose own limit is 60 seconds, set
  `nginx.ingress.kubernetes.io/proxy-read-timeout` in `ingress.annotations`.
  A Send cut there still goes, and its card says how it ended; only the
  press shows an error first.
- **The agent's own client** sets its own limit on a hub tool's call.
- **A release** ends a web pod after `web.terminationGracePeriodSeconds`
  (30 by default). A Send still under way then is cut, and its card says it
  may or may not have gone the next time someone presses it. Raise it where
  long sends are common; a pod with nothing under way still stops right
  after its drain.

`packages/hub/src/live/slow-call.test.ts` proves a long call on real
sockets. It waits on the clock, so it runs only by hand:

```bash
VANTAGE_SLOW_CALL_SECONDS=390 bun run test packages/hub/src/live/slow-call.test.ts
```

Each fire is written in the transaction that decides it and started once
that commits: the hub starts a conversation on the job's template and
sends its brief, and a fire started twice is the same conversation. While
the line is down, the fire waits and is tried again with a longer wait
each time. A fire of
a template the runtime does not say it hosts is a refusal, kept with its reason and never started. Set it on the web pods (the
visit's pass) and the workers (the starts).

The runtime needs, in the same estate:

- Its shared host line connected to the hub, and its events port
  reachable from the hub's web pods, taking the token.
- A reader token: an automation token an org admin makes here with the
  agent name `reader`, pinned to one workspace as a viewer. It reads any
  install back, and with a gate each live session
  (`/api/v1/live/<id>`) and each switch on a person's tools
  (`/api/v1/switches/<template>?person=`).
- With `gate`: its gate reachable from the web pods, which send what a person's Send approves, and its
  live port beside `events`. An org admin turns a personal live template
  on for everyone, or installs a workspace one, at Admin, Tools
  (`/admin/tools`). The session's secret is kept only in the memory of
  the pod that runs the conversation.
- For each template, its agent's automation token, made by an org admin
  with `workspace: installs`.
- Its own agent here (`reader`), which tells the hub every template it
  runs, and every tool on its shelf: `PUT /api/v1/runtime/templates`.
  It sends no tool's address, scope, or credential, and the hub keeps
  none. A runtime that tells no shelf leaves Every tool saying so.
  The install form, Start, and
  Agents and skills list what it told, and need no catalog. A runtime older
  than that list tells of none and vets each agent itself: until one
  tells, chats run on the agent an admin picked for Sprout, installed
  jobs run, and no agent can be given or installed here. So the hub and
  the runtime may be updated in either order.

## Checks on a public site

A bundle's public site passes every check before anything leaves
(VAN-3089). One finding holds the whole site: nothing is sent, the run
fails with each finding, and the bundle's stewards hear what failed and
where. Every site passes the built-in checks:

- `outside`: a link to a page the site does not carry, any mention of the
  hub's own address, or a picture, frame, or script drawn from another
  site. A link a reader follows to another site is fine. The site's texts
  for agents (each `.md` and `llms.txt`) are held to the same.
- `secrets`: a private key, or a token in a shape its issuer gives it.
- `render`: a document whose drawing reports an error, or that did not
  draw. A page whose text is missing or empty, or that `llms.txt` does not
  list.

An estate adds its own as commands in `SITE_CHECKS`, on the workers:

```json
[{ "name": "words", "command": ["/opt/checks/words", "--strict"], "timeoutMs": 60000 }]
```

The worker writes the whole site to a new folder and runs the command
with that folder as its last argument. An exit of 0 passes. Any other
fails the site; each line the command prints as `path: message` is a
finding at that path, and any other line is a finding on the site. The
command must be on the worker's image. A publication never names a
check; only the hub's settings do.

## The catalog's inventory

With `CATALOG_PUSH` set, the hub offers its own kinds to the estate's
catalog and pushes what it holds as inventory under them (VAN-3021):
`vantage_workspace`, `vantage_document`, `vantage_guide_page` (a page of
a program's guide, with the features it explains, VAN-5098),
`vantage_registry`,
`vantage_decision`, `vantage_standard` (an edition),
`vantage_standard_line`, `vantage_exception`, `vantage_conflict`,
`vantage_kind`, `vantage_item` (risks, requests, insights, and proposals
among them), `vantage_goal` (a team space's goal, with its period,
progress, parents, and the catalog things it is about),
`vantage_delegation`, and what runs on its own:
`vantage_agent`, `vantage_routine`, `vantage_install` (a job installed in
a workspace, with its mode, settings, the people it serves, and who
turned it on), `vantage_connector`, and `vantage_publication`, and what
the hub holds around its workspaces (ORC-1001): `vantage_run` (every run
it tracks, wherever it ran), `vantage_team`, `vantage_listener` (a
machine that listens to resume sessions), `vantage_token` (by name and
owner, never its value), `vantage_saved_query`, `vantage_guest_link`,
`vantage_bundle`, `vantage_status` (a status edition, never its words),
`vantage_mirror`, and `vantage_scope` (a scope the hub keeps itself), all
in the section Vantage. A workspace carries its kind, owner, scope, and
level, and a team workspace its counts: documents, diagrams, pages,
decision records, work items, files, the bytes it stores, the Sprout
conversations that asked from it, and when it last changed. A personal
workspace is listed with its owner and the jobs installed in it; nothing
else it holds travels. A run names what it was handed only when it worked
a team workspace's items. `packages/hub/src/catalog/coverage.ts` says, for
every table of the hub, which kind holds it, which kind's row it is part
of, or why it has none, and a test fails on a table it does not answer. An item carries its state and labels,
never its text. A thing of another system (a person, the runtime's
`agent_template`, a model) is a field holding its key, such as an
install's `template` or `turned_on_by`, which the catalog's relation
rules join to that system's entry. Every change to one of them queues one
push per organization a few seconds out, so a burst pushes once; a push
that would send what the last one sent sends nothing. A push offers the
kinds, opens a snapshot run under the scope `vantage/<organization>`,
sends every entity in batches of 1,000, and commits, so a thing the hub
no longer holds leaves the catalog. A push the catalog refuses is tried
again three times; one it refuses part of is sent whole on the next
change.

Sprout's use travels as `vantage_sprout_use` (ORC-0071 point 12): one
entity per whole day, in the hub's zone, for each person, workspace,
model, skill, and tool, over the last 90 days. It holds counts only:
turns, tool calls and their errors, tokens, cost, what the cache saved
at the hub's prices (`AI_PRICES` over the list), the wait before a turn
started, and the turns cut short, failed, or stopped; a skill's holds
its uses, and a tool's its calls and the ones that failed. No count reads a conversation. A day once whole never moves,
so a cron at 00:05 hub time pushes each organization once a day, and
the push sends the day just ended. The estate's catalog keeps the
reports over it.

```json
{
  "url": "https://catalog-ingest.example.com",
  "token": "env:CATALOG_SOURCE_TOKEN",
  "approvals": { "blueprint": "it_approval", "person": "{email}", "delegate": "vantage" }
}
```

| Setting | What it holds |
|---|---|
| `url` | The catalog's ingest address |
| `token` | The secret that holds the token of the catalog source registered for the `vantage_*` kinds (and the approvals kind), a stored secret's name or `env:NAME` |
| `approvals.blueprint` | Optional; the estate's approvals kind. With it, what waits on a person is pushed there too: a proposal for its owner, an exception asked of a steward, an open conflict for its stewards, an edition waiting for its steward, and an item waiting on a review, each with `source: vantage`, its approvers, and the hub page to decide it on. Each leaves on the push after it is decided |
| `approvals.person` | How the catalog keys a person, over their email: `{email}` (default) or a template such as `person:{email}` |
| `people.blueprint` | Optional; the estate's kind for people. With it, each kind that names a person offers a relation to it beside the field the estate's relation rule matches on: `members` on a workspace and a team, `owner` on an agent, a run, a token, a listening machine, a saved query, and a guest link |
| `people.members` | Optional, `true` once the estate's catalog keeps `vantage_workspace` and `vantage_team` to their members (ORC-1001 point 4). Only then does a workspace's or a team's row name who belongs, by email: its owner, each person granted it, and each person of a team or the organization granted it |
| `features.feature`, `features.domain` | Optional; the estate's kinds for a feature and a domain of its software (`sw_feature` and `sw_domain` when the block names neither). With `features`, each item relates to the features and the domain its labels name, and each guide page to the features it explains, so a feature's page in the catalog links to its guide page and its open work |
| `approvals.delegate` | Optional; the catalog's delegate for calling the hub as the person who decides. With it, each push declares the row actions `vantage_approve` and `vantage_decline` on the approvals kind, which call `POST /api/v1/approvals/decide` in that person's name. The catalog's admin opens them to approvers, and its source needs the actions grant |

Deciding from the catalog takes the hub's own path, so every rule holds:
an agent is refused, a person who may not decide it is refused, and a
conflict is approved with a ruling and a note, never declined. Set
`CATALOG_PUSH` on the `migrate` job, web pods, and workers.

## The search index

With `INDEX_TARGET=graph-connector`, the worker keeps two Microsoft Graph
connectors equal to what people may open in Vantage (VAN-3084), so
Microsoft 365 Copilot and Microsoft Search find it with the same access:
`vantagedocs` holds pages, decision records, and journal days, and
`vantagework` tracked items. A save reaches them within seconds.

```json
{
  "tenantId": "00000000-0000-0000-0000-000000000000",
  "clientId": "11111111-1111-1111-1111-111111111111",
  "secret": "graph-client-secret"
}
```

| Setting | What it holds |
|---|---|
| `tenantId`, `clientId` | The Entra tenant and the app registration the worker signs in as |
| `secret` | The stored secret holding the app's client secret (default `graph-client-secret`), unless `assertionFile` is set |
| `assertionFile` | Optional; a workload identity token file the app's federated credential trusts, read on every sign-in, in place of a secret |
| `connections` | Optional; each collection's connection `id` (3 to 32 letters and digits) and `name`. Default `vantagedocs` and `vantagework` |
| `inFlight` | Optional; calls in flight per connection, at most 25 (the default) |
| `schemaWaitSeconds` | Optional; how long a push waits for a new schema to be ready before it tries again later. Default 600 |
| `tries`, `backoffSeconds` | Optional; tries per call when Graph throttles or fails (a 429 or any 5xx), default 6, and the first wait when Graph names none, default 2 seconds, doubling up to a minute |

The tenant side is the estate's: an app registration with the Graph
application permissions `ExternalConnection.ReadWrite.OwnedBy`,
`ExternalItem.ReadWrite.OwnedBy`, and `User.Read.All`, an admin's consent, and the connections
turned on for Copilot in the Microsoft 365 admin center once the worker
has made them. Sign-in should carry the object id claim (`oid`), which the
hub keeps on the person. A person who has not signed in since is looked
up by email in the tenant's directory on each pass, by `mail` or
`userPrincipalName`, which is what `User.Read.All` is for; a person no
user or more than one user matches stays out of every access list, and a
workspace with nobody to grant is not indexed. The groups
claim may carry group object ids or display names; the sign-in gate and
team audiences work with either. When a team workspace's audience is one
identity-provider group and the claim carries that group's object id, its
items grant the group itself, which saves keeping a members group for it.
Any other team workspace, a group known by display name among them,
grants a members group the worker keeps equal to its members by object
id. Set the variables on the worker.

Each night (`INDEX_RECONCILE_CRON`) the worker compares both sides: what
Vantage says the index should hold, the hub's record of what it pushed,
and which of those the index says it holds. It queues a push for each
item that is missing, gone, or lost, sends every members group whole
again, and pushes a workspace whose access list changed. An item Graph
gives no answer for after every try is counted unknown
(`index.reconcile.unknown` in the worker's log) and asked again next
pass; the pass finishes the rest. The metrics under Telemetry watch it.

To run the pass now, an org admin's agent calls `vantage_index` with
`run: true` (the `live` group), which queues it for the worker and, called
again, says how it ended. An operator runs it in place, printing its
counts: `kubectl exec deploy/<worker> -- vantage-hub index-reconcile`
(add an org id for one organization).

## Approvals from other systems

With `CATALOG_ASK` set, the Desk shows under Approve what waits on the
reader in the estate's approvals inbox from every system but this hub
(VAN-5013): a catalog run or schedule, an access request, an admin
consent. No page asks the catalog. The hub keeps, for each person, what
`GET /v1/mine/approvals?for=<their address>&rows=50` last answered, and
a worker reads it again:

- when the catalog's event says what waits on them changed: a CloudEvent
  of type `orrery.approvals.changed` with data `{ "people": [<address>, ...] }`,
  sent to `POST /api/v1/events` by an app an admin registered (`POST
  /api/v1/apps`; it needs no kinds), its source `app:<client id>`;
- the first time a page of theirs finds nothing kept (the list says the
  approvals show in a moment);
- every five minutes, as the net. A row the net finds that no event
  named is logged as `catalog.waits.missed`: with no event wired, every
  change is one, and the net is the only way the list moves.

One the person decides leaves their list at once, with no read: straight
after an act the catalog can still list the record, without the act just
run, until it has judged the write. Its event reads the list again then.

A read waits two seconds for the catalog; on a failure the person keeps
the rows of the read before, and with none the list says why.

A row opens in the pane with who asked, why, its round, and its
approvals. Its buttons are the row actions the catalog opens to the
reader on that record. Pressing one calls `POST /api/v1/approvals/act`,
which reads the record again and runs that action in the catalog with
`for` set to the reader, so the catalog judges them as itself would and
the owning system decides. Only a person in a browser acts there; a
token an agent holds is refused. An action that asks for an input the
pane does not draw (anything past text, a switch, or one value of a
list), or a decision the catalog takes only from the person's own
sign-in, sends the reader to the record's own page.

```json
{ "url": "https://catalog.example.com", "token": "env:CATALOG_ASK_TOKEN" }
```

| Setting | What it holds |
|---|---|
| `url` | The catalog's API, where a token from outside is taken |
| `token` | The secret that holds a catalog token whose role holds `actions.list` and `actions.ask`, a stored secret's name or `env:NAME`. The catalog trusts the hub to say who the reader is with it, so keep it to those two |
| `web` | The catalog's own pages, which a person opens signed in. With it, Sprout opens an action's form from there inside a chat (VAN-5109): the hub lets its pages frame that address, and the catalog must let the hub's address frame it (Orrery's `VANTAGE_URL`) |

The estate's catalog names its approvals kind under Access, gives that
kind `approvers` and `requester` relations to its people, and declares
the row actions that decide each system's records. Set `CATALOG_ASK` on
the web and worker pods.

## Calls in a person's day

With `DAY_CALLS` set, Today shows a person who answers or runs a call
queue their calls, the callers the team still owes a call, and a line for
each queue they run. The hub reads the catalog of `CATALOG_ASK` with `for`
set to the reader, so the catalog decides which calls, customers, and
contacts each person sees. A person on no queue sees no lane.

```json
{
  "call": "queue_call",
  "queue": "call_queue",
  "customer": { "kind": "store", "relation": "store", "said": "confirmed_store", "noun": "store" },
  "contact": { "kind": "store_contact", "relation": "contact", "customer": "store" },
  "none": "no_store",
  "name": "name_caller",
  "facts": [
    {
      "label": "Open ticket",
      "icon": "flag",
      "kind": "ticket",
      "title": "summary",
      "filter": { "and": [{ "relation": "store", "target": "{customer}" }, { "field": "status", "op": "neq", "value": "done" }] },
      "at": "created_at"
    }
  ]
}
```

| Setting | What it holds |
|---|---|
| `call`, `queue` | The kinds of a call and of a queue |
| `customer` | The kind of a customer, the call's relation to the one the catalog worked out, its relation to the one a person said (`said`, which wins), and what a customer is called in one word (`noun`) |
| `contact` | The kind of a customer's people, the call's relation to the one who called, and theirs to their customer. Optional |
| `none` | The call's yes or no field that says the caller is no customer. Optional |
| `name` | The action that names a caller, on a call, with the inputs `customer`, `contact`, and `none`. Without it nobody is asked who called |
| `facts` | At most six things a call's card says of the customer: the words, an icon (`monitor`, `flag`, `page`, or `users`), the kind and the filter that finds it, with `{customer}` for the customer's key, and the field for its words (`title`) and its time (`at`). `bad` shows it red. `teams` keeps it to the queues of those teams |

The fields the hub reads are the same in every catalog:

| On | It reads |
|---|---|
| A queue | The relations `agents` and `owner`, to the people who answer and run it, and `team`; `hours`, a list with one line for each stretch it is open (`mon 08:00-17:00`), by the hub's clock; and `holidays`, a list of the days it is closed (`2027-01-18`) |
| A call | `started_at`, `answered_at`, `ended_at`, `talk_seconds`, `caller_number` (with its country code), `outcome` (`answered` or `unanswered`), `voicemail` (`left` when there is one), `voicemail_seconds` (how long it is), and `repeat` (`repeat` when the number called before) |
| A call, on the way back | `callback`: `open` while the caller is owed a call, then `called_back`, `emailed`, or `caller_returned`, or a word for one that lapsed; `returned_at` and `returned_talk_seconds` |
| A call's relations | `queue`, `agents` (who took it), `rang` (whom it rang), and `returned_by` |
| A customer | `phones` and `shared_phones`; a contact, `phones` and `emails` |

A queue's `hours` and `holidays` fill in when the desk is open, in its
Playbook. The desk keeps its own answer until the one who runs it takes
them, and that person is told of a holiday the desk does not keep 60 days
before it. A desk with more queues is open while one of them is, and
closed on a day that each queue with holidays names.

The Desk's customers come from the same setting. A request is a customer's
when its asker's address is one of a contact's `emails`, and, with
`DESK_MAIL` set, when that address last wrote as one of the customer's
people. So fill `emails`, and set `contact`: without them a request shows
under the name of its asker, and a call is never tied to a ticket. An
answer to the one who called, on their own request, answers their call.

A missed call is owed for four days. The day is read again each minute
while the person has it open, and it is as fresh as the catalog's own
read of the phone system. Set `DAY_CALLS` on the web and worker pods.

## Customer mail on a desk

With `DESK_MAIL` set, the Desk shows the mail a customer sent to one of
its people, until someone on the desk writes back to that customer. The
hub reads the catalog of `CATALOG_ASK` with `for` set to the reader, and
keeps none of it. The catalog holds who wrote, when, and the subject; the
words stay in the mailbox.

```json
{
  "mail": "customer_mail",
  "customer": { "kind": "store", "relation": "store" },
  "contact": "contact",
  "filter": { "field": "kind", "op": "eq", "value": "support" },
  "unnamed": { "field": "guess", "op": "eq", "value": "store" }
}
```

| Setting | What it holds |
|---|---|
| `mail` | The kind of a mail |
| `customer` | The kind of a customer, and the mail's relation to it. A mail tied to no customer is shown only where `unnamed` holds |
| `contact` | The mail's relation to the person at the customer. Optional; its title is the name a row shows |
| `filter` | A catalog filter that holds for customer mail alone. Optional |
| `unnamed` | A catalog filter that holds for mail from a customer the catalog cannot name yet, such as one it guessed the kind of. It is asked only of mail tied to no customer. The Desk shows such a mail by the address it came from, and counts it in the desk's numbers, but in no one customer's. Optional; unset, mail tied to no customer is not shown |

The fields of a mail are the same in every catalog: `message_id` (the
mail's own Message-ID, in its angle brackets), `received_at`, `direction`
(`inbound` or `outbound`), `sender`, `outside` (the addresses outside the
organization it was sent to or came from), `mailboxes` (the addresses of
the organization it reached, or was sent from), and `subject`. Push sent
mail too: it is how the hub knows a mail was answered.

A person brings a mail to the desk in one press, and the hub then reads
its words and its files from their own mailbox, as them, through the gate
of `JOB_RUNNER`. That needs a personal template that reads
`graph.microsoft.com`, switched on, and the person's own sign-in. A mail
that reached only the desk's shared mailbox becomes a ticket even when no
tool of theirs can open that mailbox; the ticket says where the words are.
A mail nobody answers leaves the list after ten days. Someone who chose it
has their own customer mail brought by itself, which the worker does every
five minutes. Set `DESK_MAIL` on the web and worker pods.

## Who is free on a desk

The Team page of a desk says whether each person is free, on a call,
away, or off. From `DAY_CALLS` it knows the calls each took today, and
the one they are on when the catalog holds a call that was answered and
has no `ended_at` yet. With `DESK_PRESENCE` set it also reads what the
phone system says of each person:

```json
{ "presence": "presence" }
```

The fields of that kind are the same in every catalog: `address` (the
person's email), `status` (`free`, `call`, `busy`, `away`, or `off`),
`since` (when it last changed), `back` (the first day they work again,
when they are off), and `read_at` (when the phone system was last read).
A status read more than 15 minutes ago is ignored. The hub reads the
catalog with `for` set to the reader, and keeps none of it. Without this
setting, someone is free while they had the hub open in the last 15
minutes. Set `DESK_PRESENCE` on the web pods.

## The numbers of a desk

A desk's numbers need no setting: they are worked out from its requests.
With `DAY_CALLS` set they also count its phone queues' calls, and with
`DESK_MAIL` set they show how much customer mail reaches the desk's own
address. The page sets 30 days beside the 30 before them, draws the mail
over 12 weeks, and lets a person look back five times 30 days more. A
call or a mail the catalog no longer holds is not counted, so the
catalog keeps them for 8 months to answer all of it. The worker sends
the numbers to whoever asked for them at 8:00 on the first of each
month, as any notice is sent.

## Behind a front door

With `AUTH_MODE=proxy` every page and the browser API take the person from
the front door's headers, so only the door may reach them. Agents never
pass the door: route these paths around it, and strip any
`X-Forwarded-User`, `X-Forwarded-Email`, `X-Forwarded-Groups`, and
`X-Forwarded-Photo` a caller sent on them.

When a person's sign-in at the door runs out while a page is open, the app
opens `/signin?return=<page>`. The door must answer a page with its own
sign-in and a script's request with a 401. Once the door lets the person
through, the hub sends them straight back to the page they were on.

A door that knows each person's photo names it in `X-Forwarded-Photo`:
the first 32 hex digits of the bytes' SHA-256, a dot, and the picture's
extension (`jpg`, `png`, `gif`, `webp`), or empty for a person who keeps
none. With `PROXY_PHOTO_URL` set, a name the hub does not keep for the
person is fetched from `PROXY_PHOTO_URL/<name>`, off the request's path,
and kept only when the bytes hash to the name; an empty name takes the
person's photo away. Every face of theirs then draws it. Each fetch is
logged as `photo.read` with `source: door` and its outcome; one that fails
is asked again after ten minutes.

| Path | Why it skips the door |
|---|---|
| `/mcp` | Bearer tokens only (Vantage tokens, or the issuer's with `OIDC_API_SCOPE`) |
| `/auth/device`, `/auth/device/token` | Start and poll of `vantage login`; the approve page stays behind the door |
| `/.well-known/oauth-protected-resource`, `/.well-known/oauth-protected-resource/mcp`, `/.well-known/oauth-authorization-server`, `/oauth/register`, `/oauth/token` | Agents that sign in through the hub call these from their own servers; `/oauth/authorize` stays behind the door, where the person approves |
| `/api/v1/` and below, with `Authorization: Bearer` | Modules, the laptop's working copy, scripts, and a session's own report of its run (its run key, `Bearer vrk_<key>`, on `/api/v1/session/`); bearers only, and a request without one stays behind the door |
| `/api/v1/uploads/` and below | An agent's shell sends one file to the upload address a refusal of a path gave it (`curl -T`), with no bearer: the address is signed, takes one file, and lasts an hour |
| `/api/v1/connector/` and below | Connector runners; only connectors' app tokens from the issuer |
| `/api/v1/connector-pool/` and below | The shared pool; only the pool app's token from the issuer |
| `/unfollow/` and below | The stop link in a request's email, for people who may have no sign-in: the address is signed, ends one person's watch of one request, and shows nothing |
| `/solved/` and below | The yes and no links in the email that says a request is resolved, and the rating after a yes, for people who may have no sign-in: the address is signed, answers for one person on one request, acts only on a press, and shows nothing of the request |
| `/healthz`, `/readyz` | Health checks |
| Any path, with `Authorization: Session` | Sprout's pane inside Word, Excel, PowerPoint, and Outlook, which carries the person's own hub session there; the hub opens it itself, and signs in no one when it does not open |
| `/beside` | The page of Sprout's panel beside another app (`MEMBER_ORIGINS`), which holds no one's data and draws its own sign-in; `/beside/signed-in`, where that sign-in ends, stays behind the door |
| `/office/pane`, `/office/send`, `/office/commands`, `/office/manifest.xml`, `/office/outlook.xml`, `/icon-192.png`, `/icon-512.png`, `/app/` and below, `/app.css`, `/telemetry.js`, `/api/telemetry` | The pane's pages, its Office and Outlook manifests, their icons, the app's built files, and the browser's telemetry, which hold no one's data; `/office/signed-in`, where the app's window signs the person in, stays behind the door |

## Telemetry

With `OTEL_EXPORTER_OTLP_ENDPOINT` set the hub exports spans and metrics.
Each process is an instance of its own: `service.instance.id` is its host's
name, which in a cluster is the pod's, so a metrics store keeps one series
for each pod and two pods never write over each other. A dashboard adds a
counter up across instances. For a gauge each process reports for itself,
it adds up only the instances that
reported in the last minute or two, because a pod that is gone leaves its
last value behind for as long as the store looks back. A gauge of what
the whole hub holds (the queue, the read models, spend, plans) comes from
one process at a time, web or worker: the others send none, and when that
process stops another takes over at its next export, within a minute and a
half. A chart of one takes the highest across instances, so a change of
process never shows as a double.
`OTEL_RESOURCE_ATTRIBUTES` names another instance where two processes
share a host. Every request is a span named by its route pattern. What the load ledger
times reaches the metrics by the minute (VAN-6005), each in seconds:

| Metric | By |
| --- | --- |
| `http.server.request.duration` | `http.route`, `http.request.method`, `http.response.status_code` |
| `vantage.agent.call.duration` | `tool`, `outcome` (ok, error) |
| `vantage.job.duration` | `task`, `outcome` (done, failed) |
| `vantage.job.wait.duration` | `task`: from when the job was due until a worker took it |
| `vantage.files.duration` | `operation` (put, get, size, delete, list), `outcome` |
| `http.client.request.duration` | `server.address`, `outcome` (ok, error, throttled) |
| `vantage.work.part.duration` | `area` (people, agents, in, jobs), `part` (db, pool, files, render, search, outbound, own; pool is the wait for a free database connection) |

No metric names a person, an agent, a token, or a workspace; the Load page
answers who. Beside them: `vantage.build_info` (1, with `version`) and
`vantage.settings.changes` (by `setting`), which a dashboard draws as marks
where the hub changed; `vantage.jobs` (by `task` and `outcome`); and
`vantage.jobs.due` (queued jobs whose time has passed). With a gate,
`vantage.live.sessions` counts each live session the hub asked the
runtime for, by `outcome` (opened, failed), and `vantage.live.calls` each
call Sprout made to a tool there, by `state` (succeeded, failed, waiting,
ended, unreachable). The log keeps each as `live.opened`,
`live.open.failed`, and `live.call` with the tool and how long it took,
never a call's inputs or its answer. `vantage.sprout.messages.beside` counts
each message written in Sprout's panel beside another app, by `app` (its
host). `vantage.sprout.acts` counts each
act of Sprout's that waited for its person's Send, by `outcome` (held,
sent, cancelled, failed) and `via` (hub, gate). The log keeps each as
`sprout.act.held` and `sprout.act.settled` with the tool, never what the
act would send; `sprout.act.retry` is a Send that could not be tried and
left its card waiting, `sprout.act.send.failed` one that broke, and
`live.act.answered` the runtime hearing a yes or a no.

Three counters say who tries to get in, and who should not have:

| Metric | By |
| --- | --- |
| `vantage.auth` | `outcome` (ok, refused, expired, revoked), `surface` (api, mcp, browser): one for each caller that showed a key or a session |
| `vantage.refusals` | `reason` (unsigned, forbidden, limited, cross_site, passcode, guest_link, device_code, sign_in_code, refresh_reused, stop_link): one for each request the hub turned away |
| `vantage.abuse.suspected` | `kind` (keys, passcode, probing): one each time the hub believes someone is guessing |

`vantage.request.notices` counts the emails that told someone a step of a
request, by `outcome` (sent, failed). The log keeps each as
`notify.person.end`, `item.unfollow` each press of a stop link, and
`item.solved.pressed` and `item.rated.pressed` each answer given from an
email.

The log keeps each refused key as `auth.refused`, with the address, the
surface, why, and whose key it was when it was a real one that had ended,
never the key. It keeps each guesser as `abuse.suspected`, and so does the
audit log. Alert on three things: any `vantage.abuse.suspected`; refused
sign-ins at ten times the day's own rate for five minutes; and an
`auth.refused` whose outcome is `revoked`, because somebody still holds a
key that was taken away.

A conversation on a host (a person's machine, or the shared host) times
its start from the person's ask: `vantage.sprout.host.ready` until the
host says it is open, and `vantage.sprout.host.first_word` until the
agent's first word. Both carry `host` (machine, shared) and `template`,
and are kept once each time a conversation opens or comes back on its
host. The estate sets its bar for each in its own alert rules.

The worker's one-turn helpers run Claude Code, which sends its own token and cost metrics
(`claude_code.token.usage`, `claude_code.cost.usage`) to the same endpoint,
with `host.name` set to `OTEL_SERVICE_NAME` (`vantage-hub` unset). A pool of model accounts that
several services share counts each one's draw by that name. They carry no
account or session.

An estate whose metrics store scrapes instead of taking OTLP runs an
OpenTelemetry collector beside the hub that takes OTLP and serves a
Prometheus endpoint.

While `INDEX_TARGET` is set, the search index adds `vantage.index.lag`
(seconds since the oldest change the index has not taken),
`vantage.index.waiting` (changes waiting for another try after a refused
push), `vantage.index.pushes` (by `outcome`: put, removed, failed), and
`vantage.index.items` (the last nightly count, by `collection` and
`side`: vantage, ledger, held). Alert on each: the lag past five minutes,
changes waiting for half an hour, and counts that differ across two
nightly checks.

## Scaling notes

- Rate limits are per pod. Two web pods double the effective guest-link and
  push limits; set them with that in mind.
- Live updates fan out through Postgres `LISTEN` and `NOTIFY`; no extra
  service is needed.
- Sprout's chats scale with the shared host's sandboxes and people's own
  machines, never with the hub's pods. One person holds at most
  `SPROUT_HOSTED_PER_PERSON` open on the shared host at once.
- Rendering is CPU bound and runs on the worker's render threads, once per
  version and again when a bound source changes what the picture shows; an
  overlay whose inputs match the last render draws nothing. One document's
  views are drawn across all the worker's render threads, so a worker's
  CPU limit is how fast a large save draws. A view's SVG and PNG and the
  standalone HTML are made on first request. Readers get the stored
  bundle's shell as written, with a 304 when their copy is current, and
  each view's entry from `/api/bundle/view`, which their browser keeps for
  the entry's digest. Opened, folded,
  zoomed, and depth pictures are laid out by the reader's browser from the
  bundle's layout kit, in a worker loaded from `/engine.js`.
- A render records the drawing that made it: a digest of the code and
  files that shape a picture (the model, layout, and render packages, the
  hub's render tasks, and the locked dependencies). A release that leaves
  them as they were keeps every picture. Opening a document made by an
  older drawing queues its redraw, so after an upgrade that changes the
  drawing every document a reader opens is drawn again, even when an old
  worker took the upgrade's own redraw jobs during the rollout.
- A save lays out only the views it changed: every other view is taken from
  the document's last render. Until the new version's pictures are stored,
  readers see the last drawn version with a "Drawing your change" note,
  and the view on their stage laid out by their own browser from the new
  version's kit (`/api/bundle/kit`).
- `render.picture` logs `ranges` (views drawn side by side) and `redrawn`
  (ranges drawn again because the last render's centres no longer held).
- Watch `vantage.render.first_picture.duration` (from a save until its first
  picture is stored) against the 4 s target and the 1 s objective, and
  `vantage.render.pass.duration` by `trigger` for each render.
- Throughput scales with worker threads and pods; the job table hands each
  job to one worker, and one queued overlay per document absorbs a burst of
  source runs.
- `scripts/bench/save.ts` saves a document, then edits its views one at a
  time, and prints each save's time to its picture and to its whole render;
  `scripts/bench/render.ts` measures a render at a given number of observed
  entities through the hub itself; `scripts/bench/load.ts` runs readers,
  live streams, MCP clients, authors on a shared document, and pushing
  sources against a running hub at once; `scripts/bench/load-saves.ts`
  saves a 160-view document from several agents while readers fetch its
  bundle, and prints each save's time until a reader is served its picture.
  CI runs a small version through `scripts/bench/load-compare.ts`: the last
  release and this build take turns on the same runner, three rounds each,
  and the build fails when the median of its rounds' p95 passes 1.25 times
  the release's. A shared runner's speed swings from run to run, so a fixed
  limit in seconds would judge the machine, not the change. A speed target
  is measured on data the shape and size of real use, not on CI.
- `packages/hub/src/scenario/` is the hub's scenario (DEV-3004), run as
  the hub's `scenario` command or as `scripts/scenario/scenario.ts`. `counts.ts`
  reads a hub's newest census as an admin and writes its shape: people,
  each workspace's items, events, and documents, records, comments, links,
  how large an event's text is, and how many events are notes. It is
  counts only; no name or record crosses. The scenario fills a shape,
  times a scale, straight into a hub's database in bulk, never one call at
  a time through the API, in every environment and every load test:
  people, workspaces with a work kind and a roadmap kind, items with a
  year of history (filed, moved along their lifecycle, held while they
  are worked, linked to roadmap items, noted, and watched), documents with
  pages, comments, and decision records. Every name and word is made up.
  Each item's row is the hub's own fold of its events, and every event
  takes its feed position in the order of its time. The hub may run while
  it fills: the fill marks where its events start, as every write does,
  builds the read models again from the feed once they are in, and leaves
  the documents' renders and each space's lists queued for the worker. It
  fills the database of a hub that runs (`--database-url`), or starts one
  on a database of its own (`--server`, `--database`) and stops it once
  every document is drawn. The speed bench fills its own hub with it. Ten
  million events fill in about six minutes on one laptop: two for the
  items and their events, the rest building the read models again. A
  census also keeps how uneven its hub is, as numbers: how long items'
  histories run, how many items each person holds, how many parts a
  parent item has, how deep an item sits under its parents, and how long
  bodies are, each at its tenth, half, ninetieth and ninety-ninth share
  and its largest. A shape carries them, and a fill makes its hub as
  uneven, around the shape's own totals.
- Speed is measured on one machine, never on a hub people use and never
  on a copy of one (VAN-0012, VAN-0020): item events and old months are
  kept forever (VAN-3006, VAN-3122), so a test cannot write into a live
  hub, and a hub's data stays in its own estate. `bun
  scripts/bench/speed.ts` starts a Postgres of its own in Docker, held to
  the busiest hub's database cores, builds a hub of made-up data to the
  estate's shape (the counts reader writes it to
  `~/.config/vantage/speed-shape.json`), and runs the hub from the
  checkout in the deployed shape: two web processes and a worker, each
  with its share of the connections. A relay holds each trip to the
  database as long as one takes on the busiest hub, and the stand-in for
  the runtime and its gate (`scripts/bench/outside.ts`) gives each
  person's Timeline a made-up day of mail, meetings, and chats, each call
  waiting as long as production's gate calls do (the load model's
  `outside`, from `model.ts --gate <host>`). `--trace` loads one person
  and says why each surface is slow, how much of a caller's wait is the
  wire and how much is left to tune, and, when it traces every surface,
  how many loads a second the hub could answer; a plain run loads 200 people and
  their agents (`--people 1,10,200` for each level), with bulk redraws
  beside them, and keeps p50, p95, and p99 for each surface;
  `--people 500` and `--people 1000` measure the room past the bar
  (VAN-0012): they are never the bar, they run on a hub of their own, the
  same shape held by a thousand people, and each says what ran out first
  (the database's processor, its connections, the trips to it, or one of
  Vantage's own processes) and whether the bench met a limit of its own.
  `--cores` and `--webs` ask the same of a larger database and of more web
  processes. The people are readied once, on the kept hub, and their Inbox
  and Today with them, as on a hub people work from each day; so a run
  only measures, and takes about two minutes. It lets the hub warm up for
  20 seconds it does not count, takes every place of the machine's test
  pool while it measures, and on macOS runs as a job of its own, since
  the system slows what an agent starts by an amount that changes;
  `--browser` times every page whole in Chromium as one person, until
  every panel holds its data, with the request that ended last, over a
  second relay that holds each request for the wire, and splits the
  slowest load into the wire, the hub, and the browser. `--tier`
  picks one of three sizes (VAN-0016): `1x`, the shape as counted and the
  default, `10m`, ten million events, and `10x`, ten times the shape; a
  larger size is measured only once 1x meets every target, and there is no
  100x. Each tier keeps its own made-up hub in the bench's Docker volume,
  filled once, and every run starts from a fresh copy of it.
- The witness is the busiest hub's own load ledger, read where it runs
  with an admin's key: `bun scripts/bench/witness.ts --hub <url>` puts
  each surface's p50, p95, and p99 for the people who used it in the
  window beside the bar, and one request's trips, the database's own
  time, and Vantage's own time beside its budgets. It ranks the surfaces
  by what a fix would give people back, and names those with less left
  to tune than one round trip on the wire. It loads nothing and copies
  nothing.
- The wire is the part of a wait Vantage cannot tune: the distance and
  the network between a caller and the hub. `bun scripts/bench/wire.ts
  --hub <url>` measures one round trip from where it runs, on `/healthz`
  alone, and `--write` keeps it in the load model for the runs above.
  Each answer to a signed-in caller carries `Server-Timing: hub;dur=<ms>`,
  the hub's own part of the wait up to its first byte, so a browser's
  network panel, or any client, reads the wire as what is left.
- `scripts/bench/access.ts` times the check that hides restricted,
  unbundled, and sensitive documents (VAN-2012, VAN-3049) at the three
  sizes of ORC-1009 (`--size small|medium|large`). It seeds an
  organization of that size straight into a database of its own, then
  times a read of one document, a list, a count across workspaces, and a
  search through the hub's own functions, each beside the same read with
  no check. Every read joins the reader's access view once, so the check
  grows with folders and workspaces, not documents.
