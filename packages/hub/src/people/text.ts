/**
 * A person's page as text (VAN-5102), for an agent: `people/<address>`, and
 * `people/@me` for whoever asks. It holds what the page shows its reader,
 * line for line, so an agent learns nothing of a colleague that its person
 * could not read there. Its own person's also says what is close and what
 * to try next. It only reads: badges are earned, and prestige is pressed,
 * by a person.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { allBadges, ownPart } from '../badges/progress.ts';
import type { ShownBadge } from '../badges/shown.ts';
import { dayOf } from '../day.ts';
import type { TextThing } from '../text/things.ts';
import { isMine, personNamed, profileHref, profileOf } from './profile.ts';

export const PEOPLE = 'people';
/** The asker, in an address. */
export const ME = '@me';

const list = (title: string, lines: readonly string[]): string[] => (lines.length ? ['', `## ${title}`, '', ...lines.map((l) => `- ${l}`)] : []);
const badgeLine = (b: ShownBadge): string => `${b.name}${b.line ? ` (${b.line})` : ''}: ${b.does}`;

export async function personThing(ctx: AppContext, p: Principal, who: string): Promise<TextThing> {
  const x = await personNamed(ctx, p, who === ME ? p.userId : who);
  const mine = isMine(p, x.id);
  const [f, link, all, own] = await Promise.all([profileOf(ctx, p, x), profileHref(ctx, p.orgId, x.id), mine ? allBadges(ctx.dbRead, p) : undefined, mine ? ownPart(ctx.dbRead, p) : undefined]);
  const url = (href: string): string => `${ctx.config.PUBLIC_URL}${href}`;
  const place = [f.role, f.team].filter(Boolean).join(', ');
  const named = (title: string, href: string | undefined): string => (href ? `[${title}](${url(href)})` : title);
  const text = [
    `# ${f.name}`,
    ...(place ? ['', place] : []),
    ...(f.left ? ['', 'No longer here.'] : []),
    ...(f.manager ? ['', `Reports to ${named(f.manager.name, `/people/${encodeURIComponent(f.manager.id)}`)}.`] : []),
    ...(f.about ? ['', f.about] : []),
    ...list('Ask about', f.ask),
    ...list('Works on', f.worksOn.map((w) => `${named(w.title, w.href)}: ${w.line}`)),
    ...list('Lately', f.lately.map((l) => `${named(l.title, l.href)}: ${l.line}, ${dayOf(l.at)}`)),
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
