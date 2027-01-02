/**
 * Whoever changes the ground says what it shakes (VAN-0007). A change to a
 * record's substance, the acceptance of a record on a spine seam, or a new
 * body for an item would make approved work stale (VAN-3111). A read
 * shows that work before the change, and the writer marks each such item
 * they write: `holds`, a verdict that it still holds, or `reshape`, which
 * sends it back to be shaped. A change that leaves one unmarked is saved,
 * and its answer hands the writer the item and the call that marks it.
 * The hub runs no model for any of it; the writer already holds the change.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { HttpError } from '../http.ts';
import { itemLink } from '../text/links.ts';
import { findItem } from './access.ts';
import { membersOf, openMoves } from './gate.ts';
import { MOVED_MAX } from './footing-read.ts';
import { ITEM_GROUND, PINNED, STALE } from './sql-rules.ts';
import { holds } from './recheck.ts';
import { move, note } from './write.ts';
import type { Marks } from './footing.ts';

/** What a write moves: a record whose substance changes or that is accepted, or an item whose body changes. `planned` reaches work not approved yet that rests on the record. */
export type Ground =
  | { readonly kind: 'record'; readonly id: string; readonly ref: string; readonly changes: boolean; readonly accepts: boolean; readonly planned?: boolean }
  | { readonly kind: 'item'; readonly id: string; readonly key: string };

/** An approved item a write would make stale. */
export interface Shaken {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly url: string;
  readonly ws: string;
  /** Approved, so a verdict that it holds moves its pin; planned work has no pin to move. */
  readonly pinned?: boolean;
}

const RESTS_ON_RECORD = "(i.footing -> 'records') @> (select jsonb_build_array(jsonb_build_object('id', d.id, 'v', d.substance)) from decisions d where d.id = $2)";
const BESIDE_ON_A_SEAM = `exists (select 1 from jsonb_to_recordset(i.footing -> 'records') f(id text, v text) join spine_seams a on a.decision_id = f.id join spine_seams b on b.workspace_id = a.workspace_id and b.n = a.n where b.decision_id = $2 and f.id <> $2)
  and not (i.footing -> 'records') @> jsonb_build_array(jsonb_build_object('id', $2::text))
  and not exists (select 1 from item_links il where il.item_id = i.id and il.rel = 'decision' and il.target = $2)`;
const RESTS_ON_ITEM = "(i.footing -> 'items') @> (select jsonb_build_array(jsonb_build_object('id', u.id, 'v', u.body_id)) from item_rows u where u.id = $2)";

function condition(g: Ground): string | undefined {
  if (g.kind === 'item') return RESTS_ON_ITEM;
  const any = [...(g.changes ? [RESTS_ON_RECORD] : []), ...(g.accepts ? [`(${BESIDE_ON_A_SEAM})`] : [])];
  return any.length ? `(${any.join(' or ')})` : undefined;
}

/** Work not approved yet, or never pinned, that rests on the record a write changes (VAN-0025): planned work is shaken too, not only approved work. */
const PLANNED_ON_RECORD = `(not ${PINNED} and i.class not in ('done', 'parked') and exists (select 1 from ${ITEM_GROUND} g where g.item_id = i.id and g.record_id = $2))`;

/** The open items that are not stale now and that the write would make stale: approved work by what it was approved against, planned work by what it rests on. */
export async function shakenBy(ctx: Pick<AppContext, 'db' | 'config'>, orgId: string, grounds: readonly Ground[]): Promise<Shaken[]> {
  const out = new Map<string, Shaken>();
  for (const g of grounds) {
    const cond = condition(g);
    if (!cond) continue;
    const planned = g.kind === 'record' && g.changes && g.planned ? ` or ${PLANNED_ON_RECORD}` : '';
    const rows = await ctx.db.query<{ id: string; key: string; title: string; ws: string; ws_id: string; pinned: boolean }>(
      `select i.id, i.key, i.title, w.slug as ws, w.id as ws_id, ${PINNED} as pinned from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
       where i.org_id = $1 and ((${PINNED} and not ${STALE} and ${cond})${planned}) order by i.number, i.key`,
      [orgId, g.id],
    );
    for (const r of rows) out.set(r.id, { id: r.id, key: r.key, title: r.title, url: itemLink(ctx, r.ws, r.key), ws: r.ws_id, pinned: r.pinned });
  }
  return [...out.values()];
}

/** The approved work accepting a proposed record would put out of date, for a reader; a revision's work is read by workOfRevision (ruling-work.ts). */
export async function shakenByRuling(ctx: AppContext, p: Principal, record: { readonly id: string; readonly ref: string; readonly status: string }): Promise<{ items: Shaken[]; hidden: number } | undefined> {
  if (record.status !== 'proposed') return undefined;
  const all = await shakenBy(ctx, p.orgId, [{ kind: 'record', id: record.id, ref: record.ref, changes: true, accepts: true }]);
  const open = new Set((await accessibleWorkspaces(ctx.db, p)).map((w) => w.id));
  const items = all.filter((s) => open.has(s.ws));
  return { items, hidden: all.length - items.length };
}

/** The ids a write moves, which a `holds` mark judges. */
const groundIds = (grounds: readonly Ground[]): Set<string> => new Set(grounds.map((g) => g.id));

/** What a write would shake that its writer may change, with the state a reshape sends each back to. */
export interface Writable extends Shaken {
  readonly back: string | undefined;
}

/** The items of these the writer may change, each with the state a reshape sends it back to. */
export async function writableOf(ctx: AppContext, p: Principal, shaken: readonly Shaken[]): Promise<Writable[]> {
  const authored = new Set((await accessibleWorkspaces(ctx.db, p)).filter((w) => w.role === 'author').map((w) => w.id));
  const out: Writable[] = [];
  for (const s of shaken.filter((x) => authored.has(x.ws))) {
    const f = await findItem(ctx, p, s.key);
    const def = f.kind.definition;
    const shaping = new Set(def.moves.filter((m) => m.approval).map((m) => m.from));
    const back = openMoves(def, f.item, f.caller, await membersOf(ctx.db, p.orgId, def)).find((o) => shaping.has(o.to))?.to;
    out.push({ ...s, back });
  }
  return out;
}

/** Hears one line the answer to a write carries: what its writer still owes, or what the hub took for granted. */
export type Tell = (line: string) => void;

/**
 * The work a write shakes that its writer may change, to act on once the
 * write lands. The writer hears of each item they left unmarked, and of a
 * mark on work the write leaves standing, which does nothing. Items in
 * workspaces they do not write go stale for their owners.
 */
export async function shakenWork(ctx: AppContext, p: Principal, what: string, grounds: readonly Ground[], marks: Marks | undefined, tell: Tell = () => {}): Promise<Writable[]> {
  const shaken = await writableOf(ctx, p, await shakenBy(ctx, p.orgId, grounds));
  const given = marks ?? {};
  const keys = new Set(shaken.map((s) => s.key));
  const stray = Object.keys(given).filter((k) => !keys.has(k));
  if (stray.length) tell(`the mark${stray.length === 1 ? '' : 's'} on ${stray.join(', ')} did nothing: ${what} leaves ${stray.length === 1 ? 'it' : 'them'} standing`);
  const open = shaken.filter((s) => !given[s.key]);
  const approved = open.filter((s) => s.pinned);
  const planned = open.filter((s) => !s.pinned);
  const named = (list: readonly Writable[]): string => `${list.slice(0, MOVED_MAX).map((s) => `[${s.key} (${s.title})](${s.url})`).join('; ')}${list.length > MOVED_MAX ? `; ${list.length - MOVED_MAX} more: vantage_outline {"address": "?${grounds.map((g) => `rests-on: ${g.kind === 'record' ? g.ref : g.key}`).join(' or ')} state: open"}` : ''}`;
  if (approved.length) tell(`${what} moves what approved work rests on, so it is out of date until you judge it: ${named(approved)}. Read each now. It still holds: vantage_item {"actions": [{"item": "${approved[0]!.key}", "holds": {"note": "why"}}]}. It does not: move it back to be shaped, with a note`);
  if (planned.length) tell(`planned work rests on it too: ${named(planned)}. Patch any whose text is now wrong`);
  return shaken;
}

/**
 * The approved work a waiting revision's proposer marked `holds`, as it is when a ruler accepts it. Work moves while
 * a revision waits, so a mark on an item the ruling no longer shakes does nothing and never refuses the ruling. A
 * `reshape` mark needs nothing here: the ruling sends back all the work it held (held.ts).
 */
export async function markedStanding(ctx: AppContext, p: Principal, grounds: readonly Ground[], marks: Marks | undefined): Promise<Writable[]> {
  if (!marks || !grounds.length) return [];
  return writableOf(ctx, p, (await shakenBy(ctx, p.orgId, grounds)).filter((s) => marks[s.key] === 'holds'));
}

/** Acts on the writer's marks once the write has landed; a reshape the writer may not move leaves a note for the item's owner instead. */
export async function applyMarks(ctx: AppContext, p: Principal, shaken: readonly Writable[], marks: Marks | undefined, grounds: readonly Ground[], change: string): Promise<void> {
  const only = groundIds(grounds);
  for (const s of shaken) {
    const mark = marks?.[s.key];
    try {
      if (mark === 'holds' && s.pinned) await holds(ctx, p, s.key, { note: `${change}. This work is still right.`, only }, undefined);
      else if (mark === 'reshape' && s.back) await move(ctx, p, s.key, { to: s.back, note: `${change}. This work goes back to be planned again.` }, undefined);
      else if (mark === 'reshape') await note(ctx, p, s.key, `${change}. Whoever changed it says this work is no longer right as planned. Its owner can send it back to be planned again.`, undefined);
    } catch (err) {
      // The write has landed; an item that changed in between stays stale, and its owner judges it.
      if (!(err instanceof HttpError)) throw err;
      ctx.log.warn('footing.mark_failed', { item: s.key, mark, status: err.status, message: err.message });
    }
  }
}

/**
 * The open work a change to an accepted record's substance would shake, as a read of the record says it, so its
 * writer marks each item in the write that changes it (VAN-3111). Undefined
 * when nothing the reader writes rests on it.
 */
export async function restingLine(ctx: AppContext, p: Principal, record: { readonly id: string; readonly ref: string; readonly status: string }): Promise<string | undefined> {
  if (record.status !== 'accepted') return undefined;
  const items = await writableOf(ctx, p, await shakenBy(ctx, p.orgId, [{ kind: 'record', id: record.id, ref: record.ref, changes: true, accepts: false, planned: true }]));
  if (!items.length) return undefined;
  const shown = items.slice(0, MOVED_MAX).map((s) => `[${s.key} (${s.title})](${s.url})`);
  const more = items.length > MOVED_MAX ? `; ${items.length - MOVED_MAX} more: vantage_outline {"address": "?rests-on: ${record.ref} state: open"}` : '';
  return `--- open work rests on ${record.ref}: ${shown.join('; ')}${more}. A write that changes its Decision or Context marks each in the record's own header, the lines between --- at its top, in the same write: touches: { ${items[0]!.key}: holds } when it still holds as it stands, or reshape to send it back to be shaped; it is read for that write and never kept (guide#decision-records-in-a-hub) ---`;
}
