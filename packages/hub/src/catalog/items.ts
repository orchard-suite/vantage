/**
 * Each item of a team workspace as the catalog's `vantage_item` (VAN-3021):
 * its state, labels, owner, holders, who moves it next (ORC-4026), and its
 * links, never its body. A goal goes as a goal instead (`goals.ts`). Built
 * for every item, or for the items a change named: each is built the same
 * either way, so a push that builds a few again sends what a whole build
 * would.
 */
import type { Db } from '../db/db.ts';
import type { Mover } from '../tracking/mover.ts';
import type { ItemMover } from '../tracking/movers.ts';
import type { ItemState } from '../tracking/state.ts';
import { evidenceText } from './flow.ts';
import { keysOf } from './features.ts';
import { stageOf } from '../tracking/work-behind.ts';
import { goalIds } from './goals.ts';
import { PREFIX, type FeatureKinds } from './kinds.ts';
import { kept, TEAM, withIds, type Row, type Where } from './inventory.ts';

type ItemClass = ItemState['class'];

/** What the items are built from: who moves each open one, and the estate's kinds for features. Given ids, only those items are built. */
export interface ItemsOptions {
  readonly movers: readonly ItemMover[];
  readonly features?: FeatureKinds;
  readonly ids?: readonly string[];
}

const BOX_RELS = "('box', 'view', 'adds', 'changes', 'retires')";

/** The items, each with its space and, while nobody moves it, its fault. */
export async function itemsOf(w: Where, opts: ItemsOptions): Promise<Row[]> {
  const { db, orgId, k, at } = w;
  if (opts.ids && !opts.ids.length) return [];
  // An item's epic is the top of what it is part of, so a few items are read with every item above them.
  const reach = opts.ids
    ? (await db.query<{ id: string }>('with recursive up as (select id, parent_id from items where org_id = $1 and id = any($2::text[]) union select p.id, p.parent_id from items p join up on p.id = up.parent_id) select id from up', [orgId, opts.ids])).map((r) => r.id)
    : undefined;
  const goals = await goalIds(db, orgId);
  const rows = (await db.query<{ id: string; key: string; title: string; state: string; class: ItemClass; scope: string | null; kind: string | null; ws: string; wslug: string; parent: string | null; planned: boolean; labels: Record<string, unknown>; holders: string[]; owner: string | null; boxes: string[]; records: string[]; since: Date; evidence: string[]; toward: { key: string; goal: boolean; team: boolean }[] }>(
    `select i.id, i.key, i.title, i.state, i.class, i.scope, w.id as ws, w.slug as wslug, p.key as parent, i.plan_id is not null as planned, i.labels, i.state_since as since,
            (select ik.id from item_kinds ik join workspaces kw on kw.id = ik.workspace_id where ik.id = i.kind_id and kw.kind = 'team' and kw.disabled_at is null) as kind,
            coalesce((select array_agg(l.target order by l.target) from item_links l where l.item_id = i.id and l.rel = 'proof' and (l.target like 'release:%' or l.target like 'branch:%' or l.target like 'deployed:%')), '{}') as evidence,
            coalesce((select array_agg(coalesce(u.email, u.id) order by coalesce(u.email, u.id)) from jsonb_array_elements_text(i.holders) h join users u on u.id = h), '{}') as holders,
            case i.owner_kind when 'user' then (select coalesce(u.email, u.id) from users u where u.id = i.owner_id) when 'team' then (select 'team:' || t.slug from teams t where t.id = i.owner_id) end as owner,
            coalesce((select array_agg(b.at order by b.id) from (select distinct d.id, dw.slug || '/' || d.slug as at from item_links l join documents d on d.id = split_part(l.target, '#', 1) join workspaces dw on dw.id = d.workspace_id
                        where l.item_id = i.id and l.rel in ${BOX_RELS} and dw.kind = 'team' and dw.disabled_at is null and not exists (select 1 from item_kinds ik where ik.document_id = d.id)) b), '{}') as boxes,
            coalesce((select array_agg(l.target order by l.target) from item_links l join decisions x on x.id = l.target join decision_registries xr on xr.id = x.registry_id join workspaces xw on xw.id = xr.workspace_id
                       where l.item_id = i.id and l.rel = 'decision' and xw.kind = 'team' and xw.disabled_at is null), '{}') as records,
            coalesce((select jsonb_agg(jsonb_build_object('key', t.key, 'goal', tk.root = 'goal', 'team', tw.kind = 'team' and tw.disabled_at is null) order by t.key) from item_links l join items t on t.id = l.target join item_kinds tk on tk.id = t.kind_id join workspaces tw on tw.id = t.workspace_id where l.item_id = i.id and l.rel = 'toward'), '[]') as toward
       from items i join workspaces w on w.id = i.workspace_id left join items p on p.id = i.parent_id
      where i.org_id = $1 and ${TEAM}${reach ? ' and i.id = any($2::text[])' : ''} order by i.key`,
    reach ? [orgId, reach] : [orgId],
  )).filter((i) => !goals.has(i.id));
  const moves = new Map(opts.movers.map((m) => [m.item.id, m.mover]));
  const sayer = await moverWords(db, orgId);
  const parentOf = new Map(rows.map((i) => [i.key, i.parent]));
  const epicOf = (key: string): string | null => {
    let up = parentOf.get(key) ?? null;
    for (let hops = 0; up && parentOf.get(up) && hops < rows.length; hops++) up = parentOf.get(up)!;
    return up && parentOf.has(up) ? up : null;
  };
  const wanted = opts.ids ? new Set(opts.ids) : undefined;
  const fk = opts.features;
  return rows
    .filter((i) => !wanted || wanted.has(i.id))
    .map((i) => {
      const m = moves.get(i.id);
      const epic = epicOf(i.key);
      const type = typeof i.labels['type'] === 'string' ? i.labels['type'] : null;
      const sited = fk ? { features: keysOf(i.labels['feature']).map((x) => `${fk.feature}:${x}`), domains: keysOf(i.labels['domain']).map((x) => `${fk.domain}:${x}`) } : {};
      const entity = withIds({
        blueprint: `${PREFIX}item`,
        key: k(i.key),
        title: `${i.key} ${i.title}`,
        fields: kept({ state: i.state, class: i.class, scope: i.scope, owner: i.owner, holders: i.holders, labels: Object.entries(i.labels).sort(([a], [b]) => a.localeCompare(b)).map(([n, v]) => `${n}=${String(v)}`), since_at: new Date(i.since).toISOString(), evidence: i.evidence.flatMap((t) => evidenceText(t) ?? []), ...(m ? { mover: m.kind, mover_id: sayer(m), mover_since_at: m.since } : {}), type, stage: stageOf(i.class, i.planned), url: at(`/w/${encodeURIComponent(i.wslug)}/work/${encodeURIComponent(i.key)}`) }),
        relations: { kind: i.kind ? k('kind', i.kind) : null, parent: i.parent ? k(i.parent) : null, epic: epic ? k(epic) : null, ...sited, toward: i.toward.filter((x) => !x.goal).map((x) => k(x.key)), goals: i.toward.filter((x) => x.goal && x.team).map((x) => k(x.key)), boxes: i.boxes.map((b) => k(b)), decisions: i.records.map((r) => k('decision', r)) },
      });
      return { ref: i.id, entity, workspace: i.ws, ...(m?.kind === 'nobody' ? { fault: m.fault } : {}) };
    });
}

/** Who a mover is, as the catalog names people and teams: an email, `team:<slug>`, or `agents:<email>`; a run by its id; a fault for nobody. */
async function moverWords(db: Db, orgId: string): Promise<(m: Mover) => string> {
  const email = new Map((await db.query<{ id: string; email: string | null }>('select id, email from users where org_id = $1', [orgId])).map((u) => [u.id, u.email?.toLowerCase() ?? u.id]));
  const slug = new Map((await db.query<{ id: string; slug: string }>('select id, slug from teams where org_id = $1', [orgId])).map((t) => [t.id, t.slug]));
  return (m) => {
    if (m.kind === 'nobody') return m.fault;
    if (m.kind === 'person' || m.kind === 'machine') return email.get(m.who) ?? m.who;
    if (m.kind === 'run') return m.who;
    const [kind, id = ''] = m.who.split(':');
    return kind === 'team' ? `team:${slug.get(id) ?? id}` : kind === 'agents' ? `agents:${email.get(id) ?? id}` : m.who;
  };
}
