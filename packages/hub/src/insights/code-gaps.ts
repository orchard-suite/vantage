/**
 * Where people put an item and what its code says, apart from each other
 * (VAN-3170 point 4), for each space with a kind whose proof only shows.
 * A person gets time to move a card after its code lands, less when a
 * commit said the work is done. An item that is done with nothing to show
 * for it counts only in a list whose finished work mostly names some:
 * elsewhere, work with no code is the usual thing.
 */
import type { Db } from '../db/db.ts';
import { inService } from '../in-service.ts';
import type { KindDef } from '../tracking/kinds.ts';
import { gapOf, reachWords, type Gap } from '../tracking/proof-reach.ts';
import type { Reached } from '../tracking/reached-shape.ts';
import type { StateClass } from '@vantage/model';

/** How many days an item may stand apart from its code before it is a gap: after a commit that says it is done, and otherwise. */
export const GAP_DAYS = { closed: 2, open: 7 } as const;
/** How far back an item that is done with nothing to show for it is looked for. */
export const BARE_DAYS = 14;
/** How far back the last change of an item or its code may be. */
const LOOK_DAYS = 90;
/** How many items a list finished lately before what most of them name says anything. */
const BARE_MIN = 4;

const DAY = 86_400_000;

export interface CodeGap {
  readonly key: string;
  readonly gap: Gap;
  /** Its own state, and how far its code got, each as a person reads it; no code for one with nothing to show. */
  readonly state: string;
  readonly code?: string;
}

/** One space whose items stand apart from their code. */
export interface SpaceGaps {
  readonly workspace: string;
  readonly name: string;
  readonly scope: string | null;
  readonly items: readonly CodeGap[];
}

interface Row {
  readonly slug: string;
  readonly name: string;
  readonly scope: string | null;
  readonly kind_id: string;
  readonly key: string;
  readonly state: string;
  readonly class: StateClass;
  readonly state_since: Date;
  readonly reached: Reached | null;
  readonly named: boolean;
  readonly late: boolean;
}

/** Every space's items that stand apart from their code now. */
export async function codeGaps(db: Db, orgId: string, now: Date): Promise<SpaceGaps[]> {
  const kinds = await db.query<{ id: string; definition: KindDef }>(`select k.id, k.definition from item_kinds k where k.org_id = $1 and k.definition ->> 'proof' = 'shows' and ${inService('k.workspace_id')}`, [orgId]);
  if (!kinds.length) return [];
  const defs = new Map(kinds.map((k) => [k.id, k.definition]));
  const rows = await db.query<Row>(
    `select w.slug, w.name, w.scope, i.kind_id, i.key, i.state, i.class, i.state_since, i.reached, i.class = 'done' and i.state_since > $3 as late,
            (exists (select 1 from item_links l where l.item_id = i.id and l.rel = 'proof') or exists (select 1 from item_links l where l.target = i.id and l.rel = 'part-of')) as named
       from items i join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.kind_id = any($2::text[]) and i.class <> 'parked'
        and ((i.reached is not null and greatest(i.state_since, (i.reached ->> 'at')::timestamptz) > $4) or (i.class = 'done' and i.state_since > $3))
      order by w.slug, i.key`,
    [orgId, [...defs.keys()], new Date(now.getTime() - BARE_DAYS * DAY), new Date(now.getTime() - LOOK_DAYS * DAY)],
  );
  const lately = new Map<string, { n: number; named: number }>();
  for (const r of rows.filter((x) => x.late)) {
    const c = lately.get(r.kind_id) ?? { n: 0, named: 0 };
    lately.set(r.kind_id, { n: c.n + 1, named: c.named + (r.named ? 1 : 0) });
  }
  const out = new Map<string, SpaceGaps & { items: CodeGap[] }>();
  for (const r of rows) {
    const def = defs.get(r.kind_id)!;
    const gap = gapOf(def, r, r.named);
    if (!gap) continue;
    const c = lately.get(r.kind_id);
    if (gap === 'bare' && !(r.late && c && c.n >= BARE_MIN && c.named * 2 >= c.n)) continue;
    const since = Math.max(new Date(r.state_since).getTime(), r.reached ? Date.parse(r.reached.at) : 0);
    if (now.getTime() - since < (gap === 'bare' || r.reached?.closed ? GAP_DAYS.closed : GAP_DAYS.open) * DAY) continue;
    const at = out.get(r.slug) ?? { workspace: r.slug, name: r.name, scope: r.scope, items: [] };
    at.items.push({ key: r.key, gap, state: def.states.find((s) => s.id === r.state)?.text ?? r.state, ...(r.reached ? { code: reachWords(def, r.reached) } : {}) });
    out.set(r.slug, at);
  }
  return [...out.values()];
}
