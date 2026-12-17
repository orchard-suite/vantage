/**
 * Feature switches as delivery evidence (VAN-3171). A switch store's
 * connector reports the switches that name items; the hub calls nothing.
 * A switch reaches a tier by the one its binding mapped its label to, else
 * by its label when the organization holds a tier by that name; a label
 * that reaches none is listed on the run. Each change of a switch is kept
 * as an event on every item it names, and each item is worked out again,
 * so a switch turned on moves it on as any evidence does. A switch never on
 * for an item says nothing of it.
 */
import type { Switch } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import type { SourceRow } from '../sources/repo.ts';
import { itemTransaction, lockItems } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import type { KindRow } from './kinds.ts';
import type { Appended } from './notify-items.ts';
import { append, HUB, stateById } from './store.ts';
import { orgTiers } from './tiers.ts';
import { rework, tellReworked } from './worked.ts';

/** The tier a switch is set for: its binding's, else its label when that is a tier the organization holds. */
export function switchTier(s: Pick<Switch, 'tier' | 'label'>, held: readonly string[]): string | undefined {
  return s.tier ?? (held.includes(s.label.toLowerCase()) ? s.label.toLowerCase() : undefined);
}

/** Keeps each change of each switch on the items it names, and works those items out again; a label with no tier, or a key no item has, is this run's warning. */
export async function keepSwitches(ctx: AppContext, source: SourceRow, switches: readonly Switch[]): Promise<{ kept: number; moved: string[]; warnings: string[] }> {
  const held = await orgTiers(ctx.db, source.org_id);
  const loose = [...new Set(switches.filter((s) => !switchTier(s, held)).map((s) => s.label || '(no label)'))].sort();
  const warnings = loose.length ? [`the binding's tiers maps no tier for ${loose.slice(0, 10).join(', ')}${loose.length > 10 ? ` and ${loose.length - 10} more` : ''}, so no delivery path reads switches under ${loose.length === 1 ? 'that label' : 'those labels'}`] : [];
  const told: Appended[] = [];
  const out = await itemTransaction(ctx.db, async (tx) => {
    const keys = [...new Set(switches.flatMap((s) => s.items))];
    const rows = keys.length ? await tx.query<{ id: string; key: string }>('select id, key from items where org_id = $1 and key = any($2::text[])', [source.org_id, keys]) : [];
    const byKey = new Map(rows.map((r) => [r.key, r.id]));
    for (const k of keys) if (!byKey.has(k)) warnings.push(`switch names ${k}, which no item is`);
    await lockItems(tx, rows.map((r) => r.id));
    const touched = new Set<string>();
    let kept = 0;
    for (const sw of switches) {
      const tier = switchTier(sw, held);
      if (!tier) continue;
      for (const key of sw.items) {
        const id = byKey.get(key);
        let s = id ? await stateById(tx, id, true) : undefined;
        if (!s) continue;
        const was = await maybe<{ on: boolean; tier: string }>(tx, "select (data ->> 'on')::boolean as on, data ->> 'tier' as tier from item_events where item_id = $1 and type = 'switched' and data ->> 'switch' = $2 order by position desc limit 1", [s.id, sw.id]);
        if (was ? was.on === sw.on && was.tier === tier : !sw.on) continue;
        const kind = await maybe<KindRow>(tx, 'select * from item_kinds where id = $1', [s.kindId]);
        if (!kind) continue;
        const members = await membersOf(tx, source.org_id, kind.definition);
        const data = { type: 'switched', switch: sw.id, name: sw.name, tier, on: sw.on, connector: source.slug } as const;
        s = await append(tx, { orgId: source.org_id, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} heard switch ${sw.name} is ${sw.on ? 'on' : 'off'} for ${tier}`, named: (x) => namedBy(kind.definition, x, members) });
        touched.add(s.id);
        kept++;
      }
    }
    const moved = touched.size ? await rework(tx, source.org_id, touched, told) : [];
    return { kept, moved };
  });
  await tellReworked(ctx, told);
  return { ...out, warnings };
}
