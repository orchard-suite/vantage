/**
 * The organization's own pages as text, for any agent: at `help/at`, what
 * it added for the person the agent answers for, and at `help/at/<page>`
 * one page, with what its agent or tool says of itself. They are the pages
 * that person reads, and no others, so an agent is never told of one its
 * person was not given.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { orgOnGuide, type OrgOnGuide } from '../web/guide-org.ts';
import { LIST_PAGE } from '../web/guide-org-parts.ts';
import { guideHref, ORG_HREF, pageNamed, withLinks, type GuidePage } from './book.ts';
import { ORG_GUIDE, orgGuide, pageAbout, type OrgGuide } from './org.ts';
import { isAgent, isTool, type Held } from './subjects.ts';
import { HELP, helpOutline, helpThing, type HelpThing } from './text.ts';

/** How the name of one of the organization's pages starts, after `help/`. */
export const OWN = 'at';
const isOwn = (page: string): boolean => page === OWN || page.startsWith(`${OWN}/`);

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** What the organization added, by address: what the person has or may turn on, then every page. */
async function contents(ctx: AppContext, p: Principal, own: OrgGuide): Promise<string[]> {
  const on: OrgOnGuide = await orgOnGuide(ctx, p, own);
  const row = (h: Held): string => {
    const page = pageAbout(own.book, h.id);
    return `  ${page ? `${ORG_GUIDE}/${page.id}  ` : ''}${h.title}${h.state === 'may' ? ' (theirs to turn on)' : ''}${page ? `. ${oneLine(page.line)}` : ''}`;
  };
  const [agents, tools] = [[...own.held.values()].filter((h) => isAgent(h.id)), [...own.held.values()].filter((h) => isTool(h.id))];
  return [
    `${ORG_GUIDE}: what ${on.name} added to Vantage for this person, and how people work here. Read one page with vantage_read ${ORG_GUIDE}/<page>.`,
    ...(agents.length ? [' Agents they can use', ...agents.map(row)] : []),
    ...(tools.length ? [' What Sprout can use for them', ...tools.map(row)] : []),
    ...(on.links.length ? [' How people work here', ...on.links.map((x) => `  ${ORG_GUIDE}/${x.id}  ${x.title}`)] : []),
  ];
}

function pageThing(own: OrgGuide, page: GuidePage, origin: string): HelpThing {
  const base = origin.replace(/\/$/, '');
  const link = `${base}${guideHref(own.book, page.id)}`;
  const held = page.features.flatMap((f) => own.held.get(f) ?? [])[0];
  const front = ['---', `page: ${page.title}`, `link: ${link}`, ...(held ? [`have: ${held.state === 'have' ? 'yes' : 'theirs to turn on'}`, ...(held.facts ?? []).map((f) => `${f.name.toLowerCase()}: ${f.says}`)] : []), '---'];
  return { address: `${ORG_GUIDE}/${page.id}`, title: page.title, version: own.book.version, text: [...front, `# ${page.title}`, '', page.line, '', withLinks(own.book, page.id, page.text, base).trim(), ''].join('\n'), link };
}

/** What the organization added, for the end of the guide's contents; nothing where it added none. */
export async function ownOutline(ctx: AppContext, p: Principal): Promise<string[]> {
  const own = await orgGuide(ctx, p);
  return own ? contents(ctx, p, own) : [];
}

/** Every page of the organization's this person reads, as text. */
export async function ownThings(ctx: AppContext, p: Principal): Promise<HelpThing[]> {
  const own = await orgGuide(ctx, p);
  return own ? [...own.book.pages.values()].map((x) => pageThing(own, x, ctx.config.PUBLIC_URL)) : [];
}

/** Anything at `help`: its contents with what the organization added, one page of Vantage's own, or one of the organization's. */
export async function helpFor(ctx: AppContext, p: Principal, page: string | undefined): Promise<HelpThing> {
  if (page !== undefined && !isOwn(page)) return helpThing(page, ctx.config.PUBLIC_URL);
  const own = await orgGuide(ctx, p);
  if (page === undefined) {
    const t = helpThing(undefined, ctx.config.PUBLIC_URL);
    return own ? { ...t, version: `${t.version}+${own.book.version}`, text: [...helpOutline(undefined, true), ...(await contents(ctx, p, own))].join('\n') } : t;
  }
  if (!own) throw new HttpError(404, `no guide of the organization is named yet; ${HELP} is Vantage's own`);
  const name = page.slice(OWN.length + 1);
  if (!name || name === LIST_PAGE) return { address: ORG_GUIDE, title: 'What your organization added', version: own.book.version, text: (await contents(ctx, p, own)).join('\n'), link: `${ctx.config.PUBLIC_URL.replace(/\/$/, '')}${ORG_HREF}/${LIST_PAGE}` };
  const found = pageNamed(own.book, name);
  if (!found) throw new HttpError(404, `the organization's guide has no page ${name} for this person; vantage_outline ${ORG_GUIDE} lists the ones it has`);
  return pageThing(own, found, ctx.config.PUBLIC_URL);
}
