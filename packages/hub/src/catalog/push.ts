/**
 * Pushes one organization's inventory to the estate's catalog (VAN-3021,
 * ORC-0051 point 10): every entity (each person's load among them,
 * VAN-3088, what runs on its own, ORC-0062, what the hub holds around its
 * workspaces, ORC-1001, each program's labor cost by month, ORC-4012, and
 * Sprout's use by day, ORC-0071 point 12) under the organization's own
 * scope. A push builds again only the parts a change marked (`sections.ts`,
 * VAN-3123 point 3), compares them with what it last sent (`cache.ts`),
 * and sends only what moved, in one run; nothing marked reads nothing and
 * sends nothing. A run that names something gone is a snapshot, so a thing
 * Vantage no longer holds leaves the catalog; so is the whole build each
 * hour and on each start of the hub, which carries what changes with the
 * clock alone. The hub stays the source: the catalog never writes back,
 * and a refused push changes nothing here.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Config } from '../config.ts';
import { secretResolver } from '../secrets.ts';
import { enqueue } from '../worker/jobs.ts';
import { approvalsBlueprint, offered } from './kinds.ts';
import { faultsOfRows, whereOf, withFaults, type Entity, type Row, type Where } from './inventory.ts';
import { ALL, BY_REF, Builder, SECTIONS, isSection, type Section } from './sections.ts';
import { anyKept, bodiesOf, digestOf, keep, keptOf, placeOf, type Fresh, type Kept, type Part } from './cache.ts';
import { CatalogPushSchema, type CatalogPush } from './setting.ts';
import { HOMES } from '../proving/org.ts';

/** The most entities one batch carries, as the catalog's ingest takes them. */
export const BATCH = 1000;

/** The push setting, or undefined when the hub pushes nowhere. */
export function catalogPush(config: Pick<Config, 'CATALOG_PUSH'>): CatalogPush | undefined {
  return config.CATALOG_PUSH ? CatalogPushSchema.parse(JSON.parse(config.CATALOG_PUSH)) : undefined;
}

/** The key every catalog push of an organization shares, so no two run at once. */
export const pushKey = (orgId: string): string => `catalog:${orgId}`;

/** Asks for a whole push of every organization: what the code builds may have changed with the code. */
export async function askWholePush(db: Db, orgIds?: readonly string[]): Promise<void> {
  const orgs = orgIds ?? (await db.query<{ id: string }>(HOMES)).map((o) => o.id);
  for (const orgId of orgs) {
    await db.query('insert into catalog_marks (org_id, section) values ($1, $2)', [orgId, ALL]);
    await enqueue(db, { orgId, kind: 'catalog', payload: {}, dedupeKey: pushKey(orgId) });
  }
}

/** Writes the hub's push setting where every transaction's trigger can see it: a row when it pushes, none when it does not. A hub that pushes builds everything once as it starts. */
export async function syncCatalogPush(db: Db, config: Pick<Config, 'CATALOG_PUSH'>): Promise<void> {
  if (!config.CATALOG_PUSH) {
    await db.query('delete from catalog_push');
    return;
  }
  await db.query('insert into catalog_push (singleton) values (true) on conflict (singleton) do update set updated_at = now()');
  await askWholePush(db);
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

interface Mark {
  readonly id: string;
  readonly section: string;
  readonly ref: string;
}

/** The most marks one push reads; past it, the push builds everything and reads the rest on its next run. */
const MARKS = 20_000;

/** What the marks ask to build: a part whole when a change marked it whole, else the items and runs they name. */
export function planOf(marks: readonly Pick<Mark, 'section' | 'ref'>[]): Part[] {
  const whole = new Set<Section>();
  const named = new Map<Section, Set<string>>();
  for (const m of marks) {
    if (!isSection(m.section)) continue;
    if (!m.ref || !BY_REF.has(m.section)) whole.add(m.section);
    else named.set(m.section, (named.get(m.section) ?? new Set()).add(m.ref));
  }
  return SECTIONS.flatMap((section): Part[] => (whole.has(section) ? [{ section }] : named.has(section) ? [{ section, refs: [...named.get(section)!] }] : []));
}

const covers = (parts: readonly Part[], k: Pick<Kept, 'section' | 'ref'>): boolean => parts.some((p) => p.section === k.section && (!p.refs || p.refs.includes(k.ref)));

/** Pushes what changed of one organization since the last push, or everything when a whole push was asked for or nothing was sent yet. */
export async function pushCatalog(ctx: AppContext, orgId: string): Promise<Pushed> {
  const setting = catalogPush(ctx.config);
  const log = ctx.log.child({ task: 'catalog.push', orgId });
  if (!setting) {
    log.info('catalog.push.off', { reason: 'CATALOG_PUSH is not set' });
    return { status: 'off', entities: 0, approvals: 0 };
  }
  const db = ctx.db;
  const counted = async (): Promise<{ entities: number; approvals: number }> => (await db.query<{ entities: number; approvals: number }>('select entities, approvals from catalog_pushed where org_id = $1', [orgId]))[0] ?? { entities: 0, approvals: 0 };
  const read = await db.query<Mark>('select id::text as id, section, ref from catalog_marks where org_id = $1 order by id limit $2', [orgId, MARKS + 1]);
  const more = read.length > MARKS;
  const marks = more ? read.slice(0, MARKS) : read;
  const full = more || marks.some((m) => m.section === ALL) || !(await anyKept(db, orgId));
  if (!full && !marks.length) return { status: 'unchanged', ...(await counted()) };
  // Only the marks read go: one a change made while this push works stays for the next push.
  const done = async (): Promise<void> => {
    if (marks.length) await db.query('delete from catalog_marks where id = any($1::bigint[])', [marks.map((m) => m.id)]);
    if (more) await enqueue(db, { orgId, kind: 'catalog', payload: {}, dedupeKey: pushKey(orgId) });
  };
  const w = await whereOf(db, orgId, ctx.config.PUBLIC_URL.replace(/\/$/, ''));
  if (!w) {
    await done();
    return { status: 'unchanged', entities: 0, approvals: 0 };
  }
  const started = Date.now();
  // Built on the primary: a replica a moment behind would miss the change a mark names.
  const b = new Builder({ ...ctx, dbRead: db }, w, setting);
  const parts = full ? SECTIONS.map((section): Part => ({ section })) : planOf(marks);
  const rows: { section: Section; row: Row }[] = [];
  for (const p of parts) for (const row of await b.build(p.section, p.refs)) rows.push({ section: p.section, row });
  await layFaults(db, orgId, full, parts, rows);
  const fresh: Fresh[] = rows.map(({ section, row }) => ({ ...row, section, digest: digestOf(row.entity) }));
  const was = await keptOf(db, orgId, full ? 'all' : parts);
  const wasAt = new Map(was.map((k) => [placeOf(k), k]));
  const freshAt = new Map(fresh.map((f) => [placeOf(f.entity), f]));
  const changed = fresh.filter((f) => wasAt.get(placeOf(f.entity))?.digest !== f.digest);
  const gone = was.filter((k) => !freshAt.has(placeOf(k)));
  log.info('catalog.built', { full, parts: parts.map((p) => (p.refs ? `${p.section}:${p.refs.length}` : p.section)), built: fresh.length, changed: changed.length, gone: gone.length, ms: Date.now() - started });
  if (!full && !changed.length && !gone.length) {
    await done();
    return { status: 'unchanged', ...(await counted()) };
  }
  const answer = await send(ctx, w, setting, full, fresh, changed, gone, log);
  const rejected = (f: Fresh): boolean => answer.unkeyed || answer.rejected.has(placeOf(f.entity)) || answer.rejected.has(`\n${f.entity.key}`);
  await keep(db, orgId, changed.filter((f) => !rejected(f)), gone);
  const after = (await db.query<{ entities: number; approvals: number }>("select count(*) filter (where section <> 'approvals')::int as entities, count(*) filter (where section = 'approvals')::int as approvals from catalog_entities where org_id = $1", [orgId]))[0]!;
  await db.query('insert into catalog_pushed (org_id, offered, entities, approvals, pushed_at) values ($1, $2, $3, $4, now()) on conflict (org_id) do update set offered = excluded.offered, entities = excluded.entities, approvals = excluded.approvals, pushed_at = now()', [orgId, answer.offered, after.entities, after.approvals]);
  await done();
  return { status: 'pushed', ...after };
}

/**
 * Lays each team space's counts of what nobody moves (ORC-4026 point 2)
 * on its row, from its items and goals as they stand: what was built now,
 * over what the cache holds of the rest. When only items or goals were
 * built, the spaces they touched are taken from the cache and laid again.
 */
async function layFaults(db: Db, orgId: string, full: boolean, parts: Part[], rows: { section: Section; row: Row }[]): Promise<void> {
  const moving = (s: Section): boolean => s === 'items' || s === 'goals';
  const spaces = parts.some((p) => p.section === 'workspaces');
  const built = parts.filter((p) => moving(p.section));
  if (!spaces && !built.length) return;
  const fresh = rows.filter((r) => moving(r.section)).map((r) => r.row);
  let touched: Set<string> | undefined;
  let standing: { workspace?: string | null; fault?: string | null }[] = fresh;
  if (!full) {
    const before = built.length ? await keptOf(db, orgId, built) : [];
    touched = spaces ? undefined : new Set([...fresh.map((r) => r.workspace), ...before.map((k) => k.workspace_id)].flatMap((x) => (x ? [x] : [])));
    if (touched && !touched.size) return;
    const kept = await db.query<Pick<Kept, 'section' | 'ref' | 'workspace_id' | 'fault'>>(
      `select section, ref, workspace_id, fault from catalog_entities where org_id = $1 and section in ('items', 'goals') and fault is not null${touched ? ' and workspace_id = any($2::text[])' : ''}`,
      touched ? [orgId, [...touched]] : [orgId],
    );
    standing = [...kept.filter((k) => !covers(built, k)).map((k) => ({ workspace: k.workspace_id, fault: k.fault })), ...fresh];
  }
  const faults = faultsOfRows(standing.map((r) => ({ ...(r.workspace ? { workspace: r.workspace } : {}), ...(r.fault ? { fault: r.fault as NonNullable<Row['fault']> } : {}) })));
  const team = (e: Entity): boolean => e.fields['kind'] === 'team';
  if (!touched) {
    for (const r of rows) if (r.section === 'workspaces' && team(r.row.entity)) r.row = { ...r.row, entity: withFaults(r.row.entity, faults.get(r.row.ref)) };
    return;
  }
  const kept = await keptOf(db, orgId, [{ section: 'workspaces', refs: [...touched] }]);
  const bodies = await bodiesOf(db, orgId, kept);
  for (const k of kept) {
    const e = bodies.get(placeOf(k));
    if (e && team(e)) rows.push({ section: 'workspaces', row: { ref: k.ref, entity: withFaults(e, faults.get(k.ref)) } });
  }
  parts.push({ section: 'workspaces', refs: [...touched] });
}

interface Sent {
  /** What was offered of the kinds and actions, so an unchanged offer is not sent again until the next whole push. */
  readonly offered: string;
  readonly rejected: ReadonlySet<string>;
  /** A refusal that named no key: nothing this run sent is kept, so the next whole push sends it again. */
  readonly unkeyed: boolean;
}

/** Sends one run: what changed, or, as a snapshot, everything as it will stand, an unchanged thing by its digest where the catalog takes that. */
async function send(ctx: AppContext, w: Pick<Where, 'orgId' | 'org' | 'hub'>, setting: CatalogPush, full: boolean, fresh: readonly Fresh[], changed: readonly Fresh[], gone: readonly Kept[], log: AppContext['log']): Promise<Sent> {
  const { orgId, org, hub } = w;
  const token = await secretResolver(ctx.db, ctx.config.SECRETS_KEY, orgId, log)(setting.token);
  const call = async (method: string, path: string, body?: unknown): Promise<Record<string, unknown>> => {
    const res = await ctx.fetch(`${setting.url}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await res.text();
    if (!res.ok) throw new Error(`catalog ${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  };
  const kinds = { blueprints: offered(setting.people?.blueprint, setting.features) };
  const actions = setting.approvals?.delegate ? approvalActions(hub, setting.approvals.blueprint, setting.approvals.delegate) : [];
  const offer = digestOf({ blueprint: 'offer', key: '', title: '', fields: { kinds, approvals: setting.approvals ? approvalsBlueprint(setting.approvals.blueprint) : null, actions }, relations: {} });
  const last = (await ctx.db.query<{ offered: string }>('select offered from catalog_pushed where org_id = $1', [orgId]))[0]?.offered;
  if (full || last !== offer) {
    const answer = await call('PUT', '/v1/ingest/blueprints', kinds);
    // A kind the catalog refuses (its source is not granted it) refuses every entity of it, so the push says which and why.
    if (Array.isArray(answer['rejected']) && answer['rejected'].length) log.warn('catalog.push.kinds-refused', { rejected: answer['rejected'] });
    if (setting.approvals) {
      // The approvals kind is the estate's: an offer adds only the values Vantage writes, and a refusal leaves the inventory to go on.
      await call('PUT', '/v1/ingest/blueprints', { blueprints: [approvalsBlueprint(setting.approvals.blueprint)] }).catch((err: unknown) => log.warn('catalog.push.approvals-kind', { blueprint: setting.approvals!.blueprint, error: (err as Error).message }));
      for (const a of actions) await call('PUT', `/v1/actions/${String(a['id'])}`, a).catch((err: unknown) => log.warn('catalog.push.action', { action: a['id'], error: (err as Error).message }));
    }
  }
  const snapshot = full || gone.length > 0;
  const run = await call('POST', '/v1/ingest/runs', { mode: snapshot ? 'snapshot' : 'incremental', scope: `vantage/${org}`, write: 'upsert' });
  const id = String(run['id']);
  const sightings = run['sightings'] === true;
  const body = (e: Entity, digest: string): unknown => (sightings ? { ...e, digest } : e);
  const moved = new Map(changed.map((f) => [placeOf(f.entity), f]));
  // What the run carries: what changed, or, for a snapshot, everything as it will stand.
  let items: unknown[];
  let bodies = new Map<string, Entity>();
  if (!snapshot) items = changed.map((f) => body(f.entity, f.digest));
  else if (full) items = fresh.map((f) => (sightings && !moved.has(placeOf(f.entity)) ? { blueprint: f.entity.blueprint, key: f.entity.key, digest: f.digest } : body(f.entity, f.digest)));
  else {
    const goneAt = new Set(gone.map(placeOf));
    const standing = (await keptOf(ctx.db, orgId, 'all')).filter((k) => !goneAt.has(placeOf(k)) && !moved.has(placeOf(k)));
    if (!sightings) bodies = await bodiesOf(ctx.db, orgId, 'all');
    items = [...changed.map((f) => body(f.entity, f.digest)), ...standing.map((k) => (sightings ? { blueprint: k.blueprint, key: k.key, digest: k.digest } : bodies.get(placeOf(k))!))];
  }
  const rejected = new Set<string>();
  let unkeyed = false;
  try {
    const write = async (batch: readonly unknown[]): Promise<{ blueprint: string; key: string }[]> => {
      const answer = await call('PUT', `/v1/ingest/runs/${encodeURIComponent(id)}/entities`, { entities: batch });
      const refused = Array.isArray(answer['rejected']) ? (answer['rejected'] as { blueprint?: string; key?: string }[]) : [];
      if (refused.length) log.warn('catalog.push.rejected', { run: id, rejected: refused });
      for (const r of refused) {
        if (r.key) rejected.add(`${r.blueprint ?? ''}\n${r.key}`);
        else unkeyed = true;
      }
      return Array.isArray(answer['wanted']) ? (answer['wanted'] as { blueprint: string; key: string }[]) : [];
    };
    const wanted: { blueprint: string; key: string }[] = [];
    for (let i = 0; i < items.length; i += BATCH) wanted.push(...(await write(items.slice(i, i + BATCH))));
    // A sighting the catalog could not take is sent whole, in the same run.
    if (wanted.length) {
      const at = new Map(fresh.map((f) => [placeOf(f.entity), f]));
      const kept = await bodiesOf(ctx.db, orgId, wanted.filter((x) => !at.has(placeOf(x))));
      const whole = wanted.flatMap((x) => {
        const f = at.get(placeOf(x));
        const e = f?.entity ?? kept.get(placeOf(x));
        return e ? [body(e, f?.digest ?? digestOf(e))] : [];
      });
      for (let i = 0; i < whole.length; i += BATCH) await write(whole.slice(i, i + BATCH));
    }
    await call('POST', `/v1/ingest/runs/${encodeURIComponent(id)}/commit`);
  } catch (err) {
    await call('POST', `/v1/ingest/runs/${encodeURIComponent(id)}/fail`, { reason: (err as Error).message.slice(0, 500) }).catch(() => undefined);
    throw err;
  }
  log.info('catalog.push', { run: id, mode: snapshot ? 'snapshot' : 'incremental', sent: items.length, changed: changed.length, gone: gone.length, rejected: rejected.size, sightings });
  return { offered: offer, rejected, unkeyed };
}
