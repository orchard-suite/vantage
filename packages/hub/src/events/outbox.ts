/**
 * The outbox between a commit and the estate's broker (VAN-6002). An event
 * bound for the broker is written in the same transaction as the change
 * it tells of, so it is never lost and never sent for a change that rolled
 * back; with no broker set, the insert finds no `event_broker` row and
 * keeps nothing. The same statement queues one delivery job per
 * organization, which the worker runs once the transaction commits. A
 * delivery sends what is due, marks what the broker took, and gives each
 * failure a later try, longer each time; nothing is ever dropped, and a
 * write never waits on the broker. The change feed stays the net for any
 * reader that missed one.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Config } from '../config.ts';
import { randomId } from '../crypto.ts';
import { secretResolver } from '../secrets.ts';
import { enqueue, wakeWorkers } from '../worker/jobs.ts';
import { BROKERS } from './brokers/index.ts';
import type { BrokerContext } from './broker.ts';
import { envelope, type CloudEvent, type EventData, type SuiteAttributes } from './envelope.ts';

/** One event bound for the broker, before the hub names its source. */
export interface OutboxEvent {
  readonly id: string;
  /** `vantage.item.moved`, `vantage.status.published`, `vantage.delegation.granted`. */
  readonly type: string;
  /** What it is about: an item's key, `status/<scope>@<n>`, `delegations/<n>`. */
  readonly subject: string;
  readonly time?: string;
  readonly suite: SuiteAttributes;
  readonly data: EventData;
}

/** How many events one delivery takes from an organization's outbox at a time. */
export const DELIVERY_BATCH = 50;
/** The longest wait before a failed event is tried again. */
export const RETRY_MAX_SECONDS = 3600;
/** How long a delivered event stays in the outbox, to read back what went. */
export const DELIVERED_DAYS = 7;

/** The wait before the next try of an event that failed `attempts` times: 15 seconds, doubling, at most an hour. */
export const retryAfter = (attempts: number): number => Math.min(RETRY_MAX_SECONDS, 15 * 2 ** Math.max(0, attempts - 1));

/** Writes the hub's broker setting where every transaction can see it: a row when a broker is set, none when it is not. */
export async function syncBroker(db: Db, config: Pick<Config, 'BROKER'>): Promise<void> {
  if (config.BROKER) await db.query('insert into event_broker (broker) values ($1) on conflict (singleton) do update set broker = excluded.broker, updated_at = now()', [config.BROKER]);
  else await db.query('delete from event_broker');
}

/**
 * Keeps one event for the broker inside the caller's transaction, and queues its delivery; does nothing when no broker is set.
 * It is stamped as it is written, not with its transaction's one time, so events of one change go out in the order they happened.
 */
export async function toOutbox(tx: Db, orgId: string, e: OutboxEvent): Promise<void> {
  const job = randomId();
  const rows = await tx.query<{ id: string }>(
    `with kept as (
       insert into event_outbox (id, org_id, type, subject, time, extensions, data, created_at)
       select $1, $2, $3, $4, coalesce($5::timestamptz, now()), $6, $7, clock_timestamp() where exists (select 1 from event_broker)
       on conflict (id) do nothing returning org_id)
     insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     select $8, org_id, 'broker', '{}'::jsonb, now(), 3, 'broker:' || org_id from kept
     on conflict do nothing returning id`,
    [e.id, orgId, e.type, e.subject, e.time ?? null, JSON.stringify(e.suite), JSON.stringify(e.data), job],
  );
  // The worker hears of the job when this transaction commits.
  if (rows.length) await wakeWorkers(tx);
}

interface OutboxRow {
  readonly id: string;
  readonly type: string;
  readonly subject: string;
  readonly time: Date;
  readonly extensions: SuiteAttributes;
  readonly data: EventData;
  readonly attempts: number;
}

/** Where the hub's events say they happened: the hub, and the organization. */
export const sourceOf = (ctx: Pick<AppContext, 'config'>, orgId: string): string => `${ctx.config.PUBLIC_URL}/orgs/${encodeURIComponent(orgId)}`;

/** A row as the envelope the broker takes. */
export const envelopeOf = (ctx: Pick<AppContext, 'config'>, orgId: string, r: OutboxRow): CloudEvent => envelope({ id: r.id, source: sourceOf(ctx, orgId), type: r.type, subject: r.subject, time: new Date(r.time).toISOString(), suite: r.extensions, data: r.data });

/** A token from the hub's workload identity, for a broker that signs in with one. */
async function workloadToken(scope: string): Promise<string> {
  const { DefaultAzureCredential } = await import('@azure/identity');
  return (await new DefaultAzureCredential().getToken(scope)).token;
}

export interface Delivered {
  readonly sent: number;
  readonly failed: number;
  /** When the next undelivered event is due, if one waits. */
  readonly next: Date | null;
}

/**
 * Sends an organization's due events to the broker, a batch at a time, and
 * queues the next delivery for the earliest one that waits. A failure is
 * recorded on its event with its next try; it never throws for one.
 */
export async function deliverOutbox(ctx: AppContext, orgId: string, now = new Date(), token: BrokerContext['token'] = workloadToken): Promise<Delivered> {
  const broker = ctx.config.BROKER ? BROKERS.get(ctx.config.BROKER) : undefined;
  const log = ctx.log.child({ task: 'broker', orgId, broker: ctx.config.BROKER ?? null });
  if (!broker) {
    log.info('broker.deliver.none', { reason: 'no broker is set; the outbox keeps what it holds' });
    return { sent: 0, failed: 0, next: null };
  }
  const bctx: BrokerContext = { config: broker.configSchema.parse(JSON.parse(ctx.config.BROKER_CONFIG)), secrets: secretResolver(ctx.db, ctx.config.SECRETS_KEY, orgId, log), token, log, fetch: ctx.fetch };
  let sent = 0;
  let failed = 0;
  for (;;) {
    // The hub's clock tells milliseconds and the database's microseconds, so `now` stands for the whole of its millisecond: an event written just before this job is due.
    const rows = await ctx.db.query<OutboxRow>("select id, type, subject, time, extensions, data, attempts from event_outbox where org_id = $1 and delivered_at is null and next_at < $2::timestamptz + interval '1 millisecond' order by created_at, id limit $3", [orgId, now, DELIVERY_BATCH]);
    if (!rows.length) break;
    const byId = new Map(rows.map((r) => [r.id, r]));
    const answer = await broker.send(bctx, rows.map((r) => envelopeOf(ctx, orgId, r))).catch((err: unknown) => ({ sent: [] as string[], failed: rows.map((r) => ({ id: r.id, reason: (err as Error).message })) }));
    if (answer.sent.length) await ctx.db.query('update event_outbox set delivered_at = $2, attempts = attempts + 1, last_error = null where id = any($1::text[])', [[...answer.sent], now]);
    for (const f of answer.failed) {
      const attempts = (byId.get(f.id)?.attempts ?? 0) + 1;
      await ctx.db.query('update event_outbox set attempts = $2, next_at = $3, last_error = $4 where id = $1', [f.id, attempts, new Date(now.getTime() + retryAfter(attempts) * 1000), f.reason.slice(0, 500)]);
    }
    sent += answer.sent.length;
    failed += answer.failed.length;
    // A batch the broker refused whole waits for its next try rather than spinning.
    if (!answer.sent.length) break;
  }
  await ctx.db.query('delete from event_outbox where org_id = $1 and delivered_at < $2', [orgId, new Date(now.getTime() - DELIVERED_DAYS * 86_400_000)]);
  const wait = (await ctx.db.query<{ next: Date | null }>('select min(next_at) as next from event_outbox where org_id = $1 and delivered_at is null', [orgId]))[0]?.next ?? null;
  const next = wait ? new Date(wait) : null;
  if (next) await enqueue(ctx.db, { orgId, kind: 'broker', payload: {}, runAt: next, dedupeKey: `broker:${orgId}` });
  log.info('broker.deliver', { sent, failed, next: next?.toISOString() ?? null });
  return { sent, failed, next };
}

/** The organizations whose outbox holds an event that is due: what the net's delivery looks at. */
export async function waitingOutboxes(db: Db, now = new Date()): Promise<string[]> {
  return (await db.query<{ org_id: string }>('select distinct org_id from event_outbox where delivered_at is null and next_at <= $1', [now])).map((r) => r.org_id);
}
