/**
 * A kind's labels as its items hold them (VAN-3085). A save that takes a
 * label off a kind, by itself or by moving onto another base, would leave
 * items holding a value the kind no longer has, and every later change to
 * them would be refused. The save names each such label in `relabel`:
 * to a label the kind has, which takes the value when the item has none
 * there, or to `drop`. A label it leaves out strands those items, and the
 * save is refused, the way a state the lifecycle no longer draws is.
 */
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { DROP, onScale, type KindDef, type KindRow } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { checkLabels } from './labels.ts';
import { append, HUB, stateById, type Actor } from './store.ts';
import { OLD_SIZES } from './size-scale.ts';
import type { LabelValue } from './state.ts';
import { lockItems } from './feed.ts';

/** The most keys a refusal names; the rest are counted. */
const NAMED_MAX = 5;

/** Each label a kind has, that its items hold, that `def` no longer has and its relabel map does not place, and each value a rename would carry into a label that refuses it, as a line naming the items. A label the hub itself keeps on an item, such as a checkpoint's ask, was never the kind's to lose. */
export async function strandedLabels(tx: Db, kind: Pick<KindRow, 'id' | 'address' | 'definition'>, def: KindDef, relabel: Readonly<Record<string, string>> = {}): Promise<string[]> {
  const lost = [...new Set([...kind.definition.labels.map((l) => l.name), ...Object.keys(relabel)])].filter((n) => !def.labels.some((l) => l.name === n));
  const rows = await tx.query<{ label: string; n: number; keys: string[] }>(
    `select l.label, count(*)::int as n, (array_agg(i.key order by i.number))[1:$3] as keys
       from items i, jsonb_object_keys(i.labels) as l(label)
      where i.kind_id = $1 and l.label = any($2::text[]) group by l.label order by l.label`,
    [kind.id, lost, NAMED_MAX],
  );
  const named = (r: { n: number; keys: string[] }): string => `${r.keys.join(', ')}${Number(r.n) > r.keys.length ? `, and ${Number(r.n) - r.keys.length} more` : ''}`;
  const out: string[] = [];
  for (const r of rows) {
    const to = relabel[r.label];
    if (to === undefined) {
      out.push(`kind ${kind.address} has ${r.n} item(s) holding label ${r.label} (${named(r)}), which it would no longer have; name it under kind.relabel (${r.label}: <label> or ${DROP})`);
      continue;
    }
    if (to === DROP) continue;
    const values = await tx.query<{ key: string; value: LabelValue }>("select key, labels -> $2 as value from items where kind_id = $1 and labels ? $2 and not labels ? $3 order by number", [kind.id, r.label, to]);
    const bad = values.filter((v) => {
      try {
        checkLabels(def, { [to]: v.value });
        return false;
      } catch {
        return true;
      }
    });
    if (bad.length) out.push(`kind ${kind.address} relabels ${r.label} to ${to}, and ${bad.length} item(s) hold a value ${to} refuses (${bad.slice(0, NAMED_MAX).map((b) => `${b.key}: ${String(b.value)}`).join(', ')}); relabel it to another label, or ${DROP}`);
  }
  return out;
}

/** Moves or drops each label the kind no longer has, per its relabel map, in the save's transaction: one relabeled event per item. Answers how many items it changed. */
export async function relabelItems(tx: Db, orgId: string, kind: Pick<KindRow, 'id'>, def: KindDef, relabel: Readonly<Record<string, string>>, actor: Actor, versionId: string): Promise<number> {
  const gone = Object.keys(relabel).filter((l) => !def.labels.some((x) => x.name === l));
  if (!gone.length) return 0;
  const ids = await tx.query<{ id: string }>('select id from items where kind_id = $1 and labels ?| $2::text[] order by number', [kind.id, gone]);
  if (!ids.length) return 0;
  await lockItems(tx, ids.map((r) => r.id));
  const members = await membersOf(tx, orgId, def);
  for (const { id } of ids) {
    const s = await stateById(tx, id, true);
    if (!s) continue;
    const labels: Record<string, LabelValue | null> = {};
    for (const from of gone) {
      const value = s.labels[from];
      if (value === undefined) continue;
      labels[from] = null;
      const to = relabel[from]!;
      // The item's own value under the new name stays; the old one goes.
      if (to !== DROP && s.labels[to] === undefined && labels[to] === undefined) labels[to] = value;
    }
    if (!Object.keys(labels).length) continue;
    const words = Object.entries(labels).map(([k, v]) => (v === null ? `${k} dropped` : `${k}=${v}`)).join(', ');
    await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'relabeled', labels, version: versionId }, actor, key: undefined, answer: `${s.key} relabeled ${words}`, named: (x) => namedBy(def, x, members) });
  }
  return ids.length;
}


/**
 * Reads each old size an item of agent work holds into the scale of agent
 * time (VAN-3174): small to S, medium to M, large to L, one relabeled event
 * per item, as the hub starts after its kinds are laid again. A kind goes
 * in a transaction of its own, so one that fails is logged and the rest
 * go on. Answers how many items it moved; once none hold an old word it
 * moves none.
 */
export async function rebandSizes(db: Db, log: Logger): Promise<number> {
  const kinds = await db.query<{ id: string; org_id: string; definition: KindDef; version_id: string | null }>(
    "select k.id, k.org_id, k.definition, k.version_id from item_kinds k where exists (select 1 from items i where i.kind_id = k.id and i.labels ->> 'size' = any($1::text[]))",
    [Object.keys(OLD_SIZES)],
  );
  let moved = 0;
  for (const k of kinds.filter((x) => onScale(x.definition))) {
    try {
      moved += await db.transaction(async (tx) => {
        const ids = await tx.query<{ id: string }>("select id from items where kind_id = $1 and labels ->> 'size' = any($2::text[]) order by number", [k.id, Object.keys(OLD_SIZES)]);
        await lockItems(tx, ids.map((r) => r.id));
        const members = await membersOf(tx, k.org_id, k.definition);
        let n = 0;
        for (const { id } of ids) {
          const s = await stateById(tx, id, true);
          const to = s ? OLD_SIZES[String(s.labels['size'])] : undefined;
          if (!s || !to) continue;
          await append(tx, { orgId: k.org_id, itemId: s.id, before: s, data: { type: 'relabeled', labels: { size: to }, version: k.version_id ?? 'scale' }, actor: HUB, key: undefined, answer: `${s.key} sized ${to} on the scale of agent time`, named: (x) => namedBy(k.definition, x, members) });
          n++;
        }
        return n;
      });
    } catch (err) {
      log.warn('kinds.reband.failed', { kindId: k.id, error: err as Error });
    }
  }
  return moved;
}
