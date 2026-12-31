/**
 * What one organization offers the catalog as inventory (VAN-3021): every
 * thing of its team workspaces, as entities of the kinds in `kinds.ts`,
 * keyed by the organization's slug so two organizations of one hub never
 * share a key. A personal workspace is listed with its owner, and
 * of what it holds only its job installs travel. An
 * entity carries what the hub knows of the thing (its state, labels, and
 * links), never its text. Each part is built on its own, so a push builds
 * again only the parts a change moved (`sections.ts`).
 */
import type { LifecycleMove, LifecycleState } from '@vantage/model';
import { kindFlow } from './flow.ts';
import type { Db } from '../db/db.ts';
import { FAULTS, type Fault } from '../tracking/mover.ts';
import { faultsBySpace, type ItemMover } from '../tracking/movers.ts';
import { scopeName, type EditionBody, type Manifest } from '../standards/model.ts';
import { BLUEPRINTS, PREFIX, type FeatureKinds } from './kinds.ts';
import type { TermRow } from '../glossary/store.ts';
import { termScope } from '../glossary/reach.ts';
import { levelOf } from '../scopes/level.ts';
import { goalsOf } from './goals.ts';
import { HUB_CATALOG } from '../tracking/thing-ref.ts';
import { itemsOf } from './items.ts';

/** One entity as the catalog's ingest takes it. */
export interface Entity {
  readonly blueprint: string;
  readonly key: string;
  readonly title: string;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly relations: Readonly<Record<string, string | readonly string[] | null>>;
}

/** One entity as a push keeps it: the thing it was built from (an item's or a run's id, a space's for a space), and for an open item or goal, its space and the fault of nobody moving it. */
export interface Row {
  readonly ref: string;
  readonly entity: Entity;
  readonly workspace?: string;
  readonly fault?: Fault;
}

/** Where a push builds: the organization, its slug, and how it keys and links things. */
export interface Where {
  readonly db: Db;
  readonly orgId: string;
  readonly org: string;
  readonly hub: string;
  readonly k: (...parts: (string | number)[]) => string;
  readonly at: (path: string) => string;
}

export const TEAM = "w.kind = 'team' and w.disabled_at is null";

/** The organization a push builds for, or undefined when there is none. */
export async function whereOf(db: Db, orgId: string, hub: string): Promise<Where | undefined> {
  const org = (await db.query<{ slug: string }>('select slug from orgs where id = $1', [orgId]))[0]?.slug;
  if (!org) return undefined;
  return { db, orgId, org, hub, k: (...parts) => [org, ...parts].join('/'), at: (path) => `${hub}${path}` };
}

/** A record's citation, as people write it. */
const citation = (prefix: string, n: number): string => `${prefix}-${String(n).padStart(4, '0')}`;
/** The fields an entity keeps only when they say something. */
export const kept = (fields: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)));
export const iso = (d: Date | string | null): string | null => (d === null ? null : new Date(d).toISOString());
const whole = (entities: readonly Entity[]): Row[] => entities.map((entity) => ({ ref: '', entity: withIds(entity) }));

/** What a push may send beyond the inventory itself: who belongs to each workspace, once the catalog keeps workspaces to their members. */
export interface InventoryOptions {
  readonly members: boolean;
  /** Who moves each open item next (ORC-4026), as the push folds it; an item with none sends no mover. */
  readonly movers?: readonly ItemMover[];
  /** Relate each item to the features and the domain its labels name (VAN-3211), as these kinds of the estate's catalog. */
  readonly features?: FeatureKinds;
}

/** Every entity one organization offers, in a stable order: each part built whole. */
export async function inventoryOf(db: Db, orgId: string, hub: string, opts: InventoryOptions = { members: false }): Promise<Entity[]> {
  const w = await whereOf(db, orgId, hub);
  if (!w) return [];
  const movers = opts.movers ?? [];
  const items = await itemsOf(w, { movers, ...(opts.features ? { features: opts.features } : {}) });
  const goals = await goalRowsOf(w, movers);
  const spaces = await workspacesOf(w, opts.members, opts.movers ? faultsBySpace(movers) : undefined);
  const parts = [spaces, await documentsOf(w), await termsOf(w), await recordsOf(w), await standardsOf(w), await kindsOf(w), items, goals, await delegationsOf(w)];
  return parts.flat().map((r) => r.entity);
}

/** The counts a space carries of the open things nobody moves, by fault (ORC-4026 point 2). */
export function faultFields(counts: Readonly<Record<Fault, number>> | undefined): Record<string, unknown> {
  const f = Object.entries(counts ?? Object.fromEntries(FAULTS.map((x) => [x, 0])));
  return { no_mover: f.reduce((n, [, c]) => n + c, 0), faults: f.filter(([, c]) => c > 0).map(([n, c]) => `${n}=${c}`) };
}

/** The faults of open things by space, from the rows a push keeps: what `faultsBySpace` counts from the movers themselves. */
export function faultsOfRows(rows: Iterable<Pick<Row, 'workspace' | 'fault'>>): Map<string, Record<Fault, number>> {
  const out = new Map<string, Record<Fault, number>>();
  for (const r of rows) {
    if (!r.workspace || !r.fault) continue;
    const n = out.get(r.workspace) ?? (Object.fromEntries(FAULTS.map((f) => [f, 0])) as Record<Fault, number>);
    n[r.fault]++;
    out.set(r.workspace, n);
  }
  return out;
}

/** A space's entity with its fault counts made again, the rest of it as it was. */
export function withFaults(e: Entity, counts: Readonly<Record<Fault, number>> | undefined): Entity {
  const { no_mover: _n, faults: _f, url, ...rest } = e.fields as Record<string, unknown>;
  return { ...e, fields: kept({ ...rest, ...faultFields(counts), url }) };
}

/**
 * Every workspace in service, a personal one too (its owner and its
 * installs, never its contents), keyed by its id. A restricted area is
 * hidden by design (VAN-2023), so it never leaves. A team space carries
 * what it holds and, given the faults, how many of its open things nobody moves.
 */
export async function workspacesOf(w: Where, members: boolean, faults: Map<string, Record<Fault, number>> | undefined): Promise<Row[]> {
  const { db, orgId, k, at } = w;
  const workspaces = await db.query<{ id: string; slug: string; name: string; kind: string; scope: string | null; level: string | null; owner: string | null }>(
    "select w.id, w.slug, w.name, w.kind, w.scope, w.level, (select coalesce(u.email, u.id) from users u where u.id = w.owner_user_id) as owner from workspaces w where w.org_id = $1 and w.disabled_at is null and w.kind <> 'area' order by w.slug",
    [orgId],
  );
  const who = members ? await membersOf(db, orgId) : new Map<string, string[]>();
  const held = await holdingsOf(db, orgId);
  return workspaces.map((s) => {
    const h = s.kind === 'team' ? held.get(s.id) : undefined;
    const counted = s.kind === 'team' && faults ? faultFields(faults.get(s.id)) : {};
    const holds = h ? { documents: h.documents, diagrams: h.diagrams, pages: h.pages, records: h.records, items: h.items, files: h.files, storage_bytes: h.storage_bytes, conversations: h.conversations, changed_at: iso(h.changed_at) } : {};
    const entity: Entity = { blueprint: `${PREFIX}workspace`, key: k(s.slug), title: s.name, fields: kept({ slug: s.slug, kind: s.kind, scope: s.scope, owner: s.owner, level: levelOf(s.level), members: who.get(s.id), ...holds, ...counted, url: at(`/w/${encodeURIComponent(s.slug)}`) }), relations: {} };
    return { ref: s.id, entity: withIds(entity) };
  });
}

/** Each team workspace's document that is not a kind's own. */
export async function documentsOf(w: Where): Promise<Row[]> {
  const { k, at } = w;
  const docs = await w.db.query<{ wslug: string; slug: string; name: string; updated_at: Date }>(
    `select w.slug as wslug, d.slug, d.name, d.updated_at from documents d join workspaces w on w.id = d.workspace_id where d.org_id = $1 and ${TEAM} and not exists (select 1 from item_kinds ik where ik.document_id = d.id) order by w.slug, d.slug`,
    [w.orgId],
  );
  return whole(docs.map((d) => ({ blueprint: `${PREFIX}document`, key: k(d.wslug, d.slug), title: d.name, fields: kept({ slug: d.slug, updated_at: iso(d.updated_at), url: at(`/w/${encodeURIComponent(d.wslug)}/${encodeURIComponent(d.slug)}`) }), relations: { workspace: k(d.wslug) } })));
}

/** Each glossary term (VAN-3099): its definition travels, since a catalog's glossary is for it. */
export async function termsOf(w: Where): Promise<Row[]> {
  const { k, at } = w;
  const terms = await w.db.query<TermRow & { wslug: string; scope: string | null; program: string | null; doc_slug: string; listed: boolean }>(
    `select t.*, w.slug as wslug, w.scope, w.program, d.slug as doc_slug, not exists (select 1 from item_kinds ik where ik.document_id = d.id) as listed
       from glossary_terms t join documents d on d.id = t.document_id join workspaces w on w.id = d.workspace_id where t.org_id = $1 and ${TEAM} order by w.slug, d.slug, t.view_id, t.position`,
    [w.orgId],
  );
  return whole(
    terms.map((t) => ({
      blueprint: `${PREFIX}term`,
      key: k(t.wslug, t.doc_slug, 'term', t.view_id, t.term_id),
      title: t.name,
      fields: kept({ definition: t.definition, aliases: t.aliases, steward: t.steward, source: t.source, status: t.status, defined: t.defined, scope: termScope(t.scope_mode, { slug: t.wslug, scope: t.scope, program: t.program }), url: at(`/w/${encodeURIComponent(t.wslug)}/${encodeURIComponent(t.doc_slug)}#${encodeURIComponent(t.view_id)}/${encodeURIComponent(t.term_id)}`) }),
      relations: { document: t.listed ? k(t.wslug, t.doc_slug) : null },
    })),
  );
}

/** Each registry of a team workspace, and each of its records. */
export async function recordsOf(w: Where): Promise<Row[]> {
  const { db, orgId, k, at } = w;
  const out: Entity[] = [];
  const registries = await db.query<{ wslug: string; prefix: string; name: string }>(`select w.slug as wslug, r.prefix, r.name from decision_registries r join workspaces w on w.id = r.workspace_id where r.org_id = $1 and ${TEAM} order by r.prefix`, [orgId]);
  for (const r of registries) out.push({ blueprint: `${PREFIX}registry`, key: k(r.prefix), title: r.name, fields: kept({ prefix: r.prefix, url: at(`/w/${encodeURIComponent(r.wslug)}/decisions`) }), relations: { workspace: k(r.wslug) } });
  const decisions = await db.query<{ id: string; prefix: string; wslug: string; number: number; category: number; title: string; status: string; decided_on: string | null; deciders: string[]; owner: string | null; superseded_by: string | null }>(
    `select d.id, r.prefix, w.slug as wslug, d.number, d.category, d.title, d.status, d.decided_on, d.deciders, d.owner, ${listedRecord('d.superseded_by_id')} as superseded_by from decisions d join decision_registries r on r.id = d.registry_id join workspaces w on w.id = r.workspace_id where d.org_id = $1 and ${TEAM} order by r.prefix, d.number`,
    [orgId],
  );
  for (const d of decisions) {
    const ref = citation(d.prefix, d.number);
    out.push({
      blueprint: `${PREFIX}decision`,
      key: k('decision', d.id),
      title: `${ref} ${d.title}`,
      fields: kept({ status: d.status, category: d.category, decided: d.decided_on, deciders: d.deciders, owner: d.owner, url: at(`/w/${encodeURIComponent(d.wslug)}/decisions/${encodeURIComponent(ref)}`) }),
      relations: { registry: k(d.prefix), superseded_by: d.superseded_by ? k('decision', d.superseded_by) : null },
    });
  }
  return whole(out);
}

/** A record's id when the catalog holds the record (one of a team workspace's registries), else null: SQL over the column that names it. */
export const listedRecord = (id: string): string =>
  `(select x.id from decisions x join decision_registries xr on xr.id = x.registry_id join workspaces xw on xw.id = xr.workspace_id where x.id = ${id} and xw.kind = 'team' and xw.disabled_at is null)`;

/**
 * Every edition of every scope, the lines of each scope's newest one, and
 * the standards' exceptions and conflicts. Only the newest edition's body
 * is read: an older one travels by its count of lines.
 */
export async function standardsOf(w: Where): Promise<Row[]> {
  const { db, orgId, k, at } = w;
  const out: Entity[] = [];
  const listed = new Set((await db.query<{ id: string }>(`select d.id from decisions d join decision_registries r on r.id = d.registry_id join workspaces w on w.id = r.workspace_id where d.org_id = $1 and ${TEAM}`, [orgId])).map((r) => r.id));
  const recKey = (id: string): string | null => (listed.has(id) ? k('decision', id) : null);
  const editions = await db.query<{ scope: string; version: number; state: string; lines: number; newest: EditionBody['lines'] | null; manifest: Manifest; published_at: Date | null }>(
    `select e.scope, e.version, e.state, jsonb_array_length(e.body -> 'lines') as lines, case when e.version = max(e.version) over (partition by e.scope) then e.body -> 'lines' end as newest, e.manifest, e.published_at
       from standard_editions e where e.org_id = $1 order by e.scope, e.version`,
    [orgId],
  );
  for (const e of editions) {
    const name = scopeName(e.scope);
    out.push({
      blueprint: `${PREFIX}standard`,
      key: k('standard', `${name}@${e.version}`),
      title: `${e.manifest.name || name}: edition ${e.version}`,
      fields: kept({ scope: name, version: e.version, state: e.state, steward: e.manifest.steward, lines: e.lines, published_at: iso(e.published_at), url: at(`/program/${encodeURIComponent(name)}`) }),
      relations: { builds_on: e.manifest.builds_on.map((b) => k('standard', `${scopeName(b.scope)}@${b.version}`)) },
    });
    for (const l of e.newest ?? []) {
      out.push({
        blueprint: `${PREFIX}standard_line`,
        key: k('line', name, l.record),
        title: `${l.ref} ${l.title}`,
        fields: kept({ scope: name, area: l.area, from: scopeName(l.from), topic: l.topic, url: at(`/program/${encodeURIComponent(name)}`) }),
        relations: { edition: k('standard', `${name}@${e.version}`), decision: recKey(l.record) },
      });
    }
  }

  const exceptions = await db.query<{ number: number; line: string; scope: string; state: string; ends: string | null; things: string[]; rules: string[]; asked_by: string | null; granted_by: string | null }>('select number, line, scope, state, ends::text as ends, things, rules, asked_by, granted_by from standard_exceptions where org_id = $1 order by number', [orgId]);
  for (const e of exceptions) {
    const name = scopeName(e.scope);
    out.push({ blueprint: `${PREFIX}exception`, key: k('exception', e.number), title: `exceptions/${e.number} in ${name}`, fields: kept({ scope: name, state: e.state, ends: e.ends, things: e.things, rules: e.rules, asked_by: e.asked_by, granted_by: e.granted_by, url: at(`/program/${encodeURIComponent(name)}`) }), relations: { line: recKey(e.line) } });
  }

  const conflicts = await db.query<{ number: number; kind: string; scope: string; lines: string[]; stewards: { steward: string | null }[]; state: string; ruling: string | null }>('select number, kind, scope, lines, stewards, state, ruling from standard_conflicts where org_id = $1 order by number', [orgId]);
  for (const c of conflicts) {
    const name = scopeName(c.scope);
    const lines = c.lines.flatMap((l) => recKey(l) ?? []);
    // A conflict between records (VAN-3072) is ruled by its records' rulers, on its own page.
    if (c.kind === 'records') {
      out.push({ blueprint: `${PREFIX}conflict`, key: k('conflict', c.number), title: `conflicts/${c.number} between records`, fields: kept({ scope: name, state: c.state, ruling: c.ruling, url: at(`/conflicts/${c.number}`) }), relations: { lines } });
      continue;
    }
    out.push({ blueprint: `${PREFIX}conflict`, key: k('conflict', c.number), title: `conflicts/${c.number} in ${name}`, fields: kept({ scope: name, state: c.state, stewards: c.stewards.flatMap((s) => (s.steward ? [s.steward] : [])), ruling: c.ruling, url: at(`/program/${encodeURIComponent(name)}`) }), relations: { lines } });
  }
  return whole(out);
}

/** Each kind of item of a team workspace, keyed by its id, which a rename of its file or its space leaves alone (VAN-3144). */
export async function kindsOf(w: Where): Promise<Row[]> {
  const { k, at } = w;
  const kinds = await w.db.query<{ id: string; wslug: string; address: string; name: string; root: string | null; states: LifecycleState[] | null; moves: LifecycleMove[] | null }>(
    `select ik.id, w.slug as wslug, ik.address, ik.name, ik.root as root, ik.definition -> 'states' as states, ik.definition -> 'moves' as moves from item_kinds ik join workspaces w on w.id = ik.workspace_id where ik.org_id = $1 and ${TEAM} order by ik.address`,
    [w.orgId],
  );
  return whole(kinds.map((x) => ({ blueprint: `${PREFIX}kind`, key: k('kind', x.id), title: x.name, fields: kept({ address: x.address, base: x.root, ...kindFlow(x.states ?? [], x.moves ?? []), url: at(`/w/${encodeURIComponent(x.wslug)}?tab=work&kind=${encodeURIComponent(x.address.slice(x.address.indexOf('/') + 1))}`) }), relations: { workspace: k(x.wslug) } })));
}

/** Each goal as a goal (VAN-3160), with its space and, while it is open and nobody moves it, its fault. A thing a space's catalog connector names is the catalog's own id. */
export async function goalRowsOf(w: Where, movers: readonly ItemMover[]): Promise<Row[]> {
  const readers = new Map((await w.db.query<{ ws: string; slug: string }>("select workspace_id as ws, slug from sources where org_id = $1 and connector = 'orrery'", [w.orgId])).map((s) => [`${s.ws}/${s.slug}`, true]));
  const catalogId = (ws: string, named: string): string | undefined => {
    const at = named.indexOf(':');
    // The hub's own read of the catalog names a thing from any space.
    return at > 0 && (named.startsWith(`${HUB_CATALOG}:`) || readers.has(`${ws}/${named.slice(0, at)}`)) ? named.slice(at + 1) : undefined;
  };
  const byKey = new Map(movers.map((m) => [w.k(m.item.key), m]));
  return (await goalsOf(w.db, w.orgId, w.k, w.at, catalogId)).map((entity) => {
    const m = byKey.get(entity.key);
    return { ref: m?.item.id ?? '', entity: withIds(entity), ...(m ? { workspace: m.item.workspaceId, ...(m.mover.kind === 'nobody' ? { fault: m.mover.fault } : {}) } : {}) };
  });
}

/** Each standing delegation: whom it lets act, over what, and whether it is still in force. */
export async function delegationsOf(w: Where): Promise<Row[]> {
  const delegations = await w.db.query<{ number: number; scope: string | null; kind_id: string | null; agent: string; granted_by: string; policy: string[]; ends: string; revoked: boolean; ended: boolean; listed: boolean }>(
    `select d.number, d.scope, d.kind_id, coalesce(a.name, 'an agent') as agent, coalesce((select u.email from users u where u.id = d.granted_by), d.granted_by) as granted_by, d.policy, d.ends::text as ends, d.revoked_at is not null as revoked, d.ends < current_date as ended,
            exists (select 1 from item_kinds ik join workspaces w on w.id = ik.workspace_id where ik.id = d.kind_id and ${TEAM}) as listed
       from standing_delegations d left join agents a on a.id = d.agent_id where d.org_id = $1 order by d.number`,
    [w.orgId],
  );
  return whole(
    delegations.map((d) => ({
      blueprint: `${PREFIX}delegation`,
      key: w.k('delegation', d.number),
      title: `delegations/${d.number}: ${d.agent} over ${d.scope ? scopeName(d.scope) : 'a kind'}`,
      fields: kept({ scope: d.scope ? scopeName(d.scope) : null, agent: d.agent, granted_by: d.granted_by, policy: d.policy, ends: d.ends, state: d.revoked ? 'revoked' : d.ended ? 'ended' : 'in force', url: w.at('/settings/tokens#delegations') }),
      relations: { kind: d.kind_id && d.listed ? w.k('kind', d.kind_id) : null },
    })),
  );
}

/**
 * Who may open each workspace, by email in lowercase: its owner, each
 * person granted it, and each person of a team or of the organization
 * granted it. A filer files into it without opening it, so is not one.
 */
async function membersOf(db: Db, orgId: string): Promise<Map<string, string[]>> {
  const rows = await db.query<{ ws: string; emails: string[] }>(
    `select w.id as ws, array_agg(distinct lower(u.email) order by lower(u.email)) as emails
       from workspaces w
       join lateral (
         select w.owner_user_id as user_id
         union select g.subject_id from grants g where g.workspace_id = w.id and g.subject_kind = 'user'
         union select tm.user_id from grants g join team_members tm on tm.team_id = g.subject_id where g.workspace_id = w.id and g.subject_kind = 'team'
         union select u.id from grants g join users u on u.org_id = g.subject_id where g.workspace_id = w.id and g.subject_kind = 'org'
       ) m on true
       join users u on u.id = m.user_id and u.disabled_at is null and u.email like '%@%'
      where w.org_id = $1 and w.disabled_at is null
      group by w.id`,
    [orgId],
  );
  return new Map(rows.map((r) => [r.ws, r.emails]));
}

/** What each team workspace holds: counts, the bytes it stores, the Sprout conversations that asked from it, and when it last changed. */
interface Holdings {
  readonly documents: number;
  readonly diagrams: number;
  readonly pages: number;
  readonly records: number;
  readonly items: number;
  readonly files: number;
  readonly storage_bytes: number;
  readonly conversations: number;
  readonly changed_at: Date | null;
}

async function holdingsOf(db: Db, orgId: string): Promise<Map<string, Holdings>> {
  const rows = await db.query<Holdings & { ws: string }>(
    `select w.id as ws,
            (select count(*)::int from documents d where d.workspace_id = w.id and not exists (select 1 from item_kinds ik where ik.document_id = d.id)) as documents,
            (select coalesce(sum(d.parts), 0)::int from documents d where d.workspace_id = w.id and d.form = 'diagram') as diagrams,
            (select coalesce(sum(d.parts), 0)::int from documents d where d.workspace_id = w.id and d.form = 'pages') as pages,
            (select count(*)::int from decisions x join decision_registries r on r.id = x.registry_id where r.workspace_id = w.id) as records,
            (select count(*)::int from items i where i.workspace_id = w.id) as items,
            (select count(*)::int from item_files f join items i on i.id = f.item_id where i.workspace_id = w.id)
              + (select count(*)::int from document_files f join documents d on d.id = f.document_id where d.workspace_id = w.id) as files,
            ((select coalesce(sum(octet_length(v.yaml)), 0) from versions v join documents d on d.id = v.document_id where d.workspace_id = w.id)
              + (select coalesce(sum(octet_length(b.text)), 0) from item_bodies b join items i on i.id = b.item_id where i.workspace_id = w.id)
              + (select coalesce(sum(f.size), 0) from item_files f join items i on i.id = f.item_id where i.workspace_id = w.id))::float8 as storage_bytes,
            (select count(distinct t.conversation_id)::int from sprout_turns t where t.workspace_id = w.id) as conversations,
            greatest((select max(d.updated_at) from documents d where d.workspace_id = w.id), (select max(i.updated_at) from items i where i.workspace_id = w.id)) as changed_at
       from workspaces w where w.org_id = $1 and ${TEAM}`,
    [orgId],
  );
  return new Map(rows.map((r) => [r.ws, r]));
}

const RELATIONS = new Map(BLUEPRINTS.map((b) => [b.id, b.relations]));

/**
 * An entity whose every link names its target as an id (`kind:key`), never a
 * bare key: the catalog reads a key that holds a colon, as a scope's name
 * does, as a kind and a key.
 */
export function withIds(e: Entity): Entity {
  const defs = RELATIONS.get(e.blueprint) ?? {};
  const id = (target: string, key: string): string => `${target}:${key}`;
  const relations = Object.fromEntries(
    Object.entries(e.relations).map(([name, v]) => {
      const target = defs[name]?.target;
      if (!target || v === null) return [name, v];
      return [name, typeof v === 'string' ? id(target, v) : v.map((x) => id(target, x))];
    }),
  );
  return { ...e, relations };
}
