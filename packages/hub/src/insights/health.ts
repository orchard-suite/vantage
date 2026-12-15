/**
 * What the roadmap health detectors read (VAN-3067), gathered once per run
 * for one organization: each kind with a horizon and its open items, with
 * their order, size, outcome, parts, last event, and what they wait on;
 * the accepted records that owe work no item links; and the records filed
 * since a registry's spine that sit on none of its seams. The detectors
 * judge; this file only gathers.
 */
import type { Db } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { qualifiedRef } from '@vantage/model';
import { inService } from '../in-service.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import type { KindDef } from '../tracking/kinds.ts';
import { horizonOf } from '../tracking/rank.ts';
import { SPINE } from '../conflicts/seams.ts';
import { factWhere } from '../tracking/facts.ts';

/** An item another waits on, as the waiter's roadmap sees it. */
export interface WaitTarget {
  readonly key: string;
  /** Its horizon's name, when its kind has one and it is set. */
  readonly horizon: string | null;
  readonly rank: string | null;
  /** Whether it is the same kind as the waiter, so their ranks compare. */
  readonly sameKind: boolean;
  /** Its state, and whether that state is parked (dropped, declined, a duplicate). */
  readonly state: string;
  readonly parked: boolean;
  readonly open: boolean;
}

/** One open item on a roadmap. */
export interface RoadItem {
  readonly key: string;
  readonly title: string;
  readonly horizon: string | null;
  readonly rank: string | null;
  readonly size: string | null;
  readonly parent: string | null;
  /** Its parts that are not parked. */
  readonly parts: number;
  /** The day of its last event. */
  readonly last: string;
  readonly waitsOn: readonly WaitTarget[];
}

/** One kind whose items sit in horizons, with its open items. */
export interface Roadmap {
  /** The kind's address, and its name as a person reads it. */
  readonly kind: string;
  readonly name: string;
  readonly scope: string | null;
  /** The horizon's choices, nearest first: the first is now. */
  readonly horizons: readonly string[];
  /** Whether the kind has a size label. */
  readonly sized: boolean;
  /** Whether any item of the kind sits under an outcome, so each of its items should. */
  readonly outcomes: boolean;
  readonly items: readonly RoadItem[];
}

/** Work a release shipped that nobody closed, with the day of its last event. */
export interface ShippedOpen {
  readonly key: string;
  readonly scope: string | null;
  readonly last: string;
}

/** Everything the roadmap health detectors read. */
export interface Health {
  readonly roadmaps: readonly Roadmap[];
  readonly shipped: readonly ShippedOpen[];
  readonly owed: readonly OwedRecord[];
  readonly seamless: readonly SeamlessRecord[];
}

/** An accepted record that says what it means for the code, and no item links (VAN-3067). */
export interface OwedRecord {
  readonly record: string;
  readonly title: string;
  readonly scope: string | null;
  readonly decided: string;
}

/** A record filed since its registry's spine was written that sits on none of its seams (VAN-3067). */
export interface SeamlessRecord {
  readonly record: string;
  readonly title: string;
  readonly status: string;
  readonly scope: string | null;
  readonly decided: string;
  /** The spine's document, as an address. */
  readonly spine: string;
}

const WORK = `coalesce(k.definition ->> 'root', k.definition ->> 'base', '') <> all(array[${NOT_WORK.map((r) => `'${r}'`).join(', ')}])`;
const SCOPE = 'coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id))';
const OPEN = "i.class in ('not-started', 'in-progress')";

/** Every kind in service with a horizon, and its open items. */
export async function roadmaps(db: Db, orgId: string): Promise<Roadmap[]> {
  const kinds = await db.query<{ id: string; address: string; definition: KindDef; scope: string | null; outcomes: boolean }>(
    `select k.id, k.address, k.definition, w.scope, exists (select 1 from items c where c.kind_id = k.id and c.parent_id is not null) as outcomes
       from item_kinds k join workspaces w on w.id = k.workspace_id where k.org_id = $1 and ${WORK} and ${inService('w.id')} order by k.address`,
    [orgId],
  );
  const out: Roadmap[] = [];
  for (const k of kinds) {
    const horizons = horizonOf(k.definition);
    if (!horizons?.length) continue;
    // Work its owner set aside asks nothing of the roadmap's health until it starts again.
    const aside = k.definition.states.filter((s) => s.aside).map((s) => s.id);
    const rows = await db.query<{ id: string; key: string; title: string; scope: string | null; labels: Record<string, unknown>; rank: string | null; parent: string | null; parts: number; updated_at: Date }>(
      `select i.id, i.key, i.title, ${SCOPE} as scope, i.labels, i.rank, p.key as parent, i.updated_at,
              (select count(*)::int from items c where c.parent_id = i.id and c.class <> 'parked') as parts
         from items i left join items p on p.id = i.parent_id where i.kind_id = $1 and ${OPEN} and i.state <> all($2::text[]) order by i.key`,
      [k.id, aside],
    );
    const waits = rows.length
      ? await db.query<{ item_id: string; key: string; labels: Record<string, unknown>; rank: string | null; kind_id: string; state: string; class: string }>(
          "select l.item_id, w.key, w.labels, w.rank, w.kind_id, w.state, w.class from item_links l join items w on w.id = l.target where l.rel = 'waits-on' and l.item_id = any($1::text[]) order by w.key",
          [rows.map((r) => r.id)],
        )
      : [];
    const label = (labels: Record<string, unknown>, name: string): string | null => (typeof labels[name] === 'string' ? (labels[name] as string) : null);
    out.push({
      kind: k.address,
      name: k.definition.name,
      scope: k.scope,
      horizons,
      sized: k.definition.labels.some((l) => l.name === 'size'),
      outcomes: k.outcomes,
      items: rows.map((r) => ({
        key: r.key,
        title: r.title,
        horizon: label(r.labels, 'horizon'),
        rank: r.rank,
        size: label(r.labels, 'size'),
        parent: r.parent,
        parts: Number(r.parts),
        last: dayOf(r.updated_at),
        waitsOn: waits.filter((w) => w.item_id === r.id).map((w) => ({ key: w.key, horizon: label(w.labels, 'horizon'), rank: w.rank, sameKind: w.kind_id === k.id, state: w.state, parked: w.class === 'parked', open: w.class === 'not-started' || w.class === 'in-progress' })),
      })),
    });
  }
  return out;
}

const RECORD_SCOPE = '(select w.scope from workspaces w where w.id = r.workspace_id)';

/**
 * The accepted records that say what they mean for the code and that no
 * item links, decided since their registry's work was first tracked: on or
 * after the day of the first record of the registry an item links. A
 * record from before that day is history, never owed work.
 */
export async function owedRecords(db: Db, orgId: string): Promise<OwedRecord[]> {
  const rows = await db.query<{ prefix: string; number: number; title: string; scope: string | null; decided_on: string }>(
    `with tracked as (select d.registry_id, min(d.decided_on) as since from decisions d where d.org_id = $1 and d.decided_on is not null and exists (select 1 from item_links l where l.rel = 'decision' and l.target = d.id) group by d.registry_id)
     select r.prefix, d.number, d.title, ${RECORD_SCOPE} as scope, d.decided_on from decisions d join decision_registries r on r.id = d.registry_id join tracked t on t.registry_id = d.registry_id
      where d.org_id = $1 and d.status = 'accepted' and d.decided_on >= t.since and d.decision ~* '(^|\\n)#+\\s*what this means for the code'
        and not exists (select 1 from item_links l join items i on i.id = l.item_id where l.rel = 'decision' and l.target = d.id) and ${inService('r.workspace_id')}
      order by r.prefix, d.number`,
    [orgId],
  );
  return rows.map((r) => ({ record: qualifiedRef(r.prefix, r.number), title: r.title, scope: r.scope, decided: r.decided_on }));
}

/**
 * The records, proposed or accepted, decided on or after the day their
 * workspace's spine was written, that its spine cites on no seam. Only an
 * idea that adds or changes a seam needs a record; any other is an item
 * under an outcome.
 */
export async function seamlessRecords(db: Db, orgId: string): Promise<SeamlessRecord[]> {
  const rows = await db.query<{ prefix: string; number: number; title: string; status: string; scope: string | null; decided_on: string; slug: string }>(
    `select r.prefix, d.number, d.title, d.status, ${RECORD_SCOPE} as scope, d.decided_on, w.slug
       from decisions d join decision_registries r on r.id = d.registry_id join workspaces w on w.id = r.workspace_id join documents s on s.workspace_id = w.id and s.slug = $2
      where d.org_id = $1 and d.status in ('proposed', 'accepted') and d.decided_on is not null and d.decided_on >= to_char(s.created_at, 'YYYY-MM-DD')
        and exists (select 1 from spine_seams x where x.workspace_id = w.id)
        and not exists (select 1 from spine_seams x where x.workspace_id = w.id and x.decision_id = d.id) and ${inService('w.id')}
      order by r.prefix, d.number`,
    [orgId, SPINE],
  );
  return rows.map((r) => ({ record: qualifiedRef(r.prefix, r.number), title: r.title, status: r.status, scope: r.scope, decided: r.decided_on, spine: `${r.slug}/${SPINE}` }));
}

/** Open work a release carries whole that nobody holds (the released fact, VAN-3129), with lines of its Done when still open. Shipped work with none open is the hub's to close or to ask about (VAN-3191), so it is no finding too. */
export async function shippedOpen(db: Db, orgId: string): Promise<ShippedOpen[]> {
  const rows = await db.query<{ key: string; scope: string | null; updated_at: Date }>(
    `select i.key, ${SCOPE} as scope, i.updated_at from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and ${factWhere('released')} and coalesce(i.open_lines, 0) > 0 and jsonb_array_length(i.questions) = 0 and ${inService('i.workspace_id')} order by i.key`,
    [orgId],
  );
  return rows.map((r) => ({ key: r.key, scope: r.scope, last: dayOf(r.updated_at) }));
}

/** What the roadmap health detectors read, for one organization now. */
export async function healthFacts(db: Db, orgId: string): Promise<Health> {
  return { roadmaps: await roadmaps(db, orgId), shipped: await shippedOpen(db, orgId), owed: await owedRecords(db, orgId), seamless: await seamlessRecords(db, orgId) };
}
