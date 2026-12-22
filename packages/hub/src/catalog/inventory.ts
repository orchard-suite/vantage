/**
 * What one organization offers the catalog as inventory (VAN-3021): every
 * thing of its team workspaces, as entities of the kinds in `kinds.ts`,
 * keyed by the organization's slug so two organizations of one hub never
 * share a key. A personal workspace is listed with its owner, and
 * of what it holds only its job installs travel. An
 * entity carries what the hub knows of the thing (its state, labels, and
 * links), never its text.
 */
import type { LifecycleMove, LifecycleState } from '@vantage/model';
import { evidenceText, kindFlow } from './flow.ts';
import type { Db } from '../db/db.ts';
import type { Mover } from '../tracking/mover.ts';
import { faultsBySpace, type ItemMover } from '../tracking/movers.ts';
import { scopeName, type EditionBody, type Manifest } from '../standards/model.ts';
import { BLUEPRINTS, PREFIX, type FeatureKinds } from './kinds.ts';
import { keysOf } from './features.ts';
import { stageOf } from '../tracking/work-behind.ts';
import type { ItemState } from '../tracking/state.ts';

type ItemClass = ItemState['class'];
import type { TermRow } from '../glossary/store.ts';
import { termScope } from '../glossary/reach.ts';
import { levelOf } from '../scopes/level.ts';
import { goalIds, goalsOf } from './goals.ts';

/** One entity as the catalog's ingest takes it. */
export interface Entity {
  readonly blueprint: string;
  readonly key: string;
  readonly title: string;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly relations: Readonly<Record<string, string | readonly string[] | null>>;
}

const TEAM = "w.kind = 'team' and w.disabled_at is null";

/** A record's citation, as people write it. */
const citation = (prefix: string, n: number): string => `${prefix}-${String(n).padStart(4, '0')}`;
/** The fields an entity keeps only when they say something. */
export const kept = (fields: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)));
export const iso = (d: Date | string | null): string | null => (d === null ? null : new Date(d).toISOString());

/** What a push may send beyond the inventory itself: who belongs to each workspace, once the catalog keeps workspaces to their members. */
export interface InventoryOptions {
  readonly members: boolean;
  /** Who moves each open item next (ORC-4026), as the push folds it; an item with none sends no mover. */
  readonly movers?: readonly ItemMover[];
  /** Relate each item to the features and the domain its labels name (VAN-3211), as these kinds of the estate's catalog. */
  readonly features?: FeatureKinds;
}

/** Every entity one organization offers, in a stable order, so the same holdings hash the same. */
export async function inventoryOf(db: Db, orgId: string, hub: string, opts: InventoryOptions = { members: false }): Promise<Entity[]> {
  const org = (await db.query<{ slug: string }>('select slug from orgs where id = $1', [orgId]))[0]?.slug;
  if (!org) return [];
  const k = (...parts: (string | number)[]): string => [org, ...parts].join('/');
  const at = (path: string): string => `${hub}${path}`;
  const out: Entity[] = [];

  // Every workspace in service, a personal one too (its owner and its installs, never its contents). A restricted area is hidden by design (VAN-2023), so it never leaves.
  const workspaces = await db.query<{ id: string; slug: string; name: string; kind: string; scope: string | null; level: string | null; owner: string | null }>(
    'select w.id, w.slug, w.name, w.kind, w.scope, w.level, (select coalesce(u.email, u.id) from users u where u.id = w.owner_user_id) as owner from workspaces w where w.org_id = $1 and w.disabled_at is null and w.kind <> \'area\' order by w.slug',
    [orgId],
  );
  const wsKey = new Map(workspaces.filter((w) => w.kind === 'team').map((w) => [w.id, k(w.slug)]));
  const members = opts.members ? await membersOf(db, orgId) : new Map<string, string[]>();
  const held = await holdingsOf(db, orgId);
  const faults = faultsBySpace(opts.movers ?? []);
  for (const w of workspaces) {
    const h = w.kind === 'team' ? held.get(w.id) : undefined;
    const f = w.kind === 'team' && opts.movers ? Object.entries(faults.get(w.id) ?? {}) : undefined;
    const counted = f ? { no_mover: f.reduce((n, [, c]) => n + c, 0), faults: f.filter(([, c]) => c > 0).map(([n, c]) => `${n}=${c}`) } : {};
    const holds = h ? { documents: h.documents, diagrams: h.diagrams, pages: h.pages, records: h.records, items: h.items, files: h.files, storage_bytes: h.storage_bytes, conversations: h.conversations, changed_at: iso(h.changed_at) } : {};
    out.push({ blueprint: `${PREFIX}workspace`, key: k(w.slug), title: w.name, fields: kept({ slug: w.slug, kind: w.kind, scope: w.scope, owner: w.owner, level: levelOf(w.level), members: members.get(w.id), ...holds, ...counted, url: at(`/w/${encodeURIComponent(w.slug)}`) }), relations: {} });
  }

  const docs = await db.query<{ id: string; ws: string; wslug: string; slug: string; name: string; updated_at: Date }>(
    `select d.id, d.workspace_id as ws, w.slug as wslug, d.slug, d.name, d.updated_at from documents d join workspaces w on w.id = d.workspace_id where d.org_id = $1 and ${TEAM} and not exists (select 1 from item_kinds ik where ik.document_id = d.id) order by w.slug, d.slug`,
    [orgId],
  );
  const docKey = new Map(docs.map((d) => [d.id, k(d.wslug, d.slug)]));
  for (const d of docs) out.push({ blueprint: `${PREFIX}document`, key: k(d.wslug, d.slug), title: d.name, fields: kept({ slug: d.slug, updated_at: iso(d.updated_at), url: at(`/w/${encodeURIComponent(d.wslug)}/${encodeURIComponent(d.slug)}`) }), relations: { workspace: wsKey.get(d.ws) ?? null } });

  // Each glossary term (VAN-3099): its definition travels, since a catalog's glossary is for it.
  const terms = await db.query<TermRow & { wslug: string; scope: string | null; program: string | null; doc_slug: string }>(
    `select t.*, w.slug as wslug, w.scope, w.program, d.slug as doc_slug from glossary_terms t join documents d on d.id = t.document_id join workspaces w on w.id = d.workspace_id where t.org_id = $1 and ${TEAM} order by w.slug, d.slug, t.view_id, t.position`,
    [orgId],
  );
  for (const t of terms) {
    out.push({
      blueprint: `${PREFIX}term`,
      key: k(t.wslug, t.doc_slug, 'term', t.view_id, t.term_id),
      title: t.name,
      fields: kept({ definition: t.definition, aliases: t.aliases, steward: t.steward, source: t.source, status: t.status, defined: t.defined, scope: termScope(t.scope_mode, { slug: t.wslug, scope: t.scope, program: t.program }), url: at(`/w/${encodeURIComponent(t.wslug)}/${encodeURIComponent(t.doc_slug)}#${encodeURIComponent(t.view_id)}/${encodeURIComponent(t.term_id)}`) }),
      relations: { document: docKey.get(t.document_id) ?? null },
    });
  }

  const registries = await db.query<{ id: string; ws: string; wslug: string; prefix: string; name: string }>(`select r.id, r.workspace_id as ws, w.slug as wslug, r.prefix, r.name from decision_registries r join workspaces w on w.id = r.workspace_id where r.org_id = $1 and ${TEAM} order by r.prefix`, [orgId]);
  for (const r of registries) out.push({ blueprint: `${PREFIX}registry`, key: k(r.prefix), title: r.name, fields: kept({ prefix: r.prefix, url: at(`/w/${encodeURIComponent(r.wslug)}/decisions`) }), relations: { workspace: wsKey.get(r.ws) ?? null } });

  const decisions = await db.query<{ id: string; prefix: string; wslug: string; number: number; category: number; title: string; status: string; decided_on: string | null; deciders: string[]; owner: string | null; superseded_by_id: string | null }>(
    `select d.id, r.prefix, w.slug as wslug, d.number, d.category, d.title, d.status, d.decided_on, d.deciders, d.owner, d.superseded_by_id from decisions d join decision_registries r on r.id = d.registry_id join workspaces w on w.id = r.workspace_id where d.org_id = $1 and ${TEAM} order by r.prefix, d.number`,
    [orgId],
  );
  const recKey = new Map(decisions.map((d) => [d.id, k('decision', d.id)]));
  for (const d of decisions) {
    const ref = citation(d.prefix, d.number);
    out.push({
      blueprint: `${PREFIX}decision`,
      key: k('decision', d.id),
      title: `${ref} ${d.title}`,
      fields: kept({ status: d.status, category: d.category, decided: d.decided_on, deciders: d.deciders, owner: d.owner, url: at(`/w/${encodeURIComponent(d.wslug)}/decisions/${encodeURIComponent(ref)}`) }),
      relations: { registry: k(d.prefix), superseded_by: d.superseded_by_id ? (recKey.get(d.superseded_by_id) ?? null) : null },
    });
  }

  // Every edition of every scope, and the lines of each scope's newest one.
  const editions = await db.query<{ scope: string; version: number; state: string; body: EditionBody; manifest: Manifest; published_at: Date | null }>('select scope, version, state, body, manifest, published_at from standard_editions where org_id = $1 order by scope, version', [orgId]);
  const newest = new Map<string, number>();
  for (const e of editions) newest.set(e.scope, Math.max(newest.get(e.scope) ?? 0, e.version));
  for (const e of editions) {
    const name = scopeName(e.scope);
    out.push({
      blueprint: `${PREFIX}standard`,
      key: k('standard', `${name}@${e.version}`),
      title: `${e.manifest.name || name}: edition ${e.version}`,
      fields: kept({ scope: name, version: e.version, state: e.state, steward: e.manifest.steward, lines: e.body.lines.length, published_at: iso(e.published_at), url: at(`/program/${encodeURIComponent(name)}`) }),
      relations: { builds_on: e.manifest.builds_on.map((b) => k('standard', `${scopeName(b.scope)}@${b.version}`)) },
    });
    if (newest.get(e.scope) !== e.version) continue;
    for (const l of e.body.lines) {
      out.push({
        blueprint: `${PREFIX}standard_line`,
        key: k('line', name, l.record),
        title: `${l.ref} ${l.title}`,
        fields: kept({ scope: name, area: l.area, from: scopeName(l.from), topic: l.topic, url: at(`/program/${encodeURIComponent(name)}`) }),
        relations: { edition: k('standard', `${name}@${e.version}`), decision: recKey.get(l.record) ?? null },
      });
    }
  }

  const exceptions = await db.query<{ number: number; line: string; scope: string; state: string; ends: string | null; things: string[]; rules: string[]; reason: string; asked_by: string | null; granted_by: string | null }>('select number, line, scope, state, ends::text as ends, things, rules, reason, asked_by, granted_by from standard_exceptions where org_id = $1 order by number', [orgId]);
  for (const e of exceptions) {
    const name = scopeName(e.scope);
    out.push({ blueprint: `${PREFIX}exception`, key: k('exception', e.number), title: `exceptions/${e.number} in ${name}`, fields: kept({ scope: name, state: e.state, ends: e.ends, things: e.things, rules: e.rules, asked_by: e.asked_by, granted_by: e.granted_by, url: at(`/program/${encodeURIComponent(name)}`) }), relations: { line: recKey.get(e.line) ?? null } });
  }

  const conflicts = await db.query<{ number: number; kind: string; scope: string; lines: string[]; stewards: { steward: string | null }[]; state: string; ruling: string | null }>('select number, kind, scope, lines, stewards, state, ruling from standard_conflicts where org_id = $1 order by number', [orgId]);
  for (const c of conflicts) {
    const name = scopeName(c.scope);
    // A conflict between records (VAN-3072) is ruled by its records' rulers, on its own page.
    if (c.kind === 'records') {
      out.push({ blueprint: `${PREFIX}conflict`, key: k('conflict', c.number), title: `conflicts/${c.number} between records`, fields: kept({ scope: name, state: c.state, ruling: c.ruling, url: at(`/conflicts/${c.number}`) }), relations: { lines: c.lines.flatMap((l) => (recKey.has(l) ? [recKey.get(l)!] : [])) } });
      continue;
    }
    out.push({
      blueprint: `${PREFIX}conflict`,
      key: k('conflict', c.number),
      title: `conflicts/${c.number} in ${name}`,
      fields: kept({ scope: name, state: c.state, stewards: c.stewards.flatMap((s) => (s.steward ? [s.steward] : [])), ruling: c.ruling, url: at(`/program/${encodeURIComponent(name)}`) }),
      relations: { lines: c.lines.flatMap((l) => (recKey.has(l) ? [recKey.get(l)!] : [])) },
    });
  }

  const kinds = await db.query<{ id: string; ws: string; wslug: string; address: string; name: string; root: string | null; states: LifecycleState[] | null; moves: LifecycleMove[] | null }>(
    `select ik.id, ik.workspace_id as ws, w.slug as wslug, ik.address, ik.name, ik.root as root, ik.definition -> 'states' as states, ik.definition -> 'moves' as moves from item_kinds ik join workspaces w on w.id = ik.workspace_id where ik.org_id = $1 and ${TEAM} order by ik.address`,
    [orgId],
  );
  const kindKey = new Map(kinds.map((x) => [x.id, k('kind', x.id)]));
  for (const x of kinds) out.push({ blueprint: `${PREFIX}kind`, key: k('kind', x.id), title: x.name, fields: kept({ address: x.address, base: x.root, ...kindFlow(x.states ?? [], x.moves ?? []), url: at(`/w/${encodeURIComponent(x.wslug)}?tab=work&kind=${encodeURIComponent(x.address.slice(x.address.indexOf('/') + 1))}`) }), relations: { workspace: wsKey.get(x.ws) ?? null } });

  const goals = await goalIds(db, orgId);
  const items = (await db.query<{ id: string; key: string; title: string; state: string; class: ItemClass; scope: string | null; kind_id: string; wslug: string; parent: string | null; planned: boolean; labels: Record<string, unknown>; holders: string[]; owner: string | null; boxes: string[]; records: string[]; since: Date; evidence: string[]; toward: { key: string; goal: boolean; team: boolean }[] }>(
    `select i.id, i.key, i.title, i.state, i.class, i.scope, i.kind_id, w.slug as wslug, p.key as parent, i.plan_id is not null as planned, i.labels, i.state_since as since,
            coalesce((select array_agg(l.target order by l.target) from item_links l where l.item_id = i.id and l.rel = 'proof' and (l.target like 'release:%' or l.target like 'branch:%' or l.target like 'deployed:%')), '{}') as evidence,
            coalesce((select array_agg(coalesce(u.email, u.id) order by coalesce(u.email, u.id)) from jsonb_array_elements_text(i.holders) h join users u on u.id = h), '{}') as holders,
            case i.owner_kind when 'user' then (select coalesce(u.email, u.id) from users u where u.id = i.owner_id) when 'team' then (select 'team:' || t.slug from teams t where t.id = i.owner_id) end as owner,
            coalesce((select array_agg(distinct split_part(l.target, '#', 1)) from item_links l where l.item_id = i.id and l.rel in ('box', 'view', 'adds', 'changes', 'retires')), '{}') as boxes,
            coalesce((select array_agg(l.target order by l.target) from item_links l where l.item_id = i.id and l.rel = 'decision'), '{}') as records,
            coalesce((select jsonb_agg(jsonb_build_object('key', t.key, 'goal', tk.root = 'goal', 'team', tw.kind = 'team' and tw.disabled_at is null) order by t.key) from item_links l join items t on t.id = l.target join item_kinds tk on tk.id = t.kind_id join workspaces tw on tw.id = t.workspace_id where l.item_id = i.id and l.rel = 'toward'), '[]') as toward
       from items i join workspaces w on w.id = i.workspace_id left join items p on p.id = i.parent_id
      where i.org_id = $1 and ${TEAM} order by i.key`,
    [orgId],
  )).filter((i) => !goals.has(i.id));
  const moves = new Map((opts.movers ?? []).map((m) => [m.item.id, m.mover]));
  const sayer = await moverWords(db, orgId);
  // The epic each item sits in (VAN-3211): the top of what it is part of, among the items pushed; none for a top item itself.
  const parentOf = new Map(items.map((i) => [i.key, i.parent]));
  const epicOf = (key: string): string | null => {
    let at = parentOf.get(key) ?? null;
    for (let hops = 0; at && parentOf.get(at) && hops < items.length; hops++) at = parentOf.get(at)!;
    return at && parentOf.has(at) ? at : null;
  };
  for (const i of items) {
    const m = moves.get(i.id);
    const epic = epicOf(i.key);
    const type = typeof i.labels['type'] === 'string' ? i.labels['type'] : null;
    const fk = opts.features;
    const sited = fk ? { features: keysOf(i.labels['feature']).map((x) => `${fk.feature}:${x}`), domains: keysOf(i.labels['domain']).map((x) => `${fk.domain}:${x}`) } : {};
    out.push({
      blueprint: `${PREFIX}item`,
      key: k(i.key),
      title: `${i.key} ${i.title}`,
      fields: kept({ state: i.state, class: i.class, scope: i.scope, owner: i.owner, holders: i.holders, labels: Object.entries(i.labels).sort(([a], [b]) => a.localeCompare(b)).map(([n, v]) => `${n}=${String(v)}`), since_at: new Date(i.since).toISOString(), evidence: i.evidence.flatMap((t) => evidenceText(t) ?? []), ...(m ? { mover: m.kind, mover_id: sayer(m), mover_since_at: m.since } : {}), type, stage: stageOf(i.class, i.planned), url: at(`/w/${encodeURIComponent(i.wslug)}/work/${encodeURIComponent(i.key)}`) }),
      relations: { kind: kindKey.get(i.kind_id) ?? null, parent: i.parent ? k(i.parent) : null, epic: epic ? k(epic) : null, ...sited, toward: i.toward.filter((x) => !x.goal).map((x) => k(x.key)), goals: i.toward.filter((x) => x.goal && x.team).map((x) => k(x.key)), boxes: i.boxes.flatMap((d) => (docKey.has(d) ? [docKey.get(d)!] : [])), decisions: i.records.flatMap((r) => (recKey.has(r) ? [recKey.get(r)!] : [])) },
    });
  }

  // Each goal as a goal (VAN-3160); a thing a space's catalog connector names is the catalog's own id.
  const readers = new Map((await db.query<{ ws: string; slug: string }>("select workspace_id as ws, slug from sources where org_id = $1 and connector = 'orrery'", [orgId])).map((s) => [`${s.ws}/${s.slug}`, true]));
  const catalogId = (ws: string, named: string): string | undefined => {
    const at = named.indexOf(':');
    return at > 0 && readers.has(`${ws}/${named.slice(0, at)}`) ? named.slice(at + 1) : undefined;
  };
  out.push(...(await goalsOf(db, orgId, k, at, catalogId)));

  const delegations = await db.query<{ number: number; scope: string | null; kind_id: string | null; agent: string; granted_by: string; policy: string[]; ends: string; revoked: boolean; ended: boolean }>(
    `select d.number, d.scope, d.kind_id, coalesce(a.name, 'an agent') as agent, coalesce((select u.email from users u where u.id = d.granted_by), d.granted_by) as granted_by, d.policy, d.ends::text as ends, d.revoked_at is not null as revoked, d.ends < current_date as ended
       from standing_delegations d left join agents a on a.id = d.agent_id where d.org_id = $1 order by d.number`,
    [orgId],
  );
  for (const d of delegations) {
    out.push({
      blueprint: `${PREFIX}delegation`,
      key: k('delegation', d.number),
      title: `delegations/${d.number}: ${d.agent} over ${d.scope ? scopeName(d.scope) : 'a kind'}`,
      fields: kept({ scope: d.scope ? scopeName(d.scope) : null, agent: d.agent, granted_by: d.granted_by, policy: d.policy, ends: d.ends, state: d.revoked ? 'revoked' : d.ended ? 'ended' : 'in force', url: at('/settings/tokens#delegations') }),
      relations: { kind: d.kind_id ? (kindKey.get(d.kind_id) ?? null) : null },
    });
  }
  return out.map(withIds);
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
