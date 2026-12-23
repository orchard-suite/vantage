/**
 * What one organization's hub holds around its workspaces, as catalog
 * entities (ORC-1001): every run it tracks, wherever it ran, its teams, the
 * machines that listen for it, its tokens, saved queries, guest links,
 * bundles, status editions, mirrors, and the scopes it keeps itself. A row
 * carries counts, states, and links. It never carries content: no order's
 * words, no query's text, no status's words, and never a token's value.
 */
import type { Db } from '../db/db.ts';
import type { HandOut } from '../tracking/handout.ts';
import type { Seat } from '../tracking/wake-shape.ts';
import { runName } from '../tracking/runs.ts';
import { scopeName } from '../standards/model.ts';
import { eventKeys } from '../models/event-keys.ts';
import { keptSql, reachSql } from '../models/model.ts';
import { PREFIX } from './kinds.ts';
import { iso, kept, withIds, type Entity, type Row } from './inventory.ts';

/** What a push may name of people: a team's members travel only once the catalog keeps teams to them. */
export interface HubRowOptions {
  readonly members: boolean;
}

const day = (d: Date | null): string | null => (d ? new Date(d).toISOString().slice(0, 10) : null);

/** Every run, team, listening machine, token, saved query, guest link, bundle, status edition, mirror, and kept scope of one organization, in a stable order. */
export async function hubRowsOf(db: Db, orgId: string, hub: string, opts: HubRowOptions = { members: false }): Promise<Entity[]> {
  return [...(await runsOf(db, orgId, hub)), ...(await aroundOf(db, orgId, hub, opts))].map((r) => r.entity);
}

/** Who a person is, as a row names them: their email in lowercase. */
async function emails(db: Db, orgId: string): Promise<(id: string | null) => string | null> {
  const email = new Map((await db.query<{ id: string; email: string | null }>('select id, email from users where org_id = $1', [orgId])).map((u) => [u.id, u.email?.toLowerCase() ?? null]));
  return (id) => (id ? (email.get(id) ?? null) : null);
}

/**
 * Every run the hub tracks, wherever it ran, keyed by its id; given ids,
 * only those. A run names what it was handed only when it worked a team
 * workspace's items: a personal one's words never leave.
 */
export async function runsOf(db: Db, orgId: string, hub: string, ids?: readonly string[]): Promise<Row[]> {
  if (ids && !ids.length) return [];
  const org = (await db.query<{ slug: string }>('select slug from orgs where id = $1', [orgId]))[0]?.slug;
  if (!org) return [];
  const k = (...parts: (string | number)[]): string => [org, ...parts].join('/');
  const at = (path: string): string => `${hub}${path}`;
  const who = await emails(db, orgId);
  const only = ids ? [...ids] : undefined;
  // What a run spent is its newest report (VAN-3065): money at API prices, tokens, and the most context a turn read.
  const runs = await db.query<{ id: string; user_id: string | null; agent: string | null; handout: HandOut | null; seat: Seat | null; ended: string | null; ended_at: Date | null; started_at: Date; events: number; usd: string | null; tokens: string | null; peak: number | null }>(
    `select r.id, r.user_id, a.name as agent, r.handout, r.seat, r.ended, r.ended_at, r.started_at, r.events, s.usd, s.tokens, s.peak
       from runs r left join agents a on a.id = r.agent_id
       left join lateral (select x.usd, x.tokens, (select max(y.peak) from run_spend y where y.org_id = r.org_id and y.run = r.id) as peak from run_spend x where x.org_id = r.org_id and x.run = r.id order by x.at desc limit 1) s on true
      where r.org_id = $1${only ? ' and r.id = any($2::text[])' : ''} order by r.id`,
    only ? [orgId, only] : [orgId],
  );
  // The items a run worked are read from the events filed under its key, and the events no worker filed yet.
  const worked = new Map(
    (
      await db.query<{ run: string; items: string[] }>(
        `select r.run, array_agg(distinct i.key order by i.key) as items
           from (select substr(key, 5) as run, item_id from event_keys where org_id = $1 and ${only ? "key = any(array(select 'run:' || x from unnest($2::text[]) x))" : "key like 'run:%'"} and ${keptSql(eventKeys)}
                 union all select t.run, t.item_id from item_events t where t.org_id = $1 and t.position > ${reachSql(eventKeys)} and ${only ? 't.run = any($2::text[])' : 't.run is not null'}) r
           join items i on i.id = r.item_id join workspaces w on w.id = i.workspace_id
          where w.kind = 'team' and w.disabled_at is null
          group by r.run`,
        only ? [orgId, only] : [orgId],
      )
    ).map((r) => [r.run, r.items]),
  );
  return runs.map((r) => {
    const items = worked.get(r.id) ?? [];
    const entity: Entity = {
      blueprint: `${PREFIX}run`,
      key: k('run', r.id),
      title: runName(r.id, items.length ? r.handout : null, r.agent),
      fields: kept({ person: who(r.user_id), agent: r.agent, handed: items.length && r.handout ? runName(r.id, r.handout, r.agent) : null, machine: r.seat?.machine, app: r.seat?.app, state: r.ended ? 'ended' : 'live', ended: r.ended, events: r.events, cost_usd: r.usd === null ? null : Number(r.usd), tokens: r.tokens === null ? null : Number(r.tokens), peak: r.peak, started_at: iso(r.started_at), ended_at: iso(r.ended_at), url: at(`/runs/${encodeURIComponent(r.id)}`) }),
      relations: { items: items.map((key) => k(key)) },
    };
    return { ref: r.id, entity: withIds(entity) };
  });
}

/** Every team, listening machine, token, saved query, guest link, bundle, status edition, mirror, and kept scope. */
export async function aroundOf(db: Db, orgId: string, hub: string, opts: HubRowOptions = { members: false }): Promise<Row[]> {
  const org = (await db.query<{ slug: string }>('select slug from orgs where id = $1', [orgId]))[0]?.slug;
  if (!org) return [];
  const k = (...parts: (string | number)[]): string => [org, ...parts].join('/');
  const at = (path: string): string => `${hub}${path}`;
  const out: Entity[] = [];
  const who = await emails(db, orgId);
  const wsKey = new Map((await db.query<{ id: string; slug: string }>("select id, slug from workspaces where org_id = $1 and kind = 'team' and disabled_at is null", [orgId])).map((w) => [w.id, k(w.slug)]));

  const teams = await db.query<{ id: string; slug: string; name: string; external_group: string | null; members: string[] }>(
    `select t.id, t.slug, t.name, t.external_group,
            coalesce((select array_agg(lower(u.email) order by lower(u.email)) from team_members m join users u on u.id = m.user_id where m.team_id = t.id and u.disabled_at is null and u.email like '%@%'), '{}') as members
       from teams t where t.org_id = $1 order by t.slug`,
    [orgId],
  );
  for (const t of teams) out.push({ blueprint: `${PREFIX}team`, key: k('team', t.slug), title: t.name, fields: kept({ slug: t.slug, group: t.external_group, members: opts.members ? t.members : null, size: t.members.length, url: at('/admin/people') }), relations: {} });

  const listeners = await db.query<{ user_id: string; machine: string; apps: string[] | null; started_at: Date; seen_at: Date | null }>('select user_id, machine, apps, started_at, seen_at from listeners where org_id = $1 order by user_id, machine', [orgId]);
  for (const l of listeners) out.push({ blueprint: `${PREFIX}listener`, key: k('listener', l.user_id, l.machine), title: l.machine, fields: kept({ person: who(l.user_id), machine: l.machine, apps: Array.isArray(l.apps) ? [...l.apps].sort() : null, started_at: iso(l.started_at), seen_day: day(l.seen_at), url: at('/settings/tokens') }), relations: {} });

  const tokens = await db.query<{ id: string; user_id: string | null; name: string | null; kind: string; agent: string | null; expires_at: Date | null; last_used_at: Date | null; created_at: Date }>(
    'select t.id, t.user_id, t.name, t.kind, a.name as agent, t.expires_at, t.last_used_at, t.created_at from tokens t left join agents a on a.id = t.agent_id where t.org_id = $1 and t.revoked_at is null and (t.expires_at is null or t.expires_at > now()) order by t.id',
    [orgId],
  );
  for (const t of tokens) out.push({ blueprint: `${PREFIX}token`, key: k('token', t.id), title: t.name ?? `${t.kind} token`, fields: kept({ person: who(t.user_id), kind: t.kind, agent: t.agent, expires_at: iso(t.expires_at), used_day: day(t.last_used_at), created_at: iso(t.created_at), url: at('/settings/tokens') }), relations: {} });

  const queries = await db.query<{ id: string; slug: string; name: string; owner_id: string; workspace_id: string | null; updated_at: Date }>('select id, slug, name, owner_id, workspace_id, updated_at from saved_queries where org_id = $1 order by id', [orgId]);
  for (const q of queries) out.push({ blueprint: `${PREFIX}saved_query`, key: k('query', q.id), title: q.name, fields: kept({ person: who(q.owner_id), slug: q.slug, updated_at: iso(q.updated_at), url: at(`/queries/${encodeURIComponent(q.slug)}`) }), relations: { workspace: q.workspace_id ? (wsKey.get(q.workspace_id) ?? null) : null } });

  // A guest link to a team workspace's document only: a personal one's document is not in the catalog.
  const guests = await db.query<{ id: string; created_by: string; view_id: string; passcode: boolean; expires_at: Date | null; revoked: boolean; opens: number; created_at: Date; wslug: string; dslug: string; name: string }>(
    `select g.id, g.created_by, g.view_id, g.passcode_hash is not null as passcode, g.expires_at, g.revoked_at is not null as revoked, g.opens, g.created_at, w.slug as wslug, d.slug as dslug, d.name
       from guest_links g join documents d on d.id = g.document_id join workspaces w on w.id = d.workspace_id
      where g.org_id = $1 and w.kind = 'team' and w.disabled_at is null order by g.id`,
    [orgId],
  );
  for (const g of guests) {
    const state = g.revoked ? 'revoked' : g.expires_at && new Date(g.expires_at) <= new Date() ? 'expired' : 'open';
    out.push({ blueprint: `${PREFIX}guest_link`, key: k('guest', g.id), title: `${g.name}: ${g.view_id}`, fields: kept({ person: who(g.created_by), view: g.view_id, passcode: g.passcode, state, expires_at: iso(g.expires_at), opens: g.opens, created_at: iso(g.created_at) }), relations: { document: k(g.wslug, g.dslug) } });
  }

  const teamSlug = new Map(teams.map((t) => [t.id, t.slug]));
  const steward = (s: { kind: string; id: string }): string | null => (s.kind === 'user' ? who(s.id) : s.kind === 'team' && teamSlug.has(s.id) ? `team:${teamSlug.get(s.id)!}` : null);
  const bundles = await db.query<{ slug: string; name: string; stewards: { kind: string; id: string }[] | null; listed: boolean; updated_at: Date; things: number; workspaces: string[] }>(
    `select b.slug, b.name, b.stewards, b.listed, b.updated_at,
            (select count(*)::int from bundle_members m where m.bundle_id = b.id) as things,
            coalesce((select array_agg(distinct m.workspace_id order by m.workspace_id) from bundle_members m where m.bundle_id = b.id and m.workspace_id is not null), '{}') as workspaces
       from bundles b where b.org_id = $1 order by b.slug`,
    [orgId],
  );
  for (const b of bundles) out.push({ blueprint: `${PREFIX}bundle`, key: k('bundle', b.slug), title: b.name, fields: kept({ slug: b.slug, stewards: (b.stewards ?? []).flatMap((x) => steward(x) ?? []), listed: b.listed, things: b.things, updated_at: iso(b.updated_at), url: at(`/bundles/${encodeURIComponent(b.slug)}`) }), relations: { workspaces: b.workspaces.flatMap((w) => (wsKey.has(w) ? [wsKey.get(w)!] : [])) } });

  const statuses = await db.query<{ scope: string; number: number; state: string; since: Date | null; until: Date | null; owner_id: string | null; published_at: Date | null }>('select scope, number, state, since, until, owner_id, published_at from status_editions where org_id = $1 order by scope, number', [orgId]);
  for (const s of statuses) {
    const name = scopeName(s.scope);
    out.push({ blueprint: `${PREFIX}status`, key: k('status', name, s.number), title: `${name} status ${s.number}`, fields: kept({ scope: name, number: s.number, state: s.state, since: iso(s.since), until: iso(s.until), owner: who(s.owner_id), published_at: iso(s.published_at), url: at(`/status/${encodeURIComponent(name)}`) }), relations: {} });
  }

  const mirrors = await db.query<{ workspace_id: string; tracker: string; site: string | null; project: string | null; live: boolean; started_by: string | null; started_at: Date | null; cut_at: Date | null }>('select workspace_id, tracker, site, project, live, started_by, started_at, cut_at from workspace_mirrors where org_id = $1 order by workspace_id', [orgId]);
  for (const m of mirrors) {
    const ws = wsKey.get(m.workspace_id);
    if (!ws) continue;
    out.push({ blueprint: `${PREFIX}mirror`, key: `${ws}/mirror`, title: `${m.tracker}${m.project ? ` ${m.project}` : ''}`, fields: kept({ tracker: m.tracker, site: m.site, project: m.project, state: m.cut_at ? 'cut over' : m.live ? 'live' : 'paused', started_by: who(m.started_by), started_at: iso(m.started_at), cut_at: iso(m.cut_at) }), relations: { workspace: ws } });
  }

  // A scope read from the catalog is the catalog's own; only one the hub keeps goes back.
  const scopes = await db.query<{ id: string; name: string; kind: string; parent: string | null; steward: string | null }>("select id, name, kind, parent, steward from scopes where org_id = $1 and origin = 'hub' order by id", [orgId]);
  for (const s of scopes) out.push({ blueprint: `${PREFIX}scope`, key: k('scope', s.id), title: s.name, fields: kept({ scope: s.id, kind: s.kind, parent: s.parent, steward: s.steward, url: at(`/program/${encodeURIComponent(scopeName(s.id))}`) }), relations: {} });

  return out.map((entity) => ({ ref: '', entity: withIds(entity) }));
}
