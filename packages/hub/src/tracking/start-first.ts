/**
 * What a start should bring with it. An item that waits on other work
 * starts all of it that nobody started, in order, itself last (VAN-5084).
 * And what an epic needs started before it can go to its end (VAN-3164 point
 * 3): the open work outside it that its parts wait on, followed to the
 * end, that nobody started. The epic's own page and every list that starts
 * one say it before the press, and offer to start all of it in order. It
 * reads only the work the epic leads to, never a whole program.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { itemUrl } from '../web/work-views.ts';
import { startReach } from '../starters.ts';
import { reachOf, visibleWhere } from './access.ts';
import { WAITS } from './facts.ts';
import { NOT_BUILDERS } from './go.ts';
import { STARTED } from './start-beyond.ts';
import { inWaitOrder, startOrder, stillNeeds, type OrderPart } from './start-order.ts';
import { ASIDE } from './zoom-read.ts';

const byKey = new Intl.Collator('en', { numeric: true }).compare;
const OPEN = "('not-started', 'in-progress')";

interface Named {
  readonly key: string;
  readonly title: string;
  readonly href: string;
}

/** Unstarted work an epic needs from outside it, and one press that starts all of it. */
export interface StartFirst {
  /** How many parts, the epics that hold them, first to start first, and any in no epic. */
  readonly parts: number;
  readonly epics: readonly (Named & { readonly n: number; readonly of: number })[];
  readonly loose: readonly Named[];
  /** The part all of it begins at. */
  readonly begins?: string;
  /** The epic's own unstarted parts, and how many of them could start now. */
  readonly own: number;
  readonly free: number;
  /** Everything to start, in order, the epic last; none where the reader may not start all of it. */
  readonly goals?: readonly string[];
}

interface Row {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly ws: string;
  readonly parent_id: string | null;
  readonly waits: readonly string[];
  readonly moving: boolean;
  readonly blocked: boolean;
  readonly builds: boolean;
  readonly aside: boolean;
  readonly seen: boolean;
  /** The item at the top above it, and how many open parts that has. */
  readonly top: string;
  readonly top_id: string;
}

/** The open work an item leads to, itself included: what it and its parts wait on, followed to the end, with where each stands. */
async function farFrom(ctx: AppContext, p: Principal, id: string): Promise<Row[]> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  return ctx.dbRead.query<Row>(
    `with recursive far(id) as (
       select $1::text
       union select t.id from far cross join lateral (select l.target as id from item_links l where l.item_id = far.id and l.rel = 'waits-on' union all select c.id from items c where c.parent_id = far.id) x join items t on t.id = x.id and t.class in ${OPEN})
     select i.id, i.key, i.title, w.slug as ws, i.parent_id, ${STARTED} as moving, ${WAITS} as blocked, coalesce(k.root, '') <> all($2::text[]) as builds, ${ASIDE} as aside, ${vis.sql} as seen, up.key as top, up.id as top_id,
            array(select t.key from item_links l join items t on t.id = l.target where l.item_id = i.id and l.rel = 'waits-on' and t.class in ${OPEN}) as waits
       from items i join workspaces w on w.id = i.workspace_id join item_kinds k on k.id = i.kind_id
       cross join lateral (with recursive up(id, key, parent_id) as (select i.id, i.key, i.parent_id union all select a.id, a.key, a.parent_id from up join items a on a.id = up.parent_id) select id, key from up where parent_id is null) up
      where i.id in (select id from far)`,
    [id, [...NOT_BUILDERS], ...vis.params],
  );
}

/**
 * Everything one press starts for an item that waits on work (VAN-5084):
 * each unstarted item in its way that the reader may start, what it waits
 * on first, and the item itself last, unless it is started. Work already started is left alone,
 * work with parts is started whole, and what no builder takes, or the
 * reader may not start, is left out: the item still waits for it. None
 * when nothing but the item itself is left to start.
 */
export async function startChain(ctx: AppContext, p: Principal, item: { readonly id: string; readonly key: string }): Promise<readonly string[] | undefined> {
  const rows = await farFrom(ctx, p, item.id);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const above = (r: Row): Row[] => {
    const out: Row[] = [];
    for (let at = r.parent_id ? byId.get(r.parent_id) : undefined; at && !out.includes(at); at = at.parent_id ? byId.get(at.parent_id) : undefined) out.push(at);
    return out;
  };
  const ups = new Map(rows.map((r) => [r.id, above(r)]));
  const self = byId.get(item.id);
  const own = (r: Row): boolean => r.id === item.id || ups.get(r.id)!.some((u) => u.id === item.id) || (!!self && ups.get(self.id)!.includes(r));
  const waited = new Set(rows.flatMap((r) => r.waits));
  const named = rows.filter((r) => waited.has(r.key) && !own(r));
  // A part of work that is started whole starts with it.
  const whole = named.filter((r) => !ups.get(r.id)!.some((u) => named.includes(u)));
  const inside = (r: Row): Row[] => rows.filter((x) => x.id === r.id || ups.get(x.id)!.includes(r));
  const holds = new Map(whole.flatMap((r) => inside(r).map((x) => [x.key, r.key] as const)));
  const moving = (r: Row): boolean => {
    const parts = inside(r).filter((x) => x.builds && !rows.some((c) => c.parent_id === x.id));
    return r.moving || (parts.length > 0 && parts.every((x) => x.moving));
  };
  const open = whole.filter((r) => r.builds && r.seen && !r.aside && !moving(r));
  if (!open.length) return undefined;
  const reach = await startReach(ctx.dbRead, p.userId, open.map((r) => r.id));
  const goals = open.filter((r) => reach.get(r.id) === 'starts').map((r) => r.key).sort(byKey);
  if (!goals.length) return undefined;
  const parts = whole.map((r) => ({ key: r.key, waits: [...new Set(inside(r).flatMap((x) => x.waits.flatMap((w) => holds.get(w) ?? [])))].filter((w) => w !== r.key) }));
  return [...inWaitOrder(parts, goals), ...(self?.moving ? [] : [item.key])];
}

export async function startFirst(ctx: AppContext, p: Principal, epic: { readonly id: string; readonly key: string }): Promise<StartFirst | undefined> {
  const db = ctx.dbRead;
  const rows = await farFrom(ctx, p, epic.id);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const parents = new Set(rows.flatMap((r) => r.parent_id ?? []));
  const taken = rows.filter((r) => r.builds && !parents.has(r.id));
  const inEpic = (r: Row): boolean => r.top_id !== r.id && !r.aside;
  const parts = taken.filter((r) => r.top_id !== epic.id || !r.aside).map((r): OrderPart => ({ key: r.key, ...(inEpic(r) ? { epic: r.top } : {}), waits: r.waits, moving: r.moving, free: !r.blocked && !r.aside }));
  const under = new Map<string, string[]>();
  for (const r of taken) for (let at = r.parent_id ? byId.get(r.parent_id) : undefined; at; at = at.parent_id ? byId.get(at.parent_id) : undefined) (under.get(at.key) ?? under.set(at.key, []).get(at.key)!).push(r.key);
  const tops = [...new Map(taken.filter(inEpic).map((r) => [r.top, r.top_id]))];
  const order = startOrder(parts, tops.map(([key]) => ({ key, ...(key === epic.key ? { waits: byId.get(epic.id)?.waits ?? [] } : {}) })), under);
  const own = order.find((e) => e.epic === epic.key);
  if (!own?.needs.length) return undefined;
  const need = stillNeeds(order, own);
  const named = new Map(rows.map((r) => [r.key, r]));
  // Of an epic that is needed for one part, only that part is read above; how many it has in all is asked here.
  const all = new Map(
    (
      await db.query<{ key: string; title: string; ws: string; n: number }>(
        `select e.key, e.title, w.slug as ws, (with recursive down(id) as (select e.id union all select c.id from down join items c on c.parent_id = down.id and c.class in ${OPEN})
                  select count(*)::int from items i join item_kinds k on k.id = i.kind_id where i.id in (select id from down) and i.id <> e.id and coalesce(k.root, '') <> all($2::text[]) and not ${ASIDE} and not exists (select 1 from items c where c.parent_id = i.id and c.class in ${OPEN})) as n
           from items e join workspaces w on w.id = e.workspace_id where e.key = any($1::text[])`,
        [need.epics.map((x) => x.key), [...NOT_BUILDERS]],
      )
    ).map((e) => [e.key, e]),
  );
  const wanted = [...need.epics.flatMap((x) => x.keys), ...need.loose.flatMap((k) => k ?? [])];
  const shown = (r: { readonly key: string; readonly title: string; readonly ws: string }): Named => ({ key: r.key, title: r.title, href: itemUrl(r.ws, r.key) });
  // An epic with a part the reader may not see is not named: its parts count, and no press starts them.
  const seen = (x: { readonly keys: readonly string[] }): boolean => x.keys.every((k) => named.get(k)!.seen);
  const reach = await startReach(ctx.db, p.userId, wanted.map((k) => named.get(k)!.id));
  const may = wanted.every((k) => named.get(k)!.seen && reach.has(named.get(k)!.id));
  return {
    parts: need.parts,
    epics: need.epics.filter(seen).map((x) => ({ ...shown(all.get(x.key)!), n: x.keys.length, of: all.get(x.key)!.n })),
    loose: need.loose.flatMap((k) => (k && named.get(k)!.seen ? [shown(named.get(k)!)] : [])),
    ...(need.begins && named.get(need.begins)!.seen ? { begins: need.begins } : {}),
    own: own.left,
    free: own.free,
    ...(may ? { goals: [...inWaitOrder(parts, wanted, under), epic.key] } : {}),
  };
}
