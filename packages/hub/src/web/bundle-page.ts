/**
 * Bundles in the Library (VAN-3049): one bundle's page, with what it holds
 * as its reader reads it, who stewards and reads it, its editions, and the
 * reader's acts (join, ask, follow, leave, download); and the Library's
 * strip of the bundles a person reads or may ask for. Every act posts to
 * the route the MCP tool's verb answers.
 */
import { DASHBOARDS, OVERVIEW, OVERVIEW_NAME } from '../dashboards/model.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { shownDocumentById } from '../access/narrowing.ts';
import { documentsIn } from '../bundles/contents.ts';
import { bundleBySlug, listedInLibrary, membersOf, readableBundles, stewards, type Audience, type BundleRow, type Person } from '../bundles/repo.ts';
import { calendarDay, dayOf } from '../day.ts';
import { sharedItems } from '../bundles/items.ts';
import { siteStates, type SiteState } from '../bundles/site-acts.ts';
import { holdsOf, type Hold } from '../publishing/site-holds.ts';
import type { BundleCard, BundleStanding } from '../bundles/cards.ts';
import type { BundleView } from '../bundles/view.ts';

export { bundleHref, type BundleCard, type BundleStanding } from '../bundles/cards.ts';

/** Where a person stands with a bundle. */
export interface BundleModel {
  readonly b: BundleRow;
  readonly standing: BundleStanding;
  readonly following: boolean;
  readonly stewards: readonly string[];
  readonly audience: readonly string[];
  /** What it holds that the reader reads, by address or item key; empty for one outside its audience. */
  readonly documents: readonly { readonly address: string; readonly name: string; readonly href: string }[];
  /** Members that are not documents: queries and the bundles it holds. */
  readonly others: readonly string[];
  readonly editions: readonly { readonly edition: number; readonly note: string; readonly at: Date }[];
  /** For a steward: who asked to read it. */
  readonly asked: readonly { readonly email: string; readonly note: string }[];
  /** For a steward: its public sites, their last sends, and what is held off them (VAN-3089). */
  readonly sites: readonly SiteState[];
  readonly holds: readonly Hold[];
}

async function mine(ctx: AppContext, p: Principal, bundleIds: readonly string[]): Promise<Map<string, Set<string>>> {
  const rows = await ctx.db.query<{ bundle_id: string; kind: string }>('select bundle_id, kind from bundle_people where user_id = $1 and bundle_id = any($2::text[])', [p.userId, [...bundleIds]]);
  const out = new Map<string, Set<string>>();
  for (const r of rows) out.set(r.bundle_id, (out.get(r.bundle_id) ?? new Set()).add(r.kind));
  return out;
}

function standingOf(b: BundleRow, p: Principal, reads: ReadonlySet<string>, kinds: ReadonlySet<string> | undefined): BundleStanding {
  if (stewards(b, p)) return 'steward';
  if (reads.has(b.id)) return kinds?.has('joined') ? 'joined' : 'reader';
  return kinds?.has('asked') ? 'asked' : 'outside';
}

/** The Library's bundles: those the person reads or stewards, and those the organization may browse. */
export async function libraryBundles(ctx: AppContext, p: Principal): Promise<BundleCard[]> {
  const reads = await readableBundles(ctx.db, p);
  const all = await ctx.db.query<BundleRow>('select * from bundles where org_id = $1 order by name', [p.orgId]);
  const shown = all.filter((b) => reads.has(b.id) || listedInLibrary(b) || stewards(b, p));
  const people = await mine(ctx, p, shown.map((b) => b.id));
  return shown.map((b) => ({ slug: b.slug, name: b.name, line: b.summary || b.description, standing: standingOf(b, p, reads, people.get(b.id)), public: b.audience.some((x) => x.kind === 'public') }));
}

/** One bundle as the person may see it; undefined when it is not there for them. */
export async function bundleModel(ctx: AppContext, p: Principal, slug: string): Promise<BundleModel | undefined> {
  const b = await bundleBySlug(ctx.db, p.orgId, slug);
  if (!b) return undefined;
  const reads = await readableBundles(ctx.db, p);
  const kinds = (await mine(ctx, p, [b.id])).get(b.id);
  const standing = standingOf(b, p, reads, kinds);
  if (standing === 'outside' && !listedInLibrary(b)) return undefined;
  const name = async (x: Person | Audience): Promise<string> => {
    if (x.kind === 'org') return 'Everyone in the organization';
    if (x.kind === 'public') return 'The public';
    if (x.kind === 'scope') return `Scope ${(await ctx.db.query<{ name: string }>('select name from scopes where id = $1', [x.id]))[0]?.name ?? x.id}`;
    if (x.kind === 'team') return `Team ${(await ctx.db.query<{ name: string }>('select name from teams where id = $1', [x.id]))[0]?.name ?? x.id}`;
    return (await ctx.db.query<{ email: string }>('select email from users where id = $1', [x.id]))[0]?.email ?? 'someone';
  };
  const open = standing !== 'outside' && standing !== 'asked';
  const documents: { address: string; name: string; href: string }[] = [];
  const others: string[] = [];
  if (open) {
    for (const d of await documentsIn(ctx.db, b.id)) {
      const doc = await shownDocumentById(ctx.db, p, d.id);
      if (doc) documents.push({ address: `${d.workspace}/${d.slug}`, name: doc.name, href: `/w/${encodeURIComponent(d.workspace)}/${encodeURIComponent(d.slug)}` });
    }
    for (const m of await membersOf(ctx.db, b.id)) {
      if (m.kind === 'query') {
        const shared = await sharedItems(ctx, { bundleId: b.id, query: m.target });
        for (const i of shared.items) documents.push({ address: i.key, name: i.title, href: `/w/${encodeURIComponent(i.workspace)}/work/${encodeURIComponent(i.key)}` });
        if (shared.total > shared.items.length) others.push(`${shared.total - shared.items.length} more items from ${m.target}`);
      }
      if (m.kind === 'dashboard') {
        // A dashboard it shares opens beside the reader's Today, named with its space (VAN-5079).
        const [d] = await ctx.db.query<{ space: string; slug: string; name: string | null }>('select w.name as space, w.slug, d.name from workspaces w left join dashboards d on d.workspace_id = w.id and d.slug = $2 where w.id = $1', [m.workspace_id, m.target]);
        if (d && (d.name ?? m.target === OVERVIEW)) documents.push({ address: `${d.slug}/${DASHBOARDS}/${m.target}`, name: `${d.name ?? OVERVIEW_NAME}, ${d.space}`, href: `/dashboard/${encodeURIComponent(d.slug)}/${encodeURIComponent(m.target)}` });
      }
      if (m.kind === 'bundle') others.push(`Bundle ${(await ctx.db.query<{ name: string }>('select name from bundles where id = $1', [m.target]))[0]?.name ?? m.target}`);
    }
  }
  const editions = open ? (await ctx.db.query<{ edition: number; note: string; published_at: Date }>('select edition, note, published_at from bundle_editions where bundle_id = $1 order by edition desc limit 10', [b.id])).map((e) => ({ edition: e.edition, note: e.note, at: e.published_at })) : [];
  const asked = standing === 'steward' ? await ctx.db.query<{ email: string; note: string }>("select u.email, bp.note from bundle_people bp join users u on u.id = bp.user_id where bp.bundle_id = $1 and bp.kind = 'asked' order by bp.at", [b.id]) : [];
  return {
    b,
    standing,
    following: kinds?.has('subscribed') ?? false,
    stewards: await Promise.all(b.stewards.map(name)),
    audience: await Promise.all(b.audience.map(name)),
    documents,
    others,
    editions,
    asked,
    sites: standing === 'steward' ? await siteStates(ctx, b.id, 5) : [],
    holds: standing === 'steward' ? await holdsOf(ctx.db, b.id) : [],
  };
}


/** The page's view of a bundle: dates as calendar days, and each site's sends with the ones it may go back to. */
export function bundleView(m: BundleModel): BundleView {
  const b = m.b;
  return {
    slug: b.slug,
    name: b.name,
    description: b.description,
    summary: b.summary,
    standing: m.standing,
    following: m.following,
    stewards: m.stewards,
    audience: m.audience,
    documents: m.documents,
    others: m.others,
    editions: m.editions.map((e) => ({ edition: e.edition, note: e.note, day: calendarDay(dayOf(e.at)) })),
    asked: m.asked.map((a) => ({ email: a.email, note: a.note })),
    sites: m.sites.map((s) => ({
      id: s.pub.id,
      url: s.pub.site?.url ?? '',
      name: s.pub.name,
      dark: s.dark,
      sends: s.sends.map((x, i) => ({ id: x.id, day: calendarDay(dayOf(x.created_at)), act: x.act, ...(x.recipe ? { documents: x.recipe.documents.length } : {}), back: i > 0 && Boolean(x.recipe) })),
      ...(s.pub.last_run?.status === 'failed' ? { failed: s.pub.last_run.error ?? 'see what it tried' } : {}),
    })),
    holds: m.holds.map((h) => h.address),
  };
}

export const BUNDLE_CSS = `
.lbund .lstar-h>svg{color:var(--muted);fill:none}
.bundlepage{display:flex;flex-direction:column;gap:20px;min-width:0}
.bd-body{display:grid;grid-template-columns:minmax(0,1fr) 260px;gap:28px;align-items:start}
@container main (max-width: 760px){.bd-body{grid-template-columns:minmax(0,1fr)}}
.bd-main,.bd-side{display:flex;flex-direction:column;gap:20px;min-width:0}
.bundlepage h2{margin:0 0 8px;font:590 var(--fs-s)/1.3 var(--font);color:var(--ink)}
.bundlepage p{margin:0 0 8px}
.bd-for{color:var(--muted);font-size:var(--fs-s)}
.bd-side ul,.bd-others{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;font-size:var(--fs-s)}
.bd-side li span{color:var(--muted)}
.bd-others{margin-top:10px;color:var(--muted)}
.bundlepage h3{margin:14px 0 6px;font:590 var(--fs-s)/1.3 var(--font);color:var(--muted)}
.bd-sites,.bd-sends{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;font-size:var(--fs-s)}
.bd-site{border:1px solid var(--line);border-radius:var(--r-m);padding:10px 12px}
.bd-site-h{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.bd-site-acts{margin-left:auto}
.bd-sends{margin-top:8px}
.bd-sends li{display:flex;align-items:center;justify-content:space-between;gap:8px}
.bd-sends li span{color:var(--muted)}
`;
