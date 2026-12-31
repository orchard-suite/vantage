/**
 * The move from a prefix for each kind to a code for each space
 * (VAN-3144). A kind that kept numbers of its own gives its items to its
 * space's series: each takes the next number there, in the order it was
 * made, and an event in its history says which key it held. The kind's
 * code is retired, so it still finds every item it named. A space's pass
 * is one transaction, and a space with nothing left to move is passed
 * over, so the pass stops and goes on without moving an item twice. A
 * space that mirrors a tracker is left as it stands: its tickets bring
 * their own keys.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { codeOf, seriesChoice, spaceSeries, type SpaceRow } from './codes.ts';
import { lockItems } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { itemsByKey } from './keys.ts';
import type { KindRow } from './kinds.ts';
import { append, HUB, stateById, type Actor } from './store.ts';

/** One item's key before and after. */
export interface KeyMove {
  readonly id: string;
  readonly from: string;
  readonly to: string;
}

/** What the pass does, or would do, to one space. */
export interface SpaceRekey {
  readonly workspace: string;
  /** The code its keys carry from then on. */
  readonly code: string;
  /** The codes its kinds give up, each still a name for every item it named. */
  readonly retired: readonly string[];
  /** The items whose keys stand. */
  readonly kept: number;
  readonly moved: readonly KeyMove[];
}

/**
 * Gives items to a series, in the order given: each takes the next number
 * there, and a `renumbered` event names the key it held. An item already
 * in the series is left alone. The caller holds the transaction.
 */
export async function intoSeries(tx: Db, orgId: string, ids: readonly string[], series: string, actor: Actor = HUB): Promise<KeyMove[]> {
  if (!ids.length) return [];
  await lockItems(tx, ids);
  const code = await codeOf(tx, series);
  const kinds = new Map<string, { def: KindRow['definition']; members: Awaited<ReturnType<typeof membersOf>> }>();
  const moves: KeyMove[] = [];
  for (const id of ids) {
    const s = await stateById(tx, id, true);
    if (!s || s.series === series) continue;
    let kind = kinds.get(s.kindId);
    if (!kind) {
      const row = await maybe<Pick<KindRow, 'definition'>>(tx, 'select definition from item_kinds where id = $1', [s.kindId]);
      if (!row) continue;
      kind = { def: row.definition, members: await membersOf(tx, orgId, row.definition) };
      kinds.set(s.kindId, kind);
    }
    const n = await tx.query<{ number: number }>('update key_series set next_number = next_number + 1 where id = $1 returning next_number - 1 as number', [series]);
    const number = Number(n[0]!.number);
    const key = `${code}-${number}`;
    const { def, members } = kind;
    await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'renumbered', series, number, key, from: s.key }, actor, key: undefined, answer: `${s.key} is ${key} now`, named: (x) => namedBy(def, x, members) });
    moves.push({ id: s.id, from: s.key, to: key });
  }
  return moves;
}

type Space = SpaceRow;

interface OwnSeries {
  readonly id: string;
  readonly series_id: string;
  readonly code: string;
}

/** The kinds of a space that still keep numbers of their own. */
const ownSeries = (db: Db, workspaceId: string): Promise<OwnSeries[]> =>
  db.query<OwnSeries>('select k.id, k.series_id, c.code from item_kinds k join key_codes c on c.series_id = k.series_id and c.retired_at is null where k.workspace_id = $1 and k.series_id is not null order by k.created_at, k.id', [workspaceId]);

/** The spaces the pass still has to move: each holds a kind with numbers of its own and mirrors no tracker. */
export async function rekeyPending(db: Db, orgId: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `select w.id from workspaces w
      where w.org_id = $1 and exists (select 1 from item_kinds k where k.workspace_id = w.id and k.series_id is not null)
        and not exists (select 1 from workspace_mirrors m where m.workspace_id = w.id and m.live)
      order by w.created_at, w.id`,
    [orgId],
  );
  return rows.map((r) => r.id);
}

/** A space's pass, worked out and not written: the code it takes and each key that changes. */
async function planned(tx: Db, ws: Space): Promise<{ plan: SpaceRekey; leaving: OwnSeries[]; ids: string[] }> {
  const own = await ownSeries(tx, ws.id);
  const choice = ws.series_id ? undefined : await seriesChoice(tx, ws);
  const code = ws.series_id ? await codeOf(tx, ws.series_id) : choice!.code;
  const stays = ws.series_id ?? choice?.adopt?.series_id;
  const leaving = own.filter((k) => k.series_id !== stays);
  const items = await tx.query<{ id: string; key: string }>('select id, key from item_rows where series_id = any($1::text[]) order by created_at, number, id', [leaving.map((k) => k.series_id)]);
  const kept = stays ? Number((await tx.query<{ n: number }>('select count(*)::int as n from item_rows where series_id = $1', [stays]))[0]!.n) : 0;
  const next = stays ? Number((await tx.query<{ n: number }>('select next_number as n from key_series where id = $1', [stays]))[0]!.n) : 1;
  const moved = items.map((i, at) => ({ id: i.id, from: i.key, to: `${code}-${next + at}` }));
  return { plan: { workspace: ws.slug, code, retired: leaving.map((k) => k.code), kept, moved }, leaving, ids: items.map((i) => i.id) };
}

const spaceRow = (db: Db, workspaceId: string, lock: boolean): Promise<Space | undefined> =>
  maybe<Space>(db, `select id, org_id, kind, name, slug, owner_user_id, series_id from workspaces where id = $1${lock ? ' for update' : ''}`, [workspaceId]);

/** Moves one space's items to its code, in one transaction; answers what moved. */
export async function rekeySpace(ctx: AppContext, workspaceId: string): Promise<SpaceRekey | undefined> {
  const done = await ctx.db.transaction(async (tx) => {
    const ws = await spaceRow(tx, workspaceId, true);
    if (!ws) return undefined;
    if (await maybe(tx, 'select 1 as x from workspace_mirrors where workspace_id = $1 and live', [workspaceId])) return undefined;
    const { plan, leaving, ids } = await planned(tx, ws);
    const series = await spaceSeries(tx, workspaceId);
    const moved = await intoSeries(tx, ws.org_id, ids, series);
    // The kind's code is retired: its home stays the series its items left, where each old number is kept.
    for (const k of leaving) {
      await tx.query('update key_codes set retired_at = now(), series_id = $2 where series_id = $1 and retired_at is null', [k.series_id, series]);
      await tx.query('update item_kinds set series_id = null where id = $1', [k.id]);
    }
    return { ...plan, moved };
  });
  if (done) ctx.log.info('rekey.space', { workspaceId, code: done.code, kept: done.kept, moved: done.moved.length, retired: done.retired });
  return done;
}

/** Thrown to roll a dry run's transaction back. */
class DryRunDone extends Error {}

/**
 * The whole pass as it would run, space by space, and writes nothing. Each
 * space takes its code in turn inside one transaction that is rolled back,
 * so two spaces that would grow the same code show the codes they would
 * really take.
 */
export async function rekeyDryRun(db: Db, orgId: string): Promise<{ items: number; spaces: SpaceRekey[] }> {
  const spaces: SpaceRekey[] = [];
  try {
    await db.transaction(async (tx) => {
      for (const id of await rekeyPending(tx, orgId)) {
        const ws = await spaceRow(tx, id, false);
        if (!ws) continue;
        spaces.push((await planned(tx, ws)).plan);
        await spaceSeries(tx, id);
      }
      throw new DryRunDone();
    });
  } catch (e) {
    if (!(e instanceof DryRunDone)) throw e;
  }
  return { items: await itemCount(db, orgId), spaces };
}

const itemCount = async (db: Db, orgId: string): Promise<number> => Number((await db.query<{ n: number }>('select count(*)::int as n from item_rows where org_id = $1', [orgId]))[0]!.n);

/** What the check found: counts, and every key that no longer finds its item. */
export interface RekeyCheck {
  readonly items: number;
  /** The keys items gave up, each of which must still find its item. */
  readonly old: number;
  /** Old keys that find another item, or none. */
  readonly wrong: readonly string[];
  /** Old keys a rename ended on purpose, by taking their code again later (VAN-3144). */
  readonly ended: number;
  /** Keys two items carry. */
  readonly twice: number;
  /** Spaces the pass has not moved yet. */
  readonly pending: number;
}

/**
 * Proves the pass: every key an item gave up still finds that item, no
 * two items share a key, and no space is left. A key whose code a rename
 * took again after the item gave it up was ended on purpose, and counts
 * apart from the wrong ones.
 */
export async function rekeyCheck(db: Db, orgId: string): Promise<RekeyCheck> {
  // The history is read item by item, a thousand at a time, never searched across the log.
  const ids = (await db.query<{ id: string }>('select id from item_rows where org_id = $1 order by id', [orgId])).map((r) => r.id);
  const taken = new Map((await db.query<{ code: string; created_at: Date }>('select code, created_at from key_codes where org_id = $1', [orgId])).map((r) => [r.code, r.created_at.getTime()]));
  const wrong: string[] = [];
  let old = 0;
  let ended = 0;
  for (let at = 0; at < ids.length; at += 1000) {
    const gave = await db.query<{ item_id: string; was: string; at: Date }>("select item_id, data->>'from' as was, at from item_events where item_id = any($1::text[]) and type = 'renumbered'", [ids.slice(at, at + 1000)]);
    if (!gave.length) continue;
    old += gave.length;
    const found = await itemsByKey(db, orgId, gave.map((r) => r.was));
    for (const r of gave) {
      if (found.get(r.was) === r.item_id) continue;
      const since = taken.get(r.was.slice(0, r.was.lastIndexOf('-')));
      if (since !== undefined && since > r.at.getTime()) ended++;
      else wrong.push(r.was);
    }
  }
  const twice = Number((await db.query<{ n: number }>('select count(*)::int as n from (select key from item_rows where org_id = $1 group by key having count(*) > 1) d', [orgId]))[0]!.n);
  return { items: ids.length, old, wrong, ended, twice, pending: (await rekeyPending(db, orgId)).length };
}
