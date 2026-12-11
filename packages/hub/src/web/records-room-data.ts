/**
 * What the Records and standards room reads (VAN-5048 point 7): who rules
 * each registry and the proposals waiting, the open insights across the
 * organization, each scope's standard editions and exceptions, and every
 * kind of work beside the kind it builds on. An admin or an org reader
 * reads it all; a steward reads only what the scopes they lead hold.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { governanceView } from '../scopes/governance-write.ts';
import { access, type DeputyRow } from '../governance/access.ts';
import { governance, type Governance } from '../governance/model.ts';
import { latestEditions } from '../standards/repo.ts';
import { listExceptions, type ExceptionRow } from '../standards/exceptions.ts';
import { PAIR, scopeName, type Edition } from '../standards/model.ts';
import { kindsIn, type KindRow } from '../tracking/kinds.ts';
import { inService } from '../in-service.ts';
import { selfOf } from '../api/flow.ts';
import { placedByIds, refOf } from '../decisions/repo.ts';
import { can } from '../roles.ts';

/** One open insight, as the room lists it. */
export interface InsightFact {
  readonly key: string;
  readonly title: string;
  readonly severity: string | null;
  readonly detector: string | null;
  readonly raised: Date;
  readonly slug: string;
  readonly space: string;
  /** Its owner's address (`team:<slug>` for a team), or null when nobody owns it. */
  readonly owner: string | null;
  /** The reader owns it, alone or through a team: the one who may dismiss it. */
  readonly mine: boolean;
}

/** A space the room reads, with the scopes it serves. */
export interface RecordsSpace {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly scopes: readonly string[];
  readonly selfApprove: boolean;
}

export interface RecordsFacts {
  readonly admin: boolean;
  /** The scopes the reader leads, by name, when the room is narrowed to them; empty for an admin or an org reader. */
  readonly narrowed: readonly string[];
  /** Every scope's name, by id. */
  readonly scopeNames: ReadonlyMap<string, string>;
  readonly governance: Governance;
  readonly deputies: readonly DeputyRow[];
  readonly spaces: readonly RecordsSpace[];
  readonly insights: readonly InsightFact[];
  /** Open insights past the ones listed. */
  readonly moreInsights: number;
  readonly published: ReadonlyMap<string, Edition>;
  readonly next: ReadonlyMap<string, Edition>;
  readonly exceptions: readonly ExceptionRow[];
  /** Each exception's line as its record's key, by the record's id. */
  readonly lineRefs: ReadonlyMap<string, string>;
  /** Who published each edition, by the id its actor names, as people read them. */
  readonly people: ReadonlyMap<string, string>;
  readonly kinds: readonly KindRow[];
}

/** The most insights the room lists. */
const INSIGHTS = 200;
const SEVERITY = "case i.labels ->> 'severity' when 'high' then 0 when 'medium' then 1 when 'low' then 2 else 3 end";
const ROOT = "coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'insight'";

async function insightsOf(db: Db, p: Principal, scopes: readonly string[] | null): Promise<{ rows: InsightFact[]; total: number }> {
  const where = `i.org_id = $1 and ${ROOT} and i.class = 'not-started' and ${inService('i.workspace_id')} and ($2::text[] is null or coalesce(i.scope, w.scope) = any($2::text[]) or w.program = any($2::text[]))`;
  const from = 'from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id';
  const params = [p.orgId, scopes];
  const [count, rows] = await Promise.all([
    db.query<{ n: number }>(`select count(*)::int as n ${from} where ${where}`, params),
    db.query<{ key: string; title: string; severity: string | null; detector: string | null; created_at: Date; slug: string; space: string; owner_kind: 'user' | 'team' | null; owner_id: string | null; owner: string | null }>(
      `select i.key, i.title, i.labels ->> 'severity' as severity, i.labels ->> 'detector' as detector, i.created_at, w.slug, w.name as space, i.owner_kind, i.owner_id,
              case i.owner_kind when 'user' then (select coalesce(lower(u.email), u.display_name) from users u where u.id = i.owner_id) when 'team' then (select 'team:' || t.slug from teams t where t.id = i.owner_id) end as owner
         ${from} where ${where} order by ${SEVERITY}, i.created_at, i.key limit ${INSIGHTS}`,
      params,
    ),
  ]);
  const mine = (kind: string | null, id: string | null): boolean => (kind === 'user' && id === p.userId) || (kind === 'team' && id !== null && p.teamIds.includes(id));
  return {
    total: Number(count[0]?.n ?? 0),
    rows: rows.map((r) => ({ key: r.key, title: r.title, severity: r.severity, detector: r.detector, raised: new Date(r.created_at), slug: r.slug, space: r.space, owner: r.owner, mine: mine(r.owner_kind, r.owner_id) })),
  };
}

/** An edition's or an exception's scope key, read as the scopes it names: the estate, a scope, or an owner and its program. */
const keyScopes = (key: string): string[] => key.split(PAIR).map(scopeName);

/** Governance narrowed to the spaces and scopes a steward leads: no estate or kind layer, policy history, or standard's settings. */
function narrowGovernance(g: Governance, slugs: ReadonlySet<string>, scopes: ReadonlySet<string>): Governance {
  const at = (href: string): string | undefined => /\/(?:settings\/spaces|w)\/([^/?#]+)/.exec(href)?.[1];
  return {
    ...g,
    layers: g.layers.filter((l) => (l.kind === 'scope' && scopes.has(l.key)) || (l.kind === 'workspace' && slugs.has(l.key))),
    workspaces: g.workspaces.filter((w) => slugs.has(w.slug)),
    waiting: g.waiting.filter((w) => slugs.has(w.workspace)),
    changes: [],
    findings: g.findings.filter((f) => {
      const s = at(f.href);
      return s !== undefined && slugs.has(decodeURIComponent(s));
    }),
  };
}

/** The people an actor names (`<id>` or `<id> via token <token>`), by id, as their address or name. */
async function peopleOf(db: Db, orgId: string, actors: readonly (string | null)[]): Promise<Map<string, string>> {
  const ids = [...new Set(actors.filter((a): a is string => !!a).map((a) => a.split(' ')[0]!))];
  if (!ids.length) return new Map();
  const rows = await db.query<{ id: string; label: string }>('select id, coalesce(lower(email), display_name, subject) as label from users where org_id = $1 and id = any($2::text[])', [orgId, ids]);
  return new Map(rows.map((r) => [r.id, r.label]));
}

export async function recordsFacts(ctx: AppContext, p: Principal): Promise<RecordsFacts> {
  const view = await governanceView(ctx, p);
  const db = ctx.dbRead;
  const all = can(p, 'records', 'read') || p.reader === true;
  const visible = new Set(all ? view.scopes.map((s) => s.id) : view.leads);
  const rows = await db.query<{ id: string; slug: string; name: string; scope: string | null; program: string | null; settings: unknown }>(
    "select id, slug, name, scope, program, settings from workspaces where org_id = $1 and kind = 'team' and disabled_at is null order by name",
    [p.orgId],
  );
  const spaces = rows
    .map((s) => ({ id: s.id, slug: s.slug, name: s.name, scopes: [s.scope, s.program].filter((x): x is string => !!x), selfApprove: selfOf(s.settings) }))
    .filter((s) => all || s.scopes.some((x) => visible.has(x)));
  const [g, a, found, editions, exceptions, kinds] = await Promise.all([
    governance(db, p.orgId),
    access(db, p.orgId),
    insightsOf(db, p, all ? null : [...visible]),
    latestEditions(db, p.orgId),
    listExceptions(db, p.orgId),
    kindsIn(db, p.orgId, spaces.map((s) => s.id)),
  ]);
  const seen = (key: string): boolean => all || keyScopes(key).some((x) => visible.has(x));
  const keep = (m: ReadonlyMap<string, Edition>): Map<string, Edition> => new Map([...m].filter(([k]) => seen(k)));
  const published = keep(editions.published);
  const shown = exceptions.filter((e) => seen(e.scope));
  const [lines, people] = await Promise.all([placedByIds(db, p.orgId, [...new Set(shown.map((e) => e.line))]), peopleOf(db, p.orgId, [...published.values()].map((e) => e.publishedBy))]);
  const slugs = new Set(spaces.map((s) => s.slug));
  const names = new Map(view.scopes.map((s) => [s.id, s.name]));
  return {
    admin: can(p, 'records', 'act'),
    narrowed: all ? [] : view.leads.map((id) => names.get(id) ?? id),
    scopeNames: names,
    governance: all ? g : narrowGovernance(g, slugs, visible),
    deputies: all ? a.deputies : [],
    spaces,
    insights: found.rows,
    moreInsights: Math.max(0, found.total - found.rows.length),
    published,
    next: keep(editions.next),
    exceptions: shown,
    lineRefs: new Map(lines.map((r) => [r.id, refOf(r)])),
    people,
    kinds,
  };
}
