/**
 * Goals as the catalog holds them (VAN-3160): one `vantage_goal` for each
 * goal of a team space, never a `vantage_item`. It carries what the hub
 * knows of the goal as typed fields (its period, its measure, its progress
 * in its two parts, its owner's confidence, its share of its first parent)
 * and links to what it is about. Progress is worked out as a read works it
 * out (VAN-3105), for every goal in one pass. No pace, note, rating, or
 * narrative travels.
 */
import type { Db } from '../db/db.ts';
import type { LabelValue } from '../tracking/state.ts';
import { partsTree, periodOf, shareUnder } from '../tracking/goal.ts';
import { totalOf } from '../tracking/goal-parts.ts';
import { confidenceOf } from '../tracking/goal-owner.ts';
import { iso, kept, type Entity } from './inventory.ts';
import { PREFIX } from './kinds-base.ts';

type Row = {
  id: string;
  key: string;
  title: string;
  state: string;
  class: string;
  scope: string | null;
  program: string | null;
  kind_id: string;
  ws: string;
  wslug: string;
  labels: Record<string, LabelValue>;
  owner: string | null;
  owned: boolean;
  since: Date;
  parents: { key: string; share: number | null }[];
  about: string[];
};

const num = (v: LabelValue | undefined): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const text = (v: LabelValue | undefined): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** The goals' item ids, so the item push leaves them out. */
export async function goalIds(db: Db, orgId: string): Promise<Set<string>> {
  return new Set((await db.query<{ id: string }>("select i.id from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and k.root = 'goal'", [orgId])).map((r) => r.id));
}

/**
 * Every goal of the organization's team spaces as a `vantage_goal`. `k`
 * keys a thing as the rest of the push does; `catalogId` turns a thing a
 * connector of a space names (`catalog:sw_service:x`) into the catalog's
 * own id, or undefined when that connector does not read the catalog.
 */
export async function goalsOf(db: Db, orgId: string, k: (...parts: (string | number)[]) => string, at: (path: string) => string, catalogId: (workspaceId: string, named: string) => string | undefined): Promise<Entity[]> {
  const rows = await db.query<Row>(
    `select i.id, i.key, i.title, i.state, i.class, coalesce(i.scope, w.scope) as scope, w.program, i.kind_id, w.id as ws, w.slug as wslug, i.labels, i.state_since as since,
            i.owner_id is not null as owned,
            case i.owner_kind when 'user' then (select coalesce(u.email, u.id) from users u where u.id = i.owner_id) when 'team' then (select 'team:' || t.slug from teams t where t.id = i.owner_id) end as owner,
            coalesce((select jsonb_agg(jsonb_build_object('key', p.key, 'share', l.share) order by l.ord) from item_links l join items p on p.id = l.target where l.item_id = i.id and l.rel = 'part-of'), '[]') as parents,
            coalesce((select array_agg(l.target order by l.target) from item_links l where l.item_id = i.id and l.rel = 'about'), '{}') as about
       from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and k.root = 'goal' and w.kind = 'team' and w.disabled_at is null
      order by i.key`,
    [orgId],
  );
  const parts = await partsTree(db, rows.map((r) => ({ id: r.id, labels: r.labels, owned: r.owned })));
  const pushed = new Set(rows.map((r) => r.key));
  return rows.map((r) => {
    const p = parts.get(r.id) ?? { attested: 0 };
    const period = periodOf(r.labels);
    const sure = confidenceOf(r.labels);
    const reads = text(r.labels['reads']);
    const measured = reads ? catalogId(r.ws, reads.slice(0, reads.indexOf('#') < 0 ? undefined : reads.indexOf('#'))) : undefined;
    const first = r.parents[0];
    return {
      blueprint: `${PREFIX}goal`,
      key: k(r.key),
      title: `${r.key} ${r.title}`,
      fields: kept({
        state: r.state,
        class: r.class,
        scope: r.scope,
        program: r.program,
        owner: r.owner,
        since_at: iso(r.since),
        start: period?.start,
        end: period?.end,
        baseline: num(r.labels['baseline']),
        target: num(r.labels['target']),
        current: num(r.labels['current']),
        unit: text(r.labels['unit']),
        measure: r.labels['measure'] === 'source' ? 'source' : 'manual',
        measures: measured,
        progress: totalOf(p),
        attributed: p.attributed,
        attested: p.attested,
        confidence: sure?.level,
        confidence_at: sure?.at,
        share: first ? shareUnder(first) : undefined,
        about: r.about.flatMap((a) => catalogId(r.ws, a) ?? []),
        url: at(`/w/${encodeURIComponent(r.wslug)}/work/${encodeURIComponent(r.key)}`),
      }),
      relations: { kind: k('kind', r.kind_id), workspace: k(r.wslug), parents: r.parents.filter((x) => pushed.has(x.key)).map((x) => k(x.key)) },
    };
  });
}
