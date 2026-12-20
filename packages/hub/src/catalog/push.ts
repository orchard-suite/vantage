/**
 * Pushes one organization's inventory to the estate's catalog (VAN-3021,
 * ORC-0051 point 10): offer the kinds, open a snapshot run under the
 * organization's own scope, send every entity (each person's load among
 * them, VAN-3088, what runs on its own, ORC-0062, what the hub holds around
 * its workspaces, ORC-1001, each program's labor cost by month, ORC-4012,
 * and Sprout's use by day, ORC-0071 point 12) in
 * batches, and commit, so a
 * thing Vantage no longer holds leaves the catalog. A push that would send
 * what the last one sent sends nothing. The hub stays the source: the
 * catalog never writes back, and a refused push changes nothing here.
 */
import { createHash } from 'node:crypto';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Config } from '../config.ts';
import { secretResolver } from '../secrets.ts';
import { approvalsBlueprint, offered } from './kinds.ts';
import { inventoryOf, type Entity } from './inventory.ts';
import { moversOf } from '../tracking/movers.ts';
import { approvalsOf } from './approvals.ts';
import { peopleOf } from './people.ts';
import { laborOf } from './labor.ts';
import { sproutUseOf } from './sprout-use.ts';
import { pricesOf } from '../revise/prices.ts';
import { runnersOf } from './runners.ts';
import { hubRowsOf } from './hub-rows.ts';
import { CatalogPushSchema, type CatalogPush } from './setting.ts';

/** The most entities one batch carries, as the catalog's ingest takes them. */
export const BATCH = 1000;

/** The push setting, or undefined when the hub pushes nowhere. */
export function catalogPush(config: Pick<Config, 'CATALOG_PUSH'>): CatalogPush | undefined {
  return config.CATALOG_PUSH ? CatalogPushSchema.parse(JSON.parse(config.CATALOG_PUSH)) : undefined;
}

/** Writes the hub's push setting where every transaction's trigger can see it: a row when it pushes, none when it does not. */
export async function syncCatalogPush(db: Db, config: Pick<Config, 'CATALOG_PUSH'>): Promise<void> {
  if (config.CATALOG_PUSH) await db.query('insert into catalog_push (singleton) values (true) on conflict (singleton) do update set updated_at = now()');
  else await db.query('delete from catalog_push');
}

export interface Pushed {
  readonly status: 'pushed' | 'unchanged' | 'off';
  readonly entities: number;
  readonly approvals: number;
}

/** The row actions that decide one of Vantage's approvals from the catalog, calling the hub as the person who acted. */
export function approvalActions(hub: string, blueprint: string, delegate: string): Record<string, unknown>[] {
  const action = (verdict: 'approve' | 'decline', title: string): Record<string, unknown> => ({
    id: `vantage_${verdict}`,
    title,
    description: `${title} a proposal, an exception, a conflict, an edition, or a review that waits in Vantage, as yourself. Vantage decides it by its own rules and the record leaves the inbox on its next push.`,
    blueprint,
    where: { field: 'source', op: 'eq', value: 'vantage' },
    listed: false,
    inputs: {
      note: { type: 'text', title: 'Note', required: verdict === 'decline' },
      ...(verdict === 'approve' ? { ruling: { type: 'enum', title: 'Ruling, for a conflict', values: ['change', 'narrow', 'exception'] } } : {}),
    },
    backend: { type: 'webhook', url: `${hub}/api/v1/approvals/decide`, method: 'POST', onBehalf: delegate, finish: 'answer', body: { key: '{{ entity.key }}', decision: verdict, note: '{{ inputs.note }}', ...(verdict === 'approve' ? { ruling: '{{ inputs.ruling }}' } : {}) } },
  });
  return [action('approve', 'Approve'), action('decline', 'Decline')];
}

const hashOf = (entities: readonly Entity[]): string => `sha256:${createHash('sha256').update(JSON.stringify(entities)).digest('hex')}`;

/** Pushes one organization's inventory, and its approvals when the setting names the estate's approvals kind. */
export async function pushCatalog(ctx: AppContext, orgId: string): Promise<Pushed> {
  const setting = catalogPush(ctx.config);
  const log = ctx.log.child({ task: 'catalog.push', orgId });
  if (!setting) {
    log.info('catalog.push.off', { reason: 'CATALOG_PUSH is not set' });
    return { status: 'off', entities: 0, approvals: 0 };
  }
  const hub = ctx.config.PUBLIC_URL.replace(/\/$/, '');
  const members = { members: setting.people?.members === true };
  // Who moves each open item next rides on its row (ORC-4026 point 4), folded the way its card reads it.
  const started = Date.now();
  const movers = await moversOf(ctx, orgId);
  log.info('catalog.movers', { items: movers.length, nobody: movers.filter((m) => m.mover.kind === 'nobody').length, ms: Date.now() - started });
  const inventory = [...(await inventoryOf(ctx.dbRead, orgId, hub, { ...members, movers, ...(setting.features ? { features: setting.features } : {}) })), ...(await runnersOf(ctx.dbRead, orgId, hub)), ...(await hubRowsOf(ctx.dbRead, orgId, hub, members)), ...(await peopleOf(ctx.dbRead, orgId)), ...(await laborOf(ctx, orgId)), ...(await sproutUseOf(ctx.dbRead, orgId, pricesOf(ctx.config)))];
  const approvals = setting.approvals ? await approvalsOf(ctx.dbRead, orgId, hub, setting.approvals) : [];
  const all = [...inventory, ...approvals];
  const hash = hashOf(all);
  const last = (await ctx.db.query<{ hash: string }>('select hash from catalog_pushed where org_id = $1', [orgId]))[0]?.hash;
  if (last === hash) {
    log.info('catalog.push.unchanged', { entities: inventory.length, approvals: approvals.length });
    return { status: 'unchanged', entities: inventory.length, approvals: approvals.length };
  }
  const org = (await ctx.db.query<{ slug: string }>('select slug from orgs where id = $1', [orgId]))[0]!.slug;
  const token = await secretResolver(ctx.db, ctx.config.SECRETS_KEY, orgId, log)(setting.token);
  const call = async (method: string, path: string, body?: unknown): Promise<Record<string, unknown>> => {
    const res = await ctx.fetch(`${setting.url}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await res.text();
    if (!res.ok) throw new Error(`catalog ${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  };
  const offer = await call('PUT', '/v1/ingest/blueprints', { blueprints: offered(setting.people?.blueprint, setting.features) });
  // A kind the catalog refuses (its source is not granted it) refuses every entity of it, so the push says which and why.
  if (Array.isArray(offer['rejected']) && offer['rejected'].length) log.warn('catalog.push.kinds-refused', { rejected: offer['rejected'] });
  if (setting.approvals) {
    // The approvals kind is the estate's: an offer adds only the values Vantage writes, and a refusal leaves the inventory to go on.
    await call('PUT', '/v1/ingest/blueprints', { blueprints: [approvalsBlueprint(setting.approvals.blueprint)] }).catch((err: unknown) => log.warn('catalog.push.approvals-kind', { blueprint: setting.approvals!.blueprint, error: (err as Error).message }));
    if (setting.approvals.delegate) {
      for (const a of approvalActions(hub, setting.approvals.blueprint, setting.approvals.delegate)) {
        await call('PUT', `/v1/actions/${String(a['id'])}`, a).catch((err: unknown) => log.warn('catalog.push.action', { action: a['id'], error: (err as Error).message }));
      }
    }
  }
  const run = await call('POST', '/v1/ingest/runs', { mode: 'snapshot', scope: `vantage/${org}`, write: 'upsert' });
  const id = String(run['id']);
  let rejected = 0;
  try {
    for (let i = 0; i < all.length; i += BATCH) {
      const answer = await call('PUT', `/v1/ingest/runs/${encodeURIComponent(id)}/entities`, { entities: all.slice(i, i + BATCH) });
      const refused = Array.isArray(answer['rejected']) ? answer['rejected'].length : 0;
      if (refused) log.warn('catalog.push.rejected', { run: id, rejected: answer['rejected'] });
      rejected += refused;
    }
    await call('POST', `/v1/ingest/runs/${encodeURIComponent(id)}/commit`);
  } catch (err) {
    await call('POST', `/v1/ingest/runs/${encodeURIComponent(id)}/fail`, { reason: (err as Error).message.slice(0, 500) }).catch(() => undefined);
    throw err;
  }
  // A push the catalog refused part of is tried again on the next change, so the hash is kept only for a clean one.
  if (!rejected) {
    await ctx.db.query('insert into catalog_pushed (org_id, hash, entities, approvals, pushed_at) values ($1, $2, $3, $4, now()) on conflict (org_id) do update set hash = excluded.hash, entities = excluded.entities, approvals = excluded.approvals, pushed_at = now()', [orgId, hash, inventory.length, approvals.length]);
  }
  log.info('catalog.push', { run: id, entities: inventory.length, approvals: approvals.length, rejected, batches: Math.ceil(all.length / BATCH) });
  return { status: 'pushed', entities: inventory.length, approvals: approvals.length };
}
