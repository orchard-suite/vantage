/**
 * A person's page as text (VAN-5102), for an agent: `people/<address>`, and
 * `people/@me` for whoever asks. It holds what the page shows its reader,
 * line for line, so an agent learns nothing of a colleague that its person
 * could not read there. Its own person's also says what is close and what
 * to try next. It only reads: badges are earned, and prestige is pressed,
 * by a person. `people` is the organization's list by team, and
 * `people/<space>` a space's, each as its page shows it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { allBadges, ownPart } from '../badges/progress.ts';
import type { ShownBadge } from '../badges/shown.ts';
import { clockIn, dayOf } from '../day.ts';
import type { TextThing } from '../text/things.ts';
import { ownWorkspaces } from '../authz.ts';
import { namedIn, namedLines, namedList } from '../identity/linked.ts';
import { keepsPeople, orgSpaceFor, peopleList, type PersonRow } from './list.ts';
import { isMine, personNamed, profileHref, profileOf, type Colleague, type WorkSpace } from './profile.ts';

export const PEOPLE = 'people';
/** The asker, in an address. */
export const ME = '@me';

const list = (title: string, lines: readonly string[]): string[] => (lines.length ? ['', `## ${title}`, '', ...lines.map((l) => `- ${l}`)] : []);
const badgeLine = (b: ShownBadge): string => `${b.name}${b.line ? ` (${b.line})` : ''}: ${b.does}`;

/** One person as a line of a list: where they sit, what they look after, what to ask, and their first badges. */
const rowLine = (x: PersonRow, url: (href: string) => string): string =>
  [
    `[${x.name}](${url(`/people/${encodeURIComponent(x.id)}`)})${x.role ? `, ${x.role}` : ''}`,
    ...(x.line ? [x.line] : []),
    ...(x.ask.length ? [`Ask about ${x.ask.join(', ')}`] : []),
    ...(x.badges.length ? [`Badges: ${x.badges.map((b) => b.name).join(', ')}`] : []),
  ].join('. ');

/** The people of a space, or everyone by team. */
async function peopleThing(ctx: AppContext, p: Principal, space?: Parameters<typeof peopleList>[2] & { readonly slug: string }): Promise<TextThing> {
  const url = (href: string): string => `${ctx.config.PUBLIC_URL}${href}`;
  const org = space && (await orgSpaceFor(ctx, p))?.id === space.id;
  const groups = await peopleList(ctx, p, org ? undefined : space);
  const text = [`# People${space ? ` in ${space.name}` : ''}`, ...groups.flatMap((g) => (g.title ? list(`${g.title} (${g.people.length})`, g.people.map((x) => rowLine(x, url))) : ['', ...g.people.map((x) => `- ${rowLine(x, url)}`)])), ''].join('\n');
  return { address: space ? `${PEOPLE}/${space.slug}` : PEOPLE, version: String(Date.now()), text, kind: 'markdown', link: url(space ? `/w/${encodeURIComponent(space.slug)}/people` : '/people') };
}

export async function personThing(ctx: AppContext, p: Principal, who?: string): Promise<TextThing> {
  if (!who) return peopleThing(ctx, p);
  const space = who.includes('@') ? undefined : (await ownWorkspaces(ctx.db, p)).find((w) => w.slug === who && keepsPeople(w));
  if (space) return peopleThing(ctx, p, space);
  const x = await personNamed(ctx, p, who === ME ? p.userId : who);
  const mine = isMine(p, x.id);
  const [f, naming, link, all, own] = await Promise.all([profileOf(ctx, p, x), namedIn(ctx, p, p.orgId, x.id), profileHref(ctx, p.orgId, x.id), mine ? allBadges(ctx.dbRead, p) : undefined, mine ? ownPart(ctx.dbRead, p) : undefined]);
  const mentions = await namedList(ctx, p, naming.sources);
  const url = (href: string): string => `${ctx.config.PUBLIC_URL}${href}`;
  const place = [f.role, f.team, f.office].filter(Boolean).join(', ');
  const named = (title: string, href: string | undefined): string => (href ? `[${title}](${url(href)})` : title);
  const one = (y: Colleague): string => `${named(y.name, `/people/${encodeURIComponent(y.id)}`)}${y.role ? `, ${y.role}` : ''}`;
  const work = (w: WorkSpace): string => `${named(w.title, w.href)}${w.now ? `. Now: ${w.now}` : ''}`;
  const text = [
    `# ${f.name}`,
    ...(place ? ['', place] : []),
    ...(f.left ? ['', 'No longer here.'] : []),
    ...(f.manager ? ['', `Reports to ${one(f.manager)}.`] : []),
    ...(f.zone ? ['', `It is ${clockIn(f.zone, Date.now()).clock} where they are.`] : []),
    ...(f.email ? ['', `Email: ${f.email}`] : []),
    ...list('Leads', f.leads.map(one)),
    ...list('Works beside', f.beside.map(one)),
    ...(f.about ? ['', f.about] : []),
    ...list('Ask about', f.ask),
    ...list('Runs', f.runs.map(work)),
    ...list('Builds in', f.builds.map(work)),
    ...list('Looks after', f.after),
    ...list('Lately', f.lately.map((l) => `${named(l.title, l.href)}: ${l.line}, ${dayOf(l.at)}`)),
    ...list('Named in', namedLines(mentions)),
    ...list('Badges', f.badges?.badges.map(badgeLine) ?? []),
    ...(f.badges?.firsts.length ? ['', '## Firsts', '', f.badges.firsts.map((b) => b.name).join(', ')] : []),
    ...(all && own
      ? [
          ...list('Closest, which only they see', own.closest.map((c) => `${c.art.name}: ${c.next.count} of ${c.next.need} ${c.next.to}. ${c.does}`)),
          ...list('To try next, which only they see', all.tryNext.map((t) => `${t.art.name}: ${t.does}`)),
        ]
      : []),
    '',
  ].join('\n');
  return { address: `${PEOPLE}/${mine ? ME : who}`, version: String(Date.now()), text, kind: 'markdown', link: url(link) };
}
