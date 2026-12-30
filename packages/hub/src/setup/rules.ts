/**
 * A kind's rules as setup (VAN-3176, VAN-3179): a rule breaks when its
 * kind, or a kind of its space it files into or works beside, loses a
 * state or a field it names. A rule is unused when it never ran in the
 * window, off and stopped ones too; the hub keeps the time each last ran.
 */
import { dayOf } from '../day.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { filedKind, ruleNames } from '../tracking/rules.ts';
import { flowHref } from '../web/flow-page.ts';
import { takenFrom, type Broken, type SetupReader } from './readers.ts';

const lost = (states: readonly string[], labels: readonly string[]): string | undefined => {
  const parts = [...(states.length ? [`state ${states.join(', ')}`] : []), ...(labels.length ? [`field ${labels.join(', ')}`] : [])];
  return parts.length ? parts.join(' and ') : undefined;
};

const hrefOf = (slug: string, address: string): string => `${flowHref(slug, address)}#rules`;

export const rulesReader: SetupReader = {
  what: 'rule',
  async breaks(db, save) {
    const taken = takenFrom(save.before, save.after);
    if (!taken.states.length && !taken.labels.length) return [];
    const kinds = await db.query<Pick<KindRow, 'id' | 'address' | 'definition'>>('select id, address, definition from item_kinds where org_id = $1 and workspace_id = $2 order by address', [save.kind.org_id, save.space.id]);
    const others = kinds.filter((k) => k.id !== save.kind.id);
    // A state another kind of the space still has is still one a rule may find on an item beside its own.
    const gone = {
      states: taken.states.filter((s) => !others.some((k) => k.definition.states.some((x) => x.id === s))),
      labels: taken.labels.filter((l) => !others.some((k) => k.definition.labels.some((x) => x.name === l))),
    };
    const out: Broken[] = [];
    for (const k of [{ id: save.kind.id, address: save.kind.address, definition: save.after }, ...others]) {
      const own = k.id === save.kind.id;
      for (const r of k.definition.rules ?? []) {
        const n = ruleNames(r);
        const files = n.files.filter((f) => filedKind(k.address, f.kind) === save.kind.address).flatMap((f) => f.labels);
        const states = new Set([...(own ? taken.states.filter((s) => n.own.states.has(s)) : []), ...gone.states.filter((s) => n.others.states.has(s))]);
        const labels = new Set([...(own ? taken.labels.filter((l) => n.own.labels.has(l)) : []), ...gone.labels.filter((l) => n.others.labels.has(l)), ...taken.labels.filter((l) => files.includes(l))]);
        const why = lost([...states], [...labels]);
        if (why) out.push({ what: 'rule', name: r.name, href: hrefOf(save.space.slug, k.address), kind: k.address, why: `it names ${why}` });
      }
    }
    return out;
  },
  async unused(db, orgId, space, since) {
    const rows = await db.query<{ address: string; rule_id: string; name: string; last: Date | null }>(
      `select k.address, r.rule_id, x ->> 'name' as name, r.last_run_at as last from kind_rules r join item_kinds k on k.id = r.kind_id, jsonb_array_elements(k.definition -> 'rules') x
        where r.org_id = $1 and k.workspace_id = $2 and x ->> 'id' = r.rule_id and coalesce(r.last_run_at, r.made_at) < $3
          and not exists (select 1 from workspace_mirrors m where m.workspace_id = k.workspace_id and m.live) order by k.address, x ->> 'name'`,
      [orgId, space.id, since],
    );
    return rows.map((r) => ({ what: 'rule', name: r.name, href: hrefOf(space.slug, r.address), kind: r.address, ...(r.last ? { last: dayOf(new Date(r.last)) } : {}), remove: { rule: r.rule_id, kind: r.address } }));
  },
};
