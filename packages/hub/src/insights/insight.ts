/**
 * Insights as items (VAN-3032). An insight ends in an act: once an item,
 * a risk, or a proposal links `came-from` it, or it links `became` to
 * what it turned into, the hub links the other end and moves it to its
 * done state, in the same transaction, as a hub event. A decision record
 * it became has no other end. The program read lists a scope's open ones,
 * the most severe first.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { classOf, kindById, rootOf, type KindDef } from '../tracking/kinds.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { append, HUB, stateById } from '../tracking/store.ts';
import { scopeSql } from '../tracking/owner.ts';
import type { EventData, ItemState } from '../tracking/state.ts';
import { dayOf } from '../day.ts';
import { placedByRef } from '../decisions/repo.ts';
import type { Detector } from './detector.ts';
import { itemTransaction } from '../tracking/feed.ts';

export function isInsight(def: Pick<KindDef, 'base' | 'root'>): boolean {
  return rootOf(def) === 'insight';
}

/** A decision record an insight became, kept by its id. */
export const RECORD_TARGET = /^record:(.+)$/;

/** The insight among these ids that is still open, with its kind. */
async function openInsight(tx: Db, id: string): Promise<{ s: ItemState; def: KindDef } | undefined> {
  const s = await stateById(tx, id, true);
  if (!s || s.class !== 'not-started') return undefined;
  const kind = await kindById(tx, s.kindId);
  return kind && isInsight(kind.definition) ? { s, def: kind.definition } : undefined;
}

/**
 * Ends each open insight the events of a write act on: a `came-from` link
 * to one, or a `became` link from one. Call inside the write's
 * transaction, after its events. Answers the keys it moved.
 */
export async function actOnInsights(tx: Db, orgId: string, events: readonly { readonly id: string; readonly data: EventData }[], said?: string): Promise<string[]> {
  const moved: string[] = [];
  for (const e of events) {
    if (e.data.type !== 'linked' || (e.data.rel !== 'came-from' && e.data.rel !== 'became')) continue;
    const insightId = e.data.rel === 'came-from' ? e.data.target : e.id;
    const found = await openInsight(tx, insightId);
    if (!found) continue;
    const { def } = found;
    let s = found.s;
    const members = await membersOf(tx, orgId, def);
    const named = (x: ItemState): ReturnType<typeof namedBy> => namedBy(def, x, members);
    const other = e.data.rel === 'came-from' ? e.id : e.data.target;
    const onItem = !RECORD_TARGET.test(other) && !other.startsWith('incident:');
    if (e.data.rel === 'came-from' && !s.links.some((l) => l.rel === 'became' && l.target === other)) {
      s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'linked', rel: 'became', target: other }, actor: HUB, key: undefined, answer: `${s.key} became what links came-from it`, named });
    }
    if (e.data.rel === 'became' && onItem) {
      const item = await stateById(tx, other, true);
      if (item && !item.links.some((l) => l.rel === 'came-from' && l.target === s.id)) {
        const kind = await kindById(tx, item.kindId);
        const m = kind ? await membersOf(tx, orgId, kind.definition) : new Map();
        await append(tx, { orgId, itemId: item.id, before: item, data: { type: 'linked', rel: 'came-from', target: s.id }, actor: HUB, key: undefined, answer: `${item.key} came from ${s.key}`, named: (x) => (kind ? namedBy(kind.definition, x, m) : []) });
      }
    }
    const act = def.moves.find((m) => m.from === s.state && classOf(def, m.to) === 'done' && (m.who ?? []).includes('proof'));
    if (!act) continue;
    const followed = onItem ? (await stateById(tx, other, true))?.key : undefined;
    await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to: act.to, class: 'done', note: said ?? (followed ? `Followed up in ${followed}.` : 'Followed up.'), grade: 'proven' }, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${act.to} by what it became`, named });
    moved.push(s.key);
  }
  return moved;
}

export interface InsightRow {
  readonly key: string;
  readonly title: string;
  readonly severity: string;
  readonly detector: string;
  /** The day it was raised. */
  readonly raised: string;
}

const PAGE = 50;
const SEVERITY = "case i.labels ->> 'severity' when 'high' then 0 when 'medium' then 1 when 'low' then 2 else 3 end";

/** A scope's open insights (and the scopes under it, or with `own` only those it keeps itself) that the caller may see, the most severe first, then the oldest. */
export async function openInsights(ctx: AppContext, p: Principal, scope: string, limit = 20, own = false): Promise<{ rows: InsightRow[]; total: number }> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const where = `i.org_id = $1 and k.root = 'insight' and i.class = 'not-started' and ${scopeSql(1, 2, own)} and ${vis.sql}`;
  const params = [p.orgId, scope, ...vis.params];
  const total = Number((await ctx.dbRead.query<{ n: number }>(`select count(*)::int as n from items i join item_kinds k on k.id = i.kind_id where ${where}`, params))[0]?.n ?? 0);
  const rows = await ctx.dbRead.query<{ key: string; title: string; severity: string | null; detector: string | null; created_at: Date }>(
    `select i.key, i.title, i.labels ->> 'severity' as severity, i.labels ->> 'detector' as detector, i.created_at from items i join item_kinds k on k.id = i.kind_id where ${where} order by ${SEVERITY}, i.created_at, i.key limit ${Math.min(Math.max(1, limit), PAGE)}`,
    params,
  );
  return { total, rows: rows.map((r) => ({ key: r.key, title: r.title, severity: r.severity ?? 'unrated', detector: r.detector ?? 'filed by hand', raised: dayOf(r.created_at) })) };
}

/**
 * Ends the open insights of a detector whose finding is gone, the way the
 * detector says: by the record its subject names (the subject starts with
 * its citation), as acted on; or dismissed by the hub with the reason that
 * it no longer holds. Answers the keys it ended.
 */
export async function endGone(ctx: AppContext, orgId: string, detector: Pick<Detector, 'id' | 'about' | 'endsWhenGone'>, found: ReadonlySet<string>): Promise<string[]> {
  if (!detector.endsWhenGone) return [];
  const open = await ctx.db.query<{ id: string; subject: string }>(
    "select i.id, i.labels ->> 'subject' as subject from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and k.root = 'insight' and i.class = 'not-started' and i.labels ->> 'detector' = $2",
    [orgId, detector.id],
  );
  const ended: string[] = [];
  for (const x of open.filter((o) => !found.has(o.subject))) {
    if (detector.endsWhenGone === 'record') ended.push(...(await endByRecord(ctx, orgId, x.id, x.subject)));
    else ended.push(...(await dismissByHub(ctx, orgId, x.id, `Fixed: Vantage no longer sees that ${detector.about}.`, 'it no longer holds')));
  }
  return ended;
}

/**
 * Ends one open insight as acted on, by the record its subject names (the
 * subject starts with its citation): the hub links it `became` that
 * record, once the record no longer says what it found; `said` is the
 * note its ending carries, when the hub has more to say than that it was
 * followed up. Answers the keys it ended.
 */
export async function endByRecord(ctx: AppContext, orgId: string, insightId: string, subject: string, said?: string): Promise<string[]> {
  const record = await placedByRef(ctx.db, orgId, subject.split(' ')[0] ?? '');
  if (!record) return [];
  return itemTransaction(ctx.db, async (tx) => {
    const found = await openInsight(tx, insightId);
    if (!found) return [];
    const members = await membersOf(tx, orgId, found.def);
    const data: EventData = { type: 'linked', rel: 'became', target: `record:${record.id}` };
    await append(tx, { orgId, itemId: insightId, before: found.s, data, actor: HUB, key: undefined, answer: `${found.s.key} was fixed in the record`, named: (s) => namedBy(found.def, s, members) });
    return actOnInsights(tx, orgId, [{ id: insightId, data }], said);
  });
}

/**
 * Ends every open insight a retired detector raised: the hub dismisses it
 * with the reason the detector was retired. Answers the keys it ended.
 */
export async function endRetired(ctx: AppContext, orgId: string, retired: Readonly<Record<string, string>>): Promise<string[]> {
  const ids = Object.keys(retired);
  if (!ids.length) return [];
  const open = await ctx.db.query<{ id: string; detector: string }>(
    "select i.id, i.labels ->> 'detector' as detector from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and k.root = 'insight' and i.class = 'not-started' and i.labels ->> 'detector' = any($2::text[])",
    [orgId, ids],
  );
  const ended: string[] = [];
  for (const x of open) ended.push(...(await dismissByHub(ctx, orgId, x.id, retired[x.detector]!, 'its detector was retired')));
  return ended;
}

/**
 * The hub dismisses one open insight with a reason. A finding the hub
 * dismissed is raised again when it comes back (raise.ts); only a
 * person's dismissal keeps the same facts from being raised again.
 * Answers its key, or nothing when it was not open.
 */
export async function dismissByHub(ctx: AppContext, orgId: string, insightId: string, note: string, why: string): Promise<string[]> {
  return itemTransaction(ctx.db, async (tx) => {
    const found = await openInsight(tx, insightId);
    if (!found) return [];
    const { s, def } = found;
    const to = def.moves.find((m) => m.from === s.state && classOf(def, m.to) === 'parked')?.to;
    if (!to) return [];
    const members = await membersOf(tx, orgId, def);
    await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to, class: 'parked', note }, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${to}: ${why}`, named: (y) => namedBy(def, y, members) });
    return [s.key];
  });
}
