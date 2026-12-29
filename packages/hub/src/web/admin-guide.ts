/**
 * Admin's page on the organization's own part of the guide: each agent and
 * tool people have, whether its page is right, and the document its pages
 * are in. Until a document is named, it offers the guides the admin may
 * open.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces, RESTRICTED } from '../authz.ts';
import { maybe } from '../db/db.ts';
import { timeZone } from '../day.ts';
import { headVersion } from '../documents/repo.ts';
import { shownDocument } from '../access/narrowing.ts';
import { can } from '../roles.ts';
import { healthOf } from '../guide/coverage.ts';
import { guideHref, ORG_HREF } from '../guide/book.ts';
import { documentGuide } from '../guide/of.ts';
import { orgGuide, orgGuideAt, orgGuideKey, pageAbout } from '../guide/org.ts';
import { shippedGuide } from '../guide/shipped.ts';
import { isAgent, orgSubjects } from '../guide/subjects.ts';
import { itemUrl } from './work-views.ts';
import { signOf, type OrgMark } from './guide-org.ts';

export interface AdminGuideRow {
  /** What a press sends: the page, or `feature:<id>` for one that has none. */
  readonly page: string;
  readonly title: string;
  readonly href?: string;
  readonly says: string;
  /** No page explains it; else its page may be out of date. */
  readonly none?: true;
  /** Nobody has it any more, so its page goes. */
  readonly gone?: true;
  readonly draft?: string;
}

export interface AdminGuideModel {
  readonly mark: OrgMark;
  /** The named document; none until an admin names one. */
  readonly guide?: { readonly address: string; readonly space: { readonly name: string; readonly slug: string; readonly href?: string } };
  readonly counts: { readonly all: number; readonly right: number; readonly maybe: number; readonly none: number };
  readonly rows: readonly AdminGuideRow[];
  /** Notes on pages Vantage's guide no longer has, which nobody sees. */
  readonly lost: readonly string[];
  /** Guides the admin may name, by address. */
  readonly choices: readonly { readonly address: string; readonly name: string; readonly space: string }[];
  /** The admin may name the guide. */
  readonly act: boolean;
  /** The admin writes in the guide's space, so a press here may have a page written. */
  readonly write: boolean;
}

const day = (iso: string): string => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: timeZone() }).format(new Date(iso));

/** Every guide in a space the admin may open that everyone may read. */
async function guidesOpen(ctx: AppContext, p: Principal, but: string | undefined): Promise<AdminGuideModel['choices']> {
  const spaces = new Map((await accessibleWorkspaces(ctx.dbRead, p)).filter((w) => w.level !== RESTRICTED && !w.disabled_at && w.kind === 'team').map((w) => [w.id, w]));
  const rows = await ctx.dbRead.query<{ id: string; slug: string; workspace_id: string }>("select id, slug, workspace_id from documents where workspace_id = any($1::text[]) and form = 'guide' order by name limit 50", [[...spaces.keys()]]);
  const shown = await Promise.all(rows.filter((r) => r.id !== but).map((r) => shownDocument(ctx.dbRead, p, r.workspace_id, r.slug)));
  return shown.flatMap((d) => (d ? [{ address: `${spaces.get(d.workspace_id)!.slug}/${d.slug}`, name: d.name, space: spaces.get(d.workspace_id)!.name }] : []));
}

export async function adminGuide(ctx: AppContext, p: Principal): Promise<AdminGuideModel> {
  const [at, features, org, named] = await Promise.all([orgGuideAt(ctx.dbRead, p.orgId), orgSubjects(ctx, p.orgId), maybe<{ name: string }>(ctx.dbRead, 'select name from orgs where id = $1', [p.orgId]), orgGuideKey(ctx.dbRead, p.orgId)]);
  const head = at ? await headVersion(ctx.dbRead, at.doc) : undefined;
  const book = at && head ? await documentGuide(ctx, at.space.slug, at.doc, head) : undefined;
  const act = can(p, 'organization', 'act');
  const [mark, choices] = await Promise.all([signOf(ctx, p.orgId, at?.space.slug, book?.guide.style, org?.name ?? ''), act ? guidesOpen(ctx, p, at && named) : []]);
  if (!at || !book) return { mark, counts: { all: features.length, right: 0, maybe: 0, none: features.length }, rows: [], lost: [], choices, act, write: false };
  const [health, own, open] = await Promise.all([healthOf(ctx, p, book, features, timeZone()), orgGuide(ctx, p), accessibleWorkspaces(ctx.dbRead, p)]);
  const space = open.find((w) => w.id === at.space.id);
  const draft = (key: string | undefined): { draft?: string } => (key ? { draft: itemUrl(at.space.slug, key) } : {});
  const behind = new Set(health.maybe.map((x) => x.page));
  const covered = features.flatMap((f) => pageAbout(book, f.id) ?? []);
  // A page about an agent this admin was not given is not in their own guide; they read it where it is written.
  const href = (page: string): { href?: string } => (own?.book.pages.has(page) ? { href: guideHref({ key: book.key, href: ORG_HREF }, page) } : space ? { href: `/w/${encodeURIComponent(space.slug)}/${encodeURIComponent(at.doc.slug)}?view=${encodeURIComponent(page)}` } : {});
  return {
    mark,
    guide: { address: book.address, space: { name: at.space.name, slug: at.space.slug, ...(space ? { href: `/w/${encodeURIComponent(at.space.slug)}` } : {}) } },
    counts: { all: features.length, right: covered.filter((x) => !behind.has(x.id)).length, maybe: covered.filter((x) => behind.has(x.id)).length, none: features.length - covered.length },
    rows: [
      ...health.maybe.map((x): AdminGuideRow => ({ page: x.page, title: x.title, ...href(x.page), says: x.says ?? '', ...draft(x.draft), ...(x.why === 'gone' ? { gone: true as const } : {}) })),
      ...health.none
        .toSorted((a, b) => Number(isAgent(b.feature.id)) - Number(isAgent(a.feature.id)))
        .map((x): AdminGuideRow => ({ page: `feature:${x.feature.id}`, title: x.feature.title, says: x.feature.since ? `People have had it since ${day(x.feature.since)}, and no page explains it.` : 'No page explains it.', none: true, ...draft(x.draft) })),
    ],
    lost: (book.guide.notes ?? []).map((n) => n.on).filter((on) => !shippedGuide().pages.has(on.split('#')[0]!)),
    choices,
    act,
    write: space?.role === 'author',
  };
}
