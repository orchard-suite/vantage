/**
 * The organization's part of Vantage's guide, as the app draws it: a band
 * on the home, a group in the tree, a box on a page it adds to, and pages
 * of its own at /guide/at. One of those, Agents you can use, is made here
 * from what the reader has, so it is right with no page written.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { timeZone } from '../day.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { logoFor } from '../documents/styles.ts';
import { filesInto } from '../filers.ts';
import { guideHref, ORG_HREF, pageNamed, placeNow, type GuideBook, type GuidePage } from '../guide/book.ts';
import { shippedGuide } from '../guide/shipped.ts';
import { healthOf, pageOf, type PageHealth } from '../guide/coverage.ts';
import { orgGuide, pageAbout, type OrgGuide } from '../guide/org.ts';
import { isAgent, isGroup, isSubject, isTool, orgSubjects, type Held } from '../guide/subjects.ts';
import { lastKey, lastRuns } from '../jobs/last-run.ts';
import { orgName } from '../scopes/org-name.ts';
import { linksFor } from '../text/links.ts';
import { jobKindOf } from '../tracking/kinds.ts';
import { workspaceById } from '../workspace-by-id.ts';
import type { StyleLogo } from '@vantage/render';
import { bodyHtml, keysOf } from './decisions-page.ts';
import type { NoteOn } from './guide-blocks.ts';
import { guidePageView, type GuideLink, type GuidePageView, type GuideTree } from './guide-model.ts';
import { LIST_AGENTS, LIST_PAGE, LIST_TOOLS } from './guide-org-parts.ts';
import { nameOf } from './people.ts';

/** The organization's sign: its own picture for a light and a dark page, else its first letter. */
export interface OrgMark {
  readonly letter: string;
  readonly light?: string;
  readonly dark?: string;
  /** The picture is a whole logo, wider than it is tall. */
  readonly wide?: true;
}

/** An agent or a tool the reader has, with its page where one is written. */
export interface OrgSubject {
  readonly title: string;
  readonly line: string;
  readonly href?: string;
  /** Theirs to turn on. */
  readonly may?: true;
  /** What stays the reader's own to do. */
  readonly yours?: string;
}

export interface OrgOnGuide {
  /** The organization's name. */
  readonly name: string;
  readonly mark: OrgMark;
  readonly agents: readonly OrgSubject[];
  readonly tools: readonly OrgSubject[];
  /** Its pages about no agent and no tool: how people work here. */
  readonly links: readonly GuideLink[];
  /** Every page of its own, for the tree. */
  readonly tree: readonly GuideLink[];
  /** The page that lists the agents and tools; none where the reader has neither. */
  readonly list?: string;
  /** Where a person asks for something new. */
  readonly ask?: string;
}

export interface OrgOnPage {
  /** What its agent or tool says of itself. */
  readonly facts?: readonly { readonly name: string; readonly says: string }[];
  readonly about?: 'agent' | 'tool';
  /** The last run of it the reader may open. */
  readonly run?: string;
  readonly keeper?: { readonly name: string; readonly team: boolean };
  /** The version it was last right of. */
  readonly version?: number;
  /** Where to say something is wrong with it. */
  readonly wrong?: string;
  /** This page lists the agents and tools, and has no words of its own. */
  readonly list?: true;
}

const LIST_TITLE = 'Agents you can use';
const TOOLS_TITLE = 'What Sprout can use here';

/** Which of a logo's pictures a page shows: the square sign first, and on a dark page the one made for it. */
const pictureOf = (l: StyleLogo, dark: boolean): string => (dark ? (l.markDark ?? l.mark ?? l.dark ?? l.href) : (l.mark ?? l.href));

/** The organization's picture as a file, for the address its mark names. */
export async function orgPicture(ctx: AppContext, p: Principal, dark: boolean): Promise<{ readonly type: string; readonly bytes: Uint8Array<ArrayBuffer> } | undefined> {
  const own = await orgGuide(ctx, p);
  const at = own && (await logoFor(ctx, p.orgId, own.space.slug, own.book.guide.style));
  const m = at && /^data:([^;,]+);base64,(.*)$/s.exec(pictureOf(at.logo, dark));
  return m ? { type: m[1]!, bytes: new Uint8Array(Buffer.from(m[2]!, 'base64')) } : undefined;
}

/** The organization's sign, from the style its guide names, else the one the guide's space wears, else its own. */
export async function signOf(ctx: AppContext, orgId: string, slug: string | undefined, style: string | undefined, name: string): Promise<OrgMark> {
  const letter = name.trim().charAt(0).toUpperCase();
  const at = await logoFor(ctx, orgId, slug, style);
  if (!at) return { letter };
  const href = (dark: boolean): string => `/api/v1/help/mark?${new URLSearchParams({ ...(dark ? { dark: '1' } : {}), v: at.key })}`;
  return { letter, light: href(false), dark: href(true), ...(!at.logo.mark && at.logo.ratio > 1.3 ? { wide: true as const } : {}) };
}

/** Where this reader asks for something new, or says something is wrong: the request list of the guide's space, if it keeps one they may file in. */
async function askHref(ctx: AppContext, p: Principal, space: OrgGuide['space']): Promise<string | undefined> {
  if (!(await jobKindOf(ctx.dbRead, p.orgId, { slug: space.slug }, 'request'))) return undefined;
  const row = await workspaceById(ctx.dbRead, space.id);
  return row && (await filesInto(ctx.dbRead, row, p.userId, p.teamIds)) ? `/request/${encodeURIComponent(space.slug)}` : undefined;
}

const yoursOf = (book: GuideBook, page: string): string | undefined => {
  const v = book.model.views.find((x) => x.id === page);
  return v?.kind === 'doc' ? v.yours : undefined;
};

function subjectOf(book: GuideBook, h: Held): OrgSubject {
  const page = pageAbout(book, h.id);
  const works = h.facts?.find((f) => f.name === 'Works')?.says;
  const web = h.facts ? undefined : { line: 'Looks things up, and names each page it read.', yours: 'It only reads.' };
  const yours = (page && yoursOf(book, page.id)) ?? web?.yours;
  const href = page ? guideHref(book, page.id) : h.state === 'may' ? '/settings/jobs' : undefined;
  return { title: h.title, line: page?.line ?? web?.line ?? (works ? `${works}.` : ''), ...(href ? { href } : {}), ...(h.state === 'may' ? { may: true as const } : {}), ...(yours ? { yours } : {}) };
}

/** A page's own subject, leaving out who it is for. */
const aboutOf = (page: Pick<GuidePage, 'features'>): string | undefined => page.features.find((f) => isSubject(f) && !isGroup(f));

/** What the organization added, as this reader has it. */
export async function orgOnGuide(ctx: AppContext, p: Principal, own: OrgGuide): Promise<OrgOnGuide> {
  const { book, held, space } = own;
  const name = (await orgName(ctx.dbRead, p.orgId)) ?? space.name;
  const [mark, ask] = await Promise.all([signOf(ctx, p.orgId, space.slug, book.guide.style, name), askHref(ctx, p, space)]);
  const all = [...held.values()].sort((a, b) => a.title.localeCompare(b.title));
  // What a reader has comes before what they may turn on, and what has a page before what has none.
  const place = (h: Held): number => (h.state === 'have' ? 0 : 2) + (pageAbout(book, h.id) ? 0 : 1);
  const agents = all.filter((h) => isAgent(h.id)).sort((a, b) => place(a) - place(b));
  const tools = all.filter((h) => isTool(h.id));
  const order = book.guide.parts.flatMap((x) => x.pages).flatMap((id) => (id !== LIST_PAGE && book.pages.has(id) ? [book.pages.get(id)!] : []));
  const link = (x: GuidePage): GuideLink => ({ id: x.id, title: x.title, href: guideHref(book, x.id) });
  const list = guideHref(book, LIST_PAGE);
  const about = (x: GuidePage | undefined): string => (x && aboutOf(x)) ?? '';
  const tree: GuideLink[] = [];
  const agentsAt = order.findIndex((x) => isAgent(about(x)));
  const lastAgent = order.findLastIndex((x) => isAgent(about(x)));
  const firstTool = order.findIndex((x) => isTool(about(x)));
  const lists = [...(agents.length ? [{ at: agentsAt < 0 ? order.length : agentsAt, link: { id: LIST_PAGE, title: LIST_TITLE, href: list } }] : []), ...(tools.length ? [{ at: firstTool >= 0 ? firstTool : lastAgent >= 0 ? lastAgent + 1 : order.length, link: { id: `${LIST_PAGE}#${LIST_TOOLS}`, title: TOOLS_TITLE, href: `${list}#${LIST_TOOLS}` } }] : [])];
  for (let i = 0; i <= order.length; i++) {
    for (const x of lists) if (x.at === i) tree.push(x.link);
    if (order[i]) tree.push(link(order[i]!));
  }
  return { name, mark, agents: agents.map((h) => subjectOf(book, h)), tools: tools.map((h) => subjectOf(book, h)), links: order.filter((x) => !about(x)).map(link), tree, ...(agents.length || tools.length ? { list } : {}), ...(ask ? { ask } : {}) };
}

/** What the organization adds to pages of Vantage's guide. */
export async function orgNotes(ctx: AppContext, p: Principal, own: OrgGuide, page: string): Promise<NoteOn[]> {
  const notes = (own.book.guide.notes ?? []).map((n) => ({ ...placeNow(shippedGuide(), n.on), says: n.says })).filter((n) => n.page === page);
  if (!notes.length) return [];
  const links = await linksFor(ctx, p, notes.flatMap((n) => keysOf(n.says)));
  return notes.map((n, i) => ({ page: n.page, ...(n.part ? { part: n.part } : {}), html: bodyHtml(`note-${i}`, n.says, links) }));
}

const TEAM = /\b(team|group|desk|office)\b/i;

/** What stands at the head and the foot of a page about an agent or a tool. */
async function onPage(ctx: AppContext, p: Principal, own: OrgGuide, page: GuidePage, health: PageHealth | undefined, ask: string | undefined): Promise<OrgOnPage> {
  const about = aboutOf(page);
  const held = about ? own.held.get(about) : undefined;
  // Every member of the space may open the page where its authors write it.
  const wrong = ask ?? ((await accessibleWorkspaces(ctx.dbRead, p)).some((w) => w.id === own.space.id) ? `/w/${encodeURIComponent(own.space.slug)}` : undefined);
  const base = wrong ? { wrong } : {};
  if (!held) return base;
  const runs = held.installs.length ? await lastRuns(ctx, p.orgId, held.installs, p.userId) : undefined;
  const email = runs ? (await maybe<{ email: string | null }>(ctx.dbRead, 'select email from users where id = $1', [p.userId]))?.email?.toLowerCase() : undefined;
  const run = held.installs.flatMap((i) => runs?.get(lastKey(i.id, i.mode === 'personal' ? (email ?? p.userId) : undefined)) ?? []).filter((r) => r.page).sort((a, b) => b.at.localeCompare(a.at))[0]?.run;
  const keeper = held.owner && nameOf(held.owner);
  return {
    ...base,
    about: isTool(held.id) ? 'tool' : 'agent',
    ...(held.facts ? { facts: held.facts } : {}),
    ...(run ? { run: `/runs/${encodeURIComponent(run)}` } : {}),
    ...(keeper ? { keeper: { name: keeper, team: TEAM.test(keeper) } } : {}),
    ...(health?.version !== undefined ? { version: health.version } : {}),
  };
}

/** One page of the organization's own; undefined for one it does not have, or that is not this reader's. */
export async function orgPage(ctx: AppContext, p: Principal, own: OrgGuide, on: OrgOnGuide, name: string): Promise<GuidePageView | undefined> {
  const at = `At ${on.name}`;
  if (name === LIST_PAGE) {
    if (!on.list) return undefined;
    const toc = [...(on.agents.length ? [{ id: LIST_AGENTS, title: 'Your agents' }] : []), ...(on.tools.length ? [{ id: LIST_TOOLS, title: TOOLS_TITLE }] : [])];
    return { id: LIST_PAGE, title: LIST_TITLE, line: `An agent does one job for you, again and again. These are the ones ${on.name} gives you.`, kicker: at, blocks: [], toc, org: { list: true } };
  }
  const page = pageNamed(own.book, name);
  if (!page) return undefined;
  const tree: GuideTree = { address: own.book.address, name: own.book.name, href: ORG_HREF, line: '', paths: [], path: '', parts: [], tries: [], reference: [], all: [], quizzes: [] };
  const [links, features] = [keysOf(page.text).length ? await linksFor(ctx, p, keysOf(page.text)) : undefined, await orgSubjects(ctx, p.orgId)];
  const health = pageOf(await healthOf(ctx, p, own.book, features, timeZone()), page.id);
  const view = guidePageView({ book: own.book, place: { read: [] }, away: new Set() }, tree, page.id, health, links);
  const about = aboutOf(page);
  return view && { ...view, kicker: !about ? at : `${at}, ${isAgent(about) ? 'agents' : 'tools'}`, org: await onPage(ctx, p, own, page, health, on.ask) };
}
