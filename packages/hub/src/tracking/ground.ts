/**
 * What an item stands on when someone moves it (VAN-0007): the criteria of
 * its Done when and which are open, the open items it waits on whose own
 * plan is not approved (its unknowns, VAN-3204; an unknown waits like any
 * item, VAN-3201), whether what its approval rests on moved (VAN-3111), and
 * how it weighed against its program's lines (VAN-3151).
 * Read once for a move and handed to the gate, which checks it and reads
 * nothing itself.
 */
import type { AppContext } from '../context.ts';
import { criteriaOf } from './criteria.ts';
import { bodyOf } from './read.ts';
import { HELD, STALE, UNANSWERED_WAIT, WAIT_NAME } from './sql-rules.ts';
import { byId } from '../load/loader.ts';
import type { ItemState } from './state.ts';
import { weighedOf, type Weighed } from './align-read.ts';
import { approvalOn, type Approval } from './approval-read.ts';

export interface Ground extends Weighed {
  /** How many criteria its Done when names. */
  readonly criteria: number;
  /** The criteria not met yet, each as `n. words`. */
  readonly open: readonly string[];
  /** The open items it waits on whose own plan is not approved, by key: its unknowns (VAN-3204). */
  readonly unknowns: readonly string[];
  /** What its approval rests on moved since (VAN-3111). */
  readonly stale: boolean;
  /** The waiting decisions that hold it, by the words people use (VAN-0025). */
  readonly held: readonly string[];
  /** How many items link came-from it: the work a request became (VAN-3155). */
  readonly became: number;
  /** Where a request stands with the approvers its type names (VAN-3155 point 8); none when it has none. */
  readonly approval?: Approval | undefined;
}

const READ = `select i.id, ${STALE} as stale,
  coalesce((select array_agg(${WAIT_NAME} order by l.target) from ${HELD} l where l.item_id = i.id), '{}') as held,
  coalesce((select array_agg(w.key order by w.key) from item_links l join items w on w.id = l.target
    where l.item_id = i.id and l.rel = 'waits-on' and ${UNANSWERED_WAIT}), '{}') as unknowns,
  (select count(*)::int from item_links l join items c on c.id = l.item_id where l.target = i.id and l.rel = 'came-from') as became
  from item_rows i join item_kinds k on k.id = i.kind_id where i.id = any($1::text[])`;

/** Every table the footing reads, so a write to one in the request reads it again. */
const FOOTING_TABLES = ['item_rows', 'item_links', 'item_kinds', 'item_events', 'item_keys', 'decisions', 'decision_registries', 'standard_editions', 'standard_conflicts', 'links', 'spine_seams', 'things', 'box_shipments', 'observed_items', 'source_runs', 'catalog_runs', 'supports'];

interface Footing {
  readonly id: string;
  readonly stale: boolean;
  readonly unknowns: string[];
  readonly held: string[];
  readonly became: number;
}

/** An item's footing, read with the request's other items' in one statement (VAN-3123). */
const footingOf = (ctx: Pick<AppContext, 'db'>, id: string): Promise<Footing | undefined> => byId('item-footing', id, FOOTING_TABLES, async (ids) => new Map((await ctx.db.query<Footing>(READ, [[...ids]])).map((r) => [r.id, r])));

/** The waiting decisions that hold an item, by name, from the same read as its footing. */
export const heldOf = async (ctx: Pick<AppContext, 'db'>, id: string): Promise<string[]> => (await footingOf(ctx, id))?.held ?? [];

export async function groundOf(ctx: AppContext, item: ItemState): Promise<Ground> {
  const footing = footingOf(ctx, item.id);
  const [list, row, weighed, approval] = await Promise.all([bodyOf(ctx, item).then((b) => criteriaOf(b, item.ticks)), footing, weighedOf(ctx.db, item), approvalOn(ctx.db, item)]);
  return { criteria: list.length, open: list.filter((c) => !c.tick).map((c) => `${c.n}. ${c.text}`), unknowns: row?.unknowns ?? [], stale: !!row?.stale, held: row?.held ?? [], became: row?.became ?? 0, ...(approval ? { approval } : {}), ...weighed };
}
