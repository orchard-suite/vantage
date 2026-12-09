/**
 * What an item stands on when someone moves it (VAN-0007): the criteria of
 * its Done when and which are open, the unknowns it waits on that nobody
 * answered yet, whether what its approval rests on moved (VAN-3111), and
 * how it weighed against its program's lines (VAN-3151).
 * Read once for a move and handed to the gate, which checks it and reads
 * nothing itself.
 */
import type { AppContext } from '../context.ts';
import { criteriaOf } from './criteria.ts';
import { bodyOf } from './read.ts';
import { STALE } from './sql-rules.ts';
import type { ItemState } from './state.ts';
import { weighedOf, type Weighed } from './align-read.ts';

export interface Ground extends Weighed {
  /** How many criteria its Done when names. */
  readonly criteria: number;
  /** The criteria not met yet, each as `n. words`. */
  readonly open: readonly string[];
  /** The open unknowns it waits on, by key. */
  readonly unknowns: readonly string[];
  /** What its approval rests on moved since (VAN-3111). */
  readonly stale: boolean;
}

const READ = `select ${STALE} as stale,
  coalesce((select array_agg(w.key order by w.key) from item_links l join items w on w.id = l.target join item_kinds wk on wk.id = w.kind_id
    where l.item_id = i.id and l.rel = 'waits-on' and w.class not in ('done', 'parked') and coalesce(wk.definition ->> 'root', wk.definition ->> 'base') = 'unknown'), '{}') as unknowns
  from item_rows i join item_kinds k on k.id = i.kind_id where i.id = $1`;

export async function groundOf(ctx: AppContext, item: ItemState): Promise<Ground> {
  const [list, [row], weighed] = await Promise.all([bodyOf(ctx, item).then((b) => criteriaOf(b, item.ticks)), ctx.db.query<{ stale: boolean; unknowns: string[] }>(READ, [item.id]), weighedOf(ctx.db, item)]);
  return { criteria: list.length, open: list.filter((c) => !c.tick).map((c) => `${c.n}. ${c.text}`), unknowns: row?.unknowns ?? [], stale: !!row?.stale, ...weighed };
}
