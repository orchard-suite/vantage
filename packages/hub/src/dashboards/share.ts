/**
 * Who reads a space's dashboard from outside the space (VAN-5079): its
 * owner names people, teams, a scope, or everyone, and the hub keeps them
 * as the audience of the dashboard's own bundle, which holds the
 * dashboard. The bundle is the one door VAN-2012 widens a thing through,
 * so its reader opens that dashboard and nothing else of the space, and
 * the Library lists it like any other.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, forbidden } from '../http.ts';
import { addMembers, bundleBySlug, resolveMember, saveBundle, stewards, type Audience, type BundleRow } from '../bundles/repo.ts';
import { audienceOf } from '../bundles/verb.ts';
import { DASHBOARDS } from './model.ts';
import { mayChangeDashboards, openDashboard } from './write.ts';

/** One reader the dashboard is shared with: its key, which takes it off again, and its name. */
export interface ShareReader {
  readonly key: string;
  readonly name: string;
}

export interface DashboardShare {
  /** The bundle that shares it, once it does. */
  readonly bundle?: { readonly slug: string; readonly name: string; readonly href: string };
  readonly readers: readonly ShareReader[];
}

/** The dashboard's own bundle's slug. */
const bundleSlug = (workspace: string, slug: string): string => `dashboard-${workspace}-${slug}`.slice(0, 63).replace(/-+$/, '');

const keyOf = (a: Audience): string => (a.kind === 'org' || a.kind === 'public' ? a.kind : `${a.kind}:${a.id}`);

async function readerName(ctx: AppContext, a: Audience): Promise<string> {
  if (a.kind === 'org') return 'Everyone in the organization';
  if (a.kind === 'public') return 'Anyone signed in';
  if (a.kind === 'scope') return (await ctx.db.query<{ name: string }>('select name from scopes where id = $1', [a.id]))[0]?.name ?? a.id;
  if (a.kind === 'team') return (await ctx.db.query<{ name: string }>('select name from teams where id = $1', [a.id]))[0]?.name ?? a.id;
  return (await ctx.db.query<{ email: string }>('select email from users where id = $1', [a.id]))[0]?.email ?? 'someone';
}

async function shareOf(ctx: AppContext, b: BundleRow | undefined): Promise<DashboardShare> {
  if (!b) return { readers: [] };
  return { bundle: { slug: b.slug, name: b.name, href: `/bundles/${encodeURIComponent(b.slug)}` }, readers: await Promise.all(b.audience.map(async (a) => ({ key: keyOf(a), name: await readerName(ctx, a) }))) };
}

/** The dashboard's owner, and its own bundle when it has one. */
async function owned(ctx: AppContext, p: Principal, workspace: string, slug: string) {
  const o = await openDashboard(ctx, p, workspace, slug);
  if (!mayChangeDashboards(p, o.ws) || o.ws.kind === 'personal') throw forbidden(`only the owner of a space shares its dashboards outside it; ${o.row.name} is not one you own`);
  const b = await bundleBySlug(ctx.db, p.orgId, bundleSlug(o.ws.slug, o.row.slug));
  if (b && !stewards(b, p)) throw forbidden(`the bundle ${b.slug} that shares it is stewarded by someone else; ask them`);
  return { ...o, b };
}

/** Who reads the dashboard from outside its space. */
export async function dashboardShare(ctx: AppContext, p: Principal, workspace: string, slug: string): Promise<DashboardShare> {
  return shareOf(ctx, (await owned(ctx, p, workspace, slug)).b);
}

/**
 * Adds readers by name (an email, `team:<slug>`, `scope:<id>`, or `org`)
 * and takes readers off by key, at once. The first reader makes the
 * dashboard's bundle; the last one gone leaves it holding the dashboard
 * for no one.
 */
export async function shareDashboard(ctx: AppContext, p: Principal, workspace: string, slug: string, change: { readonly add?: readonly string[] | undefined; readonly remove?: readonly string[] | undefined }): Promise<DashboardShare> {
  const { ws, row, b } = await owned(ctx, p, workspace, slug);
  if (change.add?.some((n) => n.trim() === 'public')) throw badRequest('a dashboard is shared with people who sign in: an email, team:<slug>, scope:<id>, or org');
  const added = change.add?.length ? await audienceOf(ctx, p, change.add) : [];
  const gone = new Set(change.remove ?? []);
  const seen = new Set<string>();
  const audience = [...(b?.audience ?? []), ...added].filter((a) => !gone.has(keyOf(a)) && !seen.has(keyOf(a)) && Boolean(seen.add(keyOf(a))));
  const name = `${row.name}, ${ws.name}`;
  const saved = await saveBundle(ctx, p, b, { slug: bundleSlug(ws.slug, row.slug), name, description: b?.description || `The dashboard ${row.name} of ${ws.name}, shared with people outside the space.`, summary: b?.summary || `Shares the dashboard ${ws.slug}/${DASHBOARDS}/${row.slug}.`, stewards: b?.stewards ?? [], audience, listed: b?.listed ?? false });
  if (!b) await addMembers(ctx, p, saved, [await resolveMember(ctx, p, { address: `${ws.slug}/${DASHBOARDS}/${row.slug}` })]);
  ctx.log.info('dashboard.shared', { workspace: ws.slug, slug: row.slug, readers: audience.length, by: p.userId });
  return shareOf(ctx, saved);
}
