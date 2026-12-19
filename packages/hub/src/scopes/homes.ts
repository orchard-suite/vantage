/**
 * A department's home (VAN-3093). The tree names the kinds that get one
 * (`homes:`); an admin binds a workspace the scope owns, or the hub makes
 * one for a scope that has none. A home has a front page every signed-in
 * person reads: the scope's domain lines, its people, its programs, and
 * the names of its workspaces, and nothing else. Its work, documents, and
 * house lines keep the workspace's own level and grants.
 */
import { slug as slugOf } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Surface } from '../audit.ts';
import { accessibleWorkspaces, workspaceBySlug } from '../authz.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { createTeamWorkspace } from '../workspace-create.ts';
import { whoOf } from '../decisions/write.ts';
import { latestEditions } from '../standards/repo.ts';
import type { DomainPin } from '../standards/model.ts';
import { listScopes, setWorkspaceScope, type Scope } from './repo.ts';
import { scopeSetting } from './setting.ts';
import { syncAccess } from './access.ts';
import { changeGovernance, type GovernanceAnswer } from './governance-write.ts';
import { can } from '../roles.ts';
import { scopeNow } from './now.ts';

/** A scope and every scope below it. */
export function subtree(tree: readonly Scope[], id: string): Scope[] {
  const out: Scope[] = [];
  const walk = (at: string): void => {
    for (const s of tree) if (s.id === at && !out.includes(s)) out.push(s);
    for (const s of tree) if (s.parent === at && !out.includes(s)) walk(s.id);
  };
  walk(id);
  return out;
}

/** Makes a team workspace for a scope that has no home, owned by that scope, and binds it as the home; an admin's. */
export async function makeHome(ctx: AppContext, p: Principal, scope: string, surface: Surface): Promise<GovernanceAnswer & { readonly workspace: string }> {
  if (!can(p, 'organization', 'act')) throw forbidden('only whoever acts in the Organization room makes a home space');
  const setting = await scopeSetting(ctx.db, p.orgId);
  const s = (await listScopes(ctx.db, p.orgId, setting.source)).find((x) => x.id === scope);
  if (!s) throw new HttpError(404, `no scope ${scope}; vantage_outline scopes lists them`);
  if (s.home !== undefined) throw badRequest(`${scope} has its home in space ${s.home} already`);
  if (!(setting.homes ?? []).includes(s.kind)) throw badRequest(`scope ${scope} is a ${s.kind}, and the tree gives a home to ${setting.homes?.join(', ') || 'no kind'} (homes: in scopes)`);
  let slug = slugOf(s.name);
  for (let i = 2; await workspaceBySlug(ctx.db, p.orgId, slug); i++) slug = `${slugOf(s.name)}-${i}`;
  const ws = await createTeamWorkspace(ctx, p, whoOf(p), { name: s.name, slug });
  await setWorkspaceScope(ctx.db, p.orgId, ws.id, scope);
  await syncAccess(ctx, p.orgId);
  return { ...(await changeGovernance(ctx, p, [{ what: 'home', scope, workspace: ws.slug }], surface)), workspace: ws.slug };
}

export interface FrontLine {
  readonly ref: string;
  readonly title: string;
  readonly line: string;
  readonly binding: string;
}

/** What a home's front page shows every signed-in person, and nothing more. */
export interface FrontPage {
  readonly scope: { readonly id: string; readonly name: string; readonly kind: string; readonly steward?: string };
  readonly home: { readonly slug: string; readonly name: string; readonly opens: boolean };
  /** The domains the scope holds, each with its lines. */
  readonly domains: readonly { readonly pin: DomainPin; readonly lines: readonly FrontLine[] }[];
  readonly people: readonly string[];
  readonly programs: readonly string[];
  readonly workspaces: readonly string[];
}

export async function frontPage(ctx: AppContext, p: Principal, asked: string): Promise<FrontPage> {
  const scope = await scopeNow(ctx.dbRead, p.orgId, asked);
  const setting = await scopeSetting(ctx.dbRead, p.orgId);
  const tree = await listScopes(ctx.dbRead, p.orgId, setting.source);
  const s = tree.find((x) => x.id === scope);
  if (!s?.home) throw new HttpError(404, `${scope} has no home; an admin binds one on the Governance screen`);
  const below = subtree(tree, scope);
  const ids = below.map((x) => x.id);
  const spaces = await ctx.dbRead.query<{ slug: string; name: string; scope: string }>("select slug, name, scope from workspaces where org_id = $1 and kind = 'team' and disabled_at is null and scope = any($2::text[]) order by name", [p.orgId, ids]);
  const home = spaces.find((w) => w.slug === s.home);
  const opens = home !== undefined && (await accessibleWorkspaces(ctx.dbRead, p)).some((w) => w.slug === home.slug);
  // The domains it holds: each topic a scope hands to it, or to a workspace it owns, with that topic's lines as the handing scope's edition carries them.
  const { published } = await latestEditions(ctx.dbRead, p.orgId);
  const slugs = new Set(spaces.map((w) => w.slug));
  const domains = tree.flatMap((h) =>
    Object.entries(h.topics)
      .filter(([, g]) => g.owner === scope || (g.workspace !== undefined && slugs.has(g.workspace)))
      .map(([topic]) => {
        const e = published.get(h.id);
        const pin = e?.body.domains?.find((d) => d.topic === topic && d.scope === h.id) ?? { topic, scope: h.id };
        const lines = (e?.body.lines ?? []).filter((l) => l.topic === topic && l.from === h.id && !l.path.length).map((l) => ({ ref: l.ref, title: l.title, line: l.position.line, binding: l.position.binding }));
        return { pin, lines };
      }),
  );
  const groups = [...new Set(below.flatMap((x) => x.groups ?? []))];
  const people = groups.length
    ? (await ctx.dbRead.query<{ name: string }>("select distinct coalesce(u.display_name, u.email, u.subject) as name from users u join team_members m on m.user_id = u.id join teams t on t.id = m.team_id where t.org_id = $1 and t.external_group = any($2::text[]) and u.disabled_at is null order by 1 limit 500", [p.orgId, groups])).map((r) => r.name)
    : [];
  const programKinds = new Set(setting.access?.programs ?? []);
  const served = new Set(below.flatMap((x) => x.serves ?? []));
  const programs = tree.filter((x) => (programKinds.has(x.kind) && ids.includes(x.id) && x.id !== scope) || served.has(x.id)).map((x) => x.name);
  return {
    scope: { id: s.id, name: s.name, kind: s.kind, ...(s.steward ? { steward: s.steward } : {}) },
    home: { slug: s.home, name: home?.name ?? s.home, opens },
    domains,
    people: [...new Set([...(s.steward ? [s.steward] : []), ...people])],
    programs,
    workspaces: spaces.map((w) => w.name),
  };
}
