/**
 * Hub configuration: environment variables validated by a schema. The
 * process refuses to start on a missing or malformed value and says which.
 */
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { cronProblem } from './worker/cron.ts';
import { AgentSetupSchema } from './agents.ts';
import { zoneProblem } from './day.ts';
import { BROKERS } from './events/brokers/index.ts';
import { CatalogAskSchema, CatalogPushSchema } from './catalog/setting.ts';
import { DayCallsSchema } from './day/calls/setting.ts';
import { DeskMailSchema } from './service-desk/mail-setting.ts';
import { DeskPresenceSchema } from './service-desk/presence-setting.ts';
import { JobRunnerSchema } from './jobs/runner.ts';
import { LanesSchema } from './worker/lanes.ts';
import { AREAS } from './load/work.ts';
import { ROLES, type Role } from './db/shares.ts';
import { vaultProblem } from './drop/azure.ts';
import { PricesSchema } from './revise/prices.ts';
import { CommandChecksSchema } from '@vantage/publish';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

/** An https origin a content security policy can name, with every host under it where it starts `*.`. */
const PREVIEW_ORIGIN = /^https:\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/i;
const list = z
  .string()
  .default('')
  .transform((v) => v.split(',').map((o) => o.trim()).filter(Boolean));

const int = (min: number, fallback: number) => z.coerce.number().int().min(min).default(fallback);

/** Milliseconds for each kind of work, as `people=5000,agents=10000,...`: every kind named once, each 100 ms or more. */
const byArea = (fallback: string) =>
  z
    .string()
    .default(fallback)
    .transform((v, c) => {
      const out: Partial<Record<(typeof AREAS)[number], number>> = {};
      for (const pair of v.split(',').map((x) => x.trim()).filter(Boolean)) {
        const [k, n] = pair.split('=').map((x) => x.trim());
        const ms = Number(n);
        if (!(AREAS as readonly string[]).includes(k ?? '') || !Number.isInteger(ms) || ms < 100) c.addIssue({ code: 'custom', message: `${pair}: a kind of work (${AREAS.join(', ')}) and a whole number of milliseconds, 100 or more` });
        else out[k as (typeof AREAS)[number]] = ms;
      }
      const missing = AREAS.filter((a) => out[a] === undefined);
      if (missing.length) c.addIssue({ code: 'custom', message: `no limit for ${missing.join(', ')}` });
      return out as Record<(typeof AREAS)[number], number>;
    });

/** The most processes of each role the hub runs, as `web=6,worker=2`: every role named once, at least one web. */
const processes = z
  .string()
  .default('web=2,worker=2')
  .transform((v, c) => {
    const out: Partial<Record<Role, number>> = {};
    for (const pair of v.split(',').map((x) => x.trim()).filter(Boolean)) {
      const [k, n] = pair.split('=').map((x) => x.trim());
      const count = Number(n);
      if (!(ROLES as readonly string[]).includes(k ?? '') || !Number.isInteger(count) || count < (k === 'web' ? 1 : 0)) c.addIssue({ code: 'custom', message: `${pair}: a role (${ROLES.join(', ')}) and a whole number of processes, at least one web` });
      else out[k as Role] = count;
    }
    const missing = ROLES.filter((r) => out[r] === undefined);
    if (missing.length) c.addIssue({ code: 'custom', message: `no count for ${missing.join(', ')}` });
    return out as Record<Role, number>;
  });

/** An amount in US dollars, a cent or more. */
const money = (fallback: number) => z.coerce.number().min(0.01).max(1_000_000).default(fallback);

/**
 * The cores this process may use: the container's CPU limit (cgroup v2
 * `cpu.max`) where there is one, else the machine's.
 */
export function availableCores(cpuMax: string | undefined, machine: number): number {
  const [quota, period] = (cpuMax ?? '').trim().split(/\s+/);
  const limit = quota && quota !== 'max' && period ? Math.ceil(Number(quota) / Number(period)) : undefined;
  return Math.max(1, Math.min(machine, limit !== undefined && Number.isFinite(limit) ? limit : machine));
}

function readCpuMax(): string | undefined {
  try {
    return readFileSync('/sys/fs/cgroup/cpu.max', 'utf8');
  } catch {
    return undefined;
  }
}

/** Render threads when RENDER_THREADS is unset: one per core, at most eight. */
export const DEFAULT_RENDER_THREADS = Math.min(8, availableCores(readCpuMax(), navigator.hardwareConcurrency));

export const ConfigSchema = z
  .object({
    DATABASE_URL: z.string().min(1),
    /** A read replica (or a pooler in front of the replicas) for reads that tolerate lag; unset reads the primary. */
    DATABASE_READ_URL: z.string().min(1).optional(),
    /** How the hub signs in to Postgres: `password` uses the one in the URL; `azure` uses an Entra token for the pod's workload identity as the password, so the URL carries the user and no password. */
    DATABASE_AUTH: z.enum(['password', 'azure']).default('password'),
    PUBLIC_URL: z.url().transform((u) => u.replace(/\/$/, '')),
    AUTH_MODE: z.enum(['oidc', 'proxy', 'none']).default('oidc'),
    OIDC_ISSUER: z.url().optional(),
    OIDC_CLIENT_ID: z.string().min(1).optional(),
    OIDC_CLIENT_SECRET: z.string().min(1).optional(),
    /** A file holding a signed token the issuer trusts as the client's credential (a Kubernetes workload identity token for Entra), read on every use; instead of OIDC_CLIENT_SECRET. */
    OIDC_CLIENT_ASSERTION_FILE: z.string().min(1).optional(),
    OIDC_GROUPS_CLAIM: z.string().min(1).default('groups'),
    /** The scope the hub exposes at the issuer (Entra: "access_as_user"). Set, every bearer route also takes access tokens the issuer signs for the hub with it, so an agent or a module acts as the person, under any AUTH_MODE but none. */
    OIDC_API_SCOPE: z.string().min(1).optional(),
    /** The hub's application URI at the issuer, accepted as an audience beside OIDC_CLIENT_ID; default api://<OIDC_CLIENT_ID>. */
    OIDC_API_AUDIENCE: z.string().min(1).optional(),
    /** The claim that names a person the same in every token the issuer signs, for any app: "oid" on Entra, whose sub differs per app (VAN-2006). */
    OIDC_PERSON_CLAIM: z.string().min(1).default('sub'),
    /** The claim that carries the person's object id in the identity provider ("oid" on Entra), which a search index's access list names them by (VAN-3084). */
    OIDC_OBJECT_ID_CLAIM: z.string().min(1).default('oid'),
    /** Groups (comma separated) a person must be in to sign in, from the OIDC groups claim or the front door's groups header; empty lets everyone the issuer signs in. */
    SIGN_IN_GROUPS: list,
    /** Where the front door serves a person's photo by the name it sends in X-Forwarded-Photo (AUTH_MODE=proxy); unset, a sign-in through the door keeps no photo. */
    PROXY_PHOTO_URL: z.url().optional(),
    /**
     * How many proxies stand in front of the hub and add the address they saw
     * to X-Forwarded-For. The caller's address is read past exactly that many,
     * so one a caller made up is never believed. 0 when callers reach the hub
     * directly.
     */
    TRUSTED_HOPS: int(0, 1),
    /** A header the edge in front of the hub sets to the caller's address, over anything the caller sent; read before the hops. */
    TRUSTED_ADDRESS_HEADER: z.string().regex(/^[A-Za-z0-9-]+$/, 'must be the name of one header').optional(),
    /** Who may make team workspaces: everyone, or only admins and the people an admin lets. */
    TEAM_WORKSPACES: z.enum(['everyone', 'granted']).default('everyone'),
    /** Publications run only once an admin approves them, and again after their destination changes. One that carries a key always does. */
    PUBLICATION_APPROVAL: bool.default(true),
    /** Connectors push only once an admin approves them, and again after their kind, client, or settings change. One the shared pool runs always does. */
    CONNECTOR_APPROVAL: bool.default(true),
    /** The issuer that signs connectors' app-only access tokens; default OIDC_ISSUER. Unset with no OIDC_ISSUER, no connector can sign in. */
    CONNECTOR_ISSUER: z.url().optional(),
    /** The audience a connector's token must name; default OIDC_API_AUDIENCE, else api://<OIDC_CLIENT_ID>. */
    CONNECTOR_AUDIENCE: z.string().min(1).optional(),
    /** The app role a connector's token must carry (Entra: an application permission on the hub's app). */
    CONNECTOR_ROLE: z.string().min(1).default('Vantage.Connector'),
    /** The app role a module's own token carries; its kinds are the ones an admin registered for its client. */
    MODULE_ROLE: z.string().min(1).default('Vantage.Module'),
    /** The app role that makes an app the shared connector pool, which leases the runs the hub schedules. */
    CONNECTOR_POOL_ROLE: z.string().min(1).default('Vantage.ConnectorPool'),
    /** The shortest interval, in minutes, a connector may run on in the pool. */
    CONNECTOR_MIN_EVERY_MINUTES: int(1, 5),
    /** The most connectors one workspace may hold. */
    CONNECTOR_MAX_PER_WORKSPACE: int(1, 20),
    /** The listener on each person's machine (ORC-1027): false quiets every one, and only an admin's setting on the hub turns it on again (ORC-0076). */
    LISTENERS: bool.default(true),
    /** Guest links for people without an account; false turns off making and opening them everywhere. */
    GUEST_LINKS: bool.default(true),
    SESSION_SECRET: z.string().min(32, 'SESSION_SECRET needs at least 32 characters'),
    SECRETS_KEY: z.string().min(32, 'SECRETS_KEY needs at least 32 characters'),
    BLOB_DRIVER: z.enum(['fs', 'azure']).default('fs'),
    BLOB_PATH: z.string().min(1).default('./data/blobs'),
    AZURE_BLOB_URL: z.url().optional(),
    /** The vault a secret typed on a step card goes to, such as https://example.vault.azure.net (VAN-2044). Unset, no step asks for a secret. */
    SECRET_DROP_VAULT: z.url().optional(),
    /** That vault's resource id, which names where one person is given the read of one secret. */
    SECRET_DROP_VAULT_ID: z.string().min(1).optional(),
    /** How long a typed secret is kept before the hub takes it away, in minutes. */
    SECRET_DROP_MINUTES: int(5, 60),
    WORKER_EMBEDDED: bool.default(false),
    /** Each answer carries its own measurement in `x-vantage-trace`: its time, trips, parts, and statements. Only the speed bench's trace turns it on; never a hub people use. */
    LOAD_TRACE: bool.default(false),
    /** How often each process stores what its load ledger noted, in milliseconds. The speed bench stores each second, so a level reads its own counts; a hub people use keeps the minute. */
    LOAD_STORE_MS: int(100, 60_000),
    PORT: int(1, 4848),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    FRESHNESS_DAYS: int(1, 7),
    RETENTION_VERSIONS: int(1, 50),
    /** Days a disabled workspace waits before the purge job removes it. */
    PURGE_GRACE_DAYS: int(0, 30),
    /** The estate's time zone, an IANA name (America/Chicago). Every day, month, and clock time the hub works out for itself is read in it: a record's Last updated when a write leaves it out, an import's dates, a published copy's date, the dates and times on pages and text answers, every schedule's wall clock, and the day and month an AI token limit resets on. */
    TIME_ZONE: z.string().min(1).default('UTC'),
    /** Days ahead a work item's due date counts as due soon: today and the days after it, in TIME_ZONE. */
    DUE_SOON_DAYS: int(0, 3),
    /** The estate's device authority, its root certificates as PEM: with it, Tender may tell how the computers people run chats on are doing. Unset, the hub takes no device. */
    DEVICE_CA: z.string().includes('-----BEGIN CERTIFICATE-----').optional(),
    /** Where in a device's certificate its id and its person's address are, tried in order: cn, email, upn, dns, uri, or uri:<scheme>. */
    DEVICE_ID_FROM: z.string().min(1).default('cn'),
    DEVICE_PERSON_FROM: z.string().min(1).default('email,upn'),
    /** Five-field cron for the nightly review of every workspace, read on the wall clock in TIME_ZONE. */
    REVIEW_CRON: z.string().min(9).default('0 3 * * *'),
    /** Five-field cron for the daily pass that tells people what became due soon or overdue (VAN-6001), read on the wall clock in TIME_ZONE. */
    DUE_NOTICE_CRON: z.string().min(9).default('0 7 * * *'),
    /** Five-field cron for the nightly pass that compares the search index with Vantage and mends it (VAN-3084), read on the wall clock in TIME_ZONE. Runs only while INDEX_TARGET is set. */
    INDEX_RECONCILE_CRON: z.string().min(9).default('30 2 * * *'),
    /** Jobs one worker runs at once. Rendering runs on the render threads, so this can exceed them. */
    WORKER_CONCURRENCY: int(1, 4),
    /** The lanes workers take jobs by (VAN-4002), as JSON: `[{"name": "people", "kinds": ["render", "overlay"], "slots": 4}, {"name": "rest", "kinds": ["*"]}]`. One lane may take `*`, the kinds no other names; `slots` defaults to WORKER_CONCURRENCY. Unset, one lane takes every kind. */
    WORKER_LANES: z.string().min(2).optional(),
    /** The lane this worker serves, one of WORKER_LANES; needed when there are several. */
    WORKER_LANE: z.string().min(1).optional(),
    /** A port the web process answers `GET /lanes` on, each lane's wait for an autoscaler inside the cluster; 0 opens none. */
    LANES_PORT: int(0, 0),
    /** Seconds a running job's lease lasts; the worker renews it, and another worker takes back a job whose lease lapsed. */
    JOB_LEASE_SECONDS: int(15, 120),
    /** Seconds a stopping worker waits for its jobs before it puts them back in the queue. */
    SHUTDOWN_GRACE_SECONDS: int(0, 20),
    /** Seconds a stopping web pod answers 503 on /readyz before it closes, so the load balancer stops sending it requests first. */
    DRAIN_SECONDS: int(0, 5),
    /** Days finished jobs, source runs, publication runs, and notifications are kept. The audit log is kept. */
    HISTORY_DAYS: int(1, 30),
    /** Render threads in one process; 0 draws on the event loop (tests, tools). Unset, one per core the process may use, at most eight. */
    RENDER_THREADS: int(0, DEFAULT_RENDER_THREADS),
    /** Seconds one render task may run before its thread is replaced and the task fails. */
    RENDER_TIMEOUT_SECONDS: int(5, 300),
    /** Render tasks allowed to wait; past it a request answers 503 and a job retries. */
    RENDER_QUEUE: int(1, 200),
    /** Days an entity or relation a source stopped reporting is remembered; past it, it is dropped. */
    OBSERVED_RETENTION_DAYS: int(1, 3),
    /** Connections in the database pool of a command that runs once (migrate, restore, index-reconcile); a process that serves takes its share of DB_CORES. */
    DB_POOL: int(1, 10),
    /** The database's cores: the whole hub's connections come from them, and each serving process takes its share (db/shares.ts). */
    DB_CORES: int(1, 4),
    /** The most processes of each role the hub runs, so each one's share is sized for the whole hub and the sum the database sees never grows when one is added. */
    DB_PROCESSES: processes,
    /** How long a statement of each kind of work may run before the database stops it (VAN-3123 point 5); the longest is every session's own limit too. */
    DB_STATEMENT_LIMITS: byArea('people=5000,agents=10000,in=1000,jobs=60000,loops=30000'),
    /** How long each kind of work may wait for a free connection before it is told to try again. */
    DB_WAIT_LIMITS: byArea('people=2500,agents=5000,in=1000,jobs=30000,loops=15000'),
    /** The Grafana Faro collector readers' browser telemetry is relayed to; with FARO_API_KEY. Without both, batches are accepted and dropped. */
    FARO_URL: z.url().optional(),
    FARO_API_KEY: z.string().min(1).optional(),
    /** The organization's allowed origins (comma separated): the sites that may frame an embed, and that published HTML copies may fetch the live bundle from with credentials; empty allows none but the hub. */
    EMBED_ORIGINS: list.transform((v) => v.map((o) => o.replace(/\/$/, ''))),
    /** The estate's other apps that show Sprout's panel beside their own pages (comma separated origins, VAN-5030): only they may frame it, hear from it, and ask whether their reader has Sprout. Each sits under the hub's own domain, or the browser sends the panel no sign-in. Empty, there is no panel to frame. */
    MEMBER_ORIGINS: list
      .transform((v) => v.map((o) => o.replace(/\/$/, '')))
      .refine((v) => v.every((o) => URL.canParse(o) && new URL(o).origin === o), 'lists origins, such as https://catalog.example.com'),
    /** The model API the organization pays for, ending in its version (https://gateway.example/v1). Set, authors may revise a document from its open comments. */
    AI_BASE_URL: z.url().transform((u) => u.replace(/\/$/, '')).optional(),
    /** The organization's key for AI_BASE_URL; one key for everyone, and the hub counts each person's use. */
    AI_API_KEY: z.string().min(1).optional(),
    /** The header the key goes in. */
    AI_KEY_HEADER: z.string().min(1).default('x-api-key'),
    /** A file holding the key in place of AI_API_KEY, read again on each use so a key that rotates is followed: the key alone, or JSON whose `token` field holds it (ai-key.ts). */
    AI_KEY_FILE: z.string().min(1).optional(),
    /** key: an API key, sent in AI_KEY_HEADER to AI_BASE_URL. claude-subscription: a Claude subscription's long-lived token (`claude setup-token`), which only Sprout uses; revisions need a key. */
    AI_KEY_KIND: z.enum(['key', 'claude-subscription']).default('key'),
    /** The model a revision uses unless the author picks another. */
    AI_MODEL: z.string().min(1).optional(),
    /** The estate's Toolshed, which says which packs each person holds (ORC-0080), and a service token there: a viewer's reads, an admin's also lets a Platform admin give and take tools (VAN-5048). Unset, nothing shows what anyone holds. */
    TOOLSHED_URL: z.string().url().optional(),
    TOOLSHED_TOKEN: z.string().min(1).optional(),
    /** What each person may spend on the model in a day, in US dollars, until an admin sets the limits on the admin page; then those stand. */
    AI_DAILY_USD: money(5),
    /** The daily limit from when limits were counted in tokens. A hub that still sets it refuses to start, so a limit never changes without its admin knowing. */
    AI_DAILY_TOKENS: z.string().optional().refine((v) => v === undefined, 'is no longer read: limits are counted in US dollars. Set AI_DAILY_USD in its place'),
    /** Prices the hub counts money by, as JSON: a model id, or the start of one, to its US dollars for a million tokens (`{"gpt-test": {"input": 3, "output": 12}}`; `cacheRead`, `cacheWrite`, and `cacheWrite1h`, for input cached for an hour, follow `input` when left out). They win over the list prices the hub knows (revise/prices.ts); a model with no price is counted at the dearest. */
    AI_PRICES: z.string().min(2).optional(),
    /** Steps one Sprout turn may take: a step is one answer of the model, with the tools it calls. At the limit Sprout is told to stop and say what it did (VAN-5033). */
    SPROUT_TURN_STEPS: int(1, 40),
    /** What one Sprout turn may cost, in US dollars. A turn also never spends more than its person, or the organization, has left. */
    SPROUT_TURN_USD: money(5),
    /** What a turn that turns out to be a big job may cost, in US dollars (ORC-0063 point 6): one that nears its cap and still gets somewhere moves to this by itself. It still never spends more than its person, or the organization, has left. */
    SPROUT_BIG_JOB_USD: money(20),
    /** What one stretch of a builder may cost, in US dollars (VAN-5106): an agent at work on an item has this from its start, apart from what an answer in a chat may cost. One cut there starts again by itself. It still never spends more than what agents have left. */
    SPROUT_BUILDER_USD: money(40),
    /** Steps a turn that turns out to be a big job may take, and one stretch of a builder. */
    SPROUT_BIG_JOB_STEPS: int(1, 400),
    /** Conversations one person holds open on the shared host at once (ORC-0077 point 15): their next waits, and says so, until one goes quiet. A quiet one holds no sandbox and does not count, and a job's does not either. */
    SPROUT_HOSTED_PER_PERSON: int(1, 5),
    /** The personal template that reaches a person's file store at the runtime's gate, by its name there: its `read` and `save` tools carry a file's bytes, so `files/<id>` reads a Word, Excel, or PowerPoint file as text and writes a Word or Excel one (VAN-5028). */
    SPROUT_FILES_TEMPLATE: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/).default('files'),
    /** Where that store serves its previews from (comma separated origins, a leading `*.` for every host under one): the only sites the app may frame, and the only ones a preview is shown from. */
    SPROUT_FILES_PREVIEWS: z
      .string()
      .default('https://*.sharepoint.com')
      .transform((v) => v.split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean))
      .refine((v) => v.every((o) => PREVIEW_ORIGIN.test(o)), 'lists https origins, such as https://*.sharepoint.com'),
    /** The other tools whose answer is a file saved in a person's store, as comma separated `<server>.<tool>` names: the hub reads which file from the answer, so it stands on the person's list with its Undo like a save of the hub's own (VAN-5028 point 12). None by default. */
    SPROUT_FILE_SAVERS: z
      .string()
      .default('')
      .transform((v) => v.split(',').map((o) => o.trim()).filter(Boolean))
      .refine((v) => v.every((o) => /^[A-Za-z0-9_-]+\.[A-Za-z0-9_.-]+$/.test(o)), 'lists tools as <server>.<tool>'),
    /** Dispatch's API base (https://dispatch-api.example.org); with DISPATCH_TOKEN, notifications are delivered through it. Without both they are stored only. */
    DISPATCH_URL: z.url().transform((u) => u.replace(/\/$/, '')).optional(),
    /** The slide renderer beside the hub, which draws a deck's HTML slides (VAN-3033); absent, an HTML slide shows as an empty frame. */
    SLIDE_RENDERER_URL: z.url().transform((u) => u.replace(/\/$/, '')).optional(),
    /** A token the Dispatch desk issued; its name is the producer Dispatch shows. */
    DISPATCH_TOKEN: z.string().min(1).optional(),
    /** The client Dispatch signs its events in with, registered here as a module app: only it hands the hub a person's answer to a notice, and mail to a space's address (VAN-3155). Without it notices take no answer and a space names no address. */
    DISPATCH_CLIENT_ID: z.string().min(1).optional(),
    /** Tally's API base (http://tally.example.svc:8081); with TALLY_TOKEN, the Money room reads what the AI gateway counted for each person and app, beside what their runs reported. Without it the room shows only what runs reported; with it and no token, it says the gateway could not be read. */
    TALLY_URL: z.url().transform((u) => u.replace(/\/$/, '')).optional(),
    /** A token Tally lets read its gateway keys and price any run (its GATEWAY_TOKENS and RUN_TOKENS hold the token's SHA-256); with it a finished run's agent time and cost come from Tally (VAN-3124). */
    TALLY_TOKEN: z.string().min(1).optional(),
    /** The estate's broker (VAN-6002): azure-service-bus or http. With it, every item, proposal, insight, delegation, and status edition event goes onto it through the outbox. Unset, nothing is kept for one. */
    BROKER: z.string().min(1).optional(),
    /** The broker's settings as JSON, checked against the broker's own schema (docs/deploy.md, Events on the broker). */
    BROKER_CONFIG: z.string().min(2).default('{}'),
    /** Where the hub pushes its inventory and its approvals (VAN-3021), as JSON: the catalog's ingest url, the secret holding its source token, and the estate's approvals kind (docs/deploy.md, The catalog's inventory). Unset, it pushes nothing. */
    CATALOG_PUSH: z.string().min(2).optional(),
    /** Where the hub reads the approvals that wait on a person in other systems, and decides them (VAN-5013), as JSON: the catalog's API url and the secret holding a token with actions.list and actions.ask (docs/deploy.md, Approvals from other systems). Unset, the Desk shows only the hub's own. */
    CATALOG_ASK: z.string().min(2).optional(),
    /** The calls to a person's queues, shown in their day, as JSON: the kinds the catalog keeps calls, queues, customers, and contacts under, how each is linked, and the action that names a caller (docs/deploy.md, Calls in a person's day). Read through CATALOG_ASK. Unset, no day shows a call to a queue. */
    DAY_CALLS: z.string().min(2).optional(),
    /** The mail the people of a service desk hold with customers, shown in the desk's queue (VAN-3224), as JSON: the kind the catalog keeps it under, and how each mail is tied to its customer (docs/deploy.md, Customer mail on a desk). Read through CATALOG_ASK. Unset, a desk shows no mail. */
    DESK_MAIL: z.string().min(2).optional(),
    /** Whether each person is free, as the estate's phone system last said, shown on a desk's team (VAN-5108), as JSON: the kind the catalog keeps it under (docs/deploy.md, Who is free on a desk). Read through CATALOG_ASK. Unset, a desk shows who has the hub open. */
    DESK_PRESENCE: z.string().min(2).optional(),
    /** The agent runtime that runs installed jobs (VAN-3106, ORC-0062), as JSON: its events address and the secret holding the bearer token the hub opens live sessions and seats with, its page origin for a person's pass on their visit (VAN-3114), and the name of its own agent that reads installs back (docs/deploy.md, Jobs). Unset, the hub fires no job. */
    JOB_RUNNER: z.string().min(2).optional(),
    /** The estate's own checks a public site passes before it leaves (VAN-3089), as a JSON array of {name, command, timeoutMs?}: each command reads the whole site from a folder, its last argument, and any exit but 0 holds the site (docs/deploy.md, Checks on a public site). Unset, a site passes the built-in checks alone. */
    SITE_CHECKS: z.string().min(2).optional(),
    /** The enterprise search index the hub keeps equal to what people may open (VAN-3084), by its index target's id. Unset, nothing is queued for one. */
    INDEX_TARGET: z.string().min(1).optional(),
    /** The index target's settings as JSON, checked against its own schema when the worker pushes. */
    INDEX_TARGET_CONFIG: z.string().min(2).default('{}'),
    /** The longest voice walkthrough an author may save, in seconds. */
    RECORDING_MAX_SECONDS: int(10, 900),
    /** The largest voice walkthrough an author may save, in megabytes. */
    RECORDING_MAX_MB: int(1, 50),
    /** How readers connect an agent: a JSON array of ways, each a command to copy or a link to open (agents.ts). Empty shows the MCP address. */
    AGENT_SETUP: AgentSetupSchema,
  })
  .superRefine((c, ctx) => {
    if (c.AUTH_MODE === 'oidc') {
      for (const k of ['OIDC_ISSUER', 'OIDC_CLIENT_ID'] as const) {
        if (!c[k]) ctx.addIssue({ code: 'custom', path: [k], message: `${k} is required when AUTH_MODE=oidc` });
      }
      if (Boolean(c.OIDC_CLIENT_SECRET) === Boolean(c.OIDC_CLIENT_ASSERTION_FILE)) {
        ctx.addIssue({ code: 'custom', path: ['OIDC_CLIENT_SECRET'], message: 'AUTH_MODE=oidc needs exactly one of OIDC_CLIENT_SECRET and OIDC_CLIENT_ASSERTION_FILE' });
      }
    }
    if (c.OIDC_API_SCOPE && c.AUTH_MODE !== 'none') {
      if (!c.OIDC_ISSUER) ctx.addIssue({ code: 'custom', path: ['OIDC_ISSUER'], message: 'OIDC_ISSUER is required when OIDC_API_SCOPE is set' });
      if (!c.OIDC_CLIENT_ID && !c.OIDC_API_AUDIENCE) ctx.addIssue({ code: 'custom', path: ['OIDC_API_AUDIENCE'], message: 'OIDC_API_SCOPE needs the hub named at the issuer: OIDC_CLIENT_ID or OIDC_API_AUDIENCE' });
    }
    if (c.AI_BASE_URL && c.AI_KEY_KIND === 'key') {
      if (!c.AI_API_KEY && !c.AI_KEY_FILE) ctx.addIssue({ code: 'custom', path: ['AI_API_KEY'], message: 'AI_API_KEY or AI_KEY_FILE is required when AI_BASE_URL is set' });
      if (!c.AI_MODEL) ctx.addIssue({ code: 'custom', path: ['AI_MODEL'], message: 'AI_MODEL is required when AI_BASE_URL is set' });
    }
    if (Boolean(c.DISPATCH_URL) !== Boolean(c.DISPATCH_TOKEN)) {
      ctx.addIssue({ code: 'custom', path: ['DISPATCH_TOKEN'], message: 'DISPATCH_URL and DISPATCH_TOKEN go together' });
    }
    if (c.DISPATCH_CLIENT_ID && !c.DISPATCH_URL) ctx.addIssue({ code: 'custom', path: ['DISPATCH_CLIENT_ID'], message: 'DISPATCH_CLIENT_ID needs DISPATCH_URL' });
    if (c.BROKER) {
      const broker = BROKERS.get(c.BROKER);
      if (!broker) ctx.addIssue({ code: 'custom', path: ['BROKER'], message: `BROKER is one of ${[...BROKERS.keys()].join(', ')}` });
      else {
        const problem = brokerProblem(broker.configSchema, c.BROKER_CONFIG);
        if (problem) ctx.addIssue({ code: 'custom', path: ['BROKER_CONFIG'], message: `BROKER_CONFIG for ${c.BROKER}: ${problem}` });
      }
    }
    if (c.CATALOG_PUSH) {
      const problem = brokerProblem(CatalogPushSchema, c.CATALOG_PUSH);
      if (problem) ctx.addIssue({ code: 'custom', path: ['CATALOG_PUSH'], message: `CATALOG_PUSH: ${problem}` });
    }
    if (c.CATALOG_ASK) {
      const problem = brokerProblem(CatalogAskSchema, c.CATALOG_ASK);
      if (problem) ctx.addIssue({ code: 'custom', path: ['CATALOG_ASK'], message: `CATALOG_ASK: ${problem}` });
    }
    if (c.DAY_CALLS) {
      const problem = c.CATALOG_ASK ? brokerProblem(DayCallsSchema, c.DAY_CALLS) : 'it reads the catalog CATALOG_ASK names, and that is unset';
      if (problem) ctx.addIssue({ code: 'custom', path: ['DAY_CALLS'], message: `DAY_CALLS: ${problem}` });
    }
    if (c.DESK_MAIL) {
      const problem = c.CATALOG_ASK ? brokerProblem(DeskMailSchema, c.DESK_MAIL) : 'it reads the catalog CATALOG_ASK names, and that is unset';
      if (problem) ctx.addIssue({ code: 'custom', path: ['DESK_MAIL'], message: `DESK_MAIL: ${problem}` });
    }
    if (c.DESK_PRESENCE) {
      const problem = c.CATALOG_ASK ? brokerProblem(DeskPresenceSchema, c.DESK_PRESENCE) : 'it reads the catalog CATALOG_ASK names, and that is unset';
      if (problem) ctx.addIssue({ code: 'custom', path: ['DESK_PRESENCE'], message: `DESK_PRESENCE: ${problem}` });
    }
    if (c.SITE_CHECKS) {
      const problem = brokerProblem(CommandChecksSchema, c.SITE_CHECKS);
      if (problem) ctx.addIssue({ code: 'custom', path: ['SITE_CHECKS'], message: `SITE_CHECKS: ${problem}` });
    }
    if (c.JOB_RUNNER) {
      const problem = brokerProblem(JobRunnerSchema, c.JOB_RUNNER);
      if (problem) ctx.addIssue({ code: 'custom', path: ['JOB_RUNNER'], message: `JOB_RUNNER: ${problem}` });
    }
    if (c.AI_PRICES) {
      const problem = brokerProblem(PricesSchema, c.AI_PRICES);
      if (problem) ctx.addIssue({ code: 'custom', path: ['AI_PRICES'], message: `AI_PRICES: ${problem}` });
    }
    if (c.WORKER_LANES) {
      const problem = brokerProblem(LanesSchema, c.WORKER_LANES);
      if (problem) ctx.addIssue({ code: 'custom', path: ['WORKER_LANES'], message: `WORKER_LANES: ${problem}` });
    }
    if (zoneProblem(c.TIME_ZONE)) ctx.addIssue({ code: 'custom', path: ['TIME_ZONE'], message: `TIME_ZONE: ${zoneProblem(c.TIME_ZONE)}` });
    if (cronProblem(c.REVIEW_CRON)) ctx.addIssue({ code: 'custom', path: ['REVIEW_CRON'], message: `REVIEW_CRON: ${cronProblem(c.REVIEW_CRON)}` });
    if (cronProblem(c.INDEX_RECONCILE_CRON)) ctx.addIssue({ code: 'custom', path: ['INDEX_RECONCILE_CRON'], message: `INDEX_RECONCILE_CRON: ${cronProblem(c.INDEX_RECONCILE_CRON)}` });
    if (cronProblem(c.DUE_NOTICE_CRON)) ctx.addIssue({ code: 'custom', path: ['DUE_NOTICE_CRON'], message: `DUE_NOTICE_CRON: ${cronProblem(c.DUE_NOTICE_CRON)}` });
    if (Boolean(c.SECRET_DROP_VAULT) !== Boolean(c.SECRET_DROP_VAULT_ID)) ctx.addIssue({ code: 'custom', path: ['SECRET_DROP_VAULT'], message: 'SECRET_DROP_VAULT and SECRET_DROP_VAULT_ID are set together' });
    if (c.SECRET_DROP_VAULT && c.SECRET_DROP_VAULT_ID) {
      const problem = vaultProblem({ url: c.SECRET_DROP_VAULT, id: c.SECRET_DROP_VAULT_ID });
      if (problem) ctx.addIssue({ code: 'custom', path: ['SECRET_DROP_VAULT'], message: problem });
    }
    if (c.BLOB_DRIVER === 'azure' && !c.AZURE_BLOB_URL) {
      ctx.addIssue({ code: 'custom', path: ['AZURE_BLOB_URL'], message: 'AZURE_BLOB_URL is required when BLOB_DRIVER=azure' });
    }
  });

export type Config = z.output<typeof ConfigSchema>;

/** What is wrong with a broker's settings, or undefined when they parse. */
function brokerProblem(schema: z.ZodType, text: string): string | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return 'it is not JSON';
  }
  const r = schema.safeParse(json);
  return r.success ? undefined : r.error.issues.map((i) => `${i.path.join('.') || 'config'} ${i.message}`).join('; ');
}

export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

/** Parses the environment; throws a ConfigError naming every bad variable. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = ConfigSchema.safeParse(stripEmpty(env));
  if (parsed.success) return parsed.data;
  const problems = parsed.error.issues.map((i) => `${i.path.join('.') || 'config'}: ${i.message}`);
  throw new ConfigError(problems);
}

function stripEmpty(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (v !== undefined && v !== '') out[k] = v;
  return out;
}
