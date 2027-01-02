/**
 * Every place in Vantage a person may be sent to, by the name its page
 * wears, and the one function that turns a name in someone's words into a
 * link to it (VAN-0005): nobody has to know where a page or a preference
 * is. The names and addresses come from the menus and the cards the pages
 * themselves are drawn from, so a page that moves takes its links along.
 * It imports nothing of the server, so the app links words the same way.
 *
 * A name links only where it is plainly Vantage's. A name of two words or
 * more links in words that say Vantage, but not where it starts a sentence,
 * which may only begin with the same words. A name of one word is on other
 * apps' menus too, so it links only right beside Vantage or after its menu
 * in a sentence that says Vantage; one of Admin's, such as Connectors, only
 * after its menu, since a space has its own. A name two pages share links
 * only after its menu. Everything else stays as it was written.
 */
import { CARDS } from '../cards/fields.ts';
import { ACCOUNT_LINKS, ADMIN_MENU, CONTROL_ROOM, pagesOf, YOUR_SPROUT } from './settings-model.ts';
import { SPROUT_TABS, sproutHref } from './sprout-paths.ts';

/** Where an agent reads every place. */
export const HELP_PLACES = 'help/places';

export interface Place {
  readonly name: string;
  /** Its page, from the hub's root, and the part of it after a #. */
  readonly href: string;
  /** The menu or the page it is under. */
  readonly under?: string;
  /** Other ways people write it. */
  readonly also?: readonly string[];
}

const PREFERENCES = 'Preferences';
const ADMIN = 'Admin';
/** What people call each menu. */
const MENUS: Readonly<Record<string, readonly string[]>> = { [PREFERENCES]: [PREFERENCES, 'Settings'], [ADMIN]: [ADMIN, 'Administration', CONTROL_ROOM.label] };

const MAIN: readonly Place[] = [
  { name: 'Today', href: '/?show=today' },
  { name: 'Inbox', href: '/inbox' },
  { name: 'Desk', href: '/desk' },
  { name: 'Orchestrate', href: '/orchestrate' },
  { name: 'Goals', href: '/goals' },
  { name: 'Library', href: '/library' },
  { name: 'Sprout', href: '/sprout' },
  { name: 'People', href: '/people' },
  { name: 'Guide', href: '/guide' },
  { name: PREFERENCES, href: '/settings', also: ['Settings'] },
];

/** The parts of a preferences page people are sent to by name, each by its own id there. */
const PARTS: Readonly<Record<string, readonly (readonly [id: string, name: string])[]>> = {
  preferences: [['appearance', 'Appearance'], ['time', 'Language and time'], ['keys', 'Keyboard'], ['views', 'Saved views'], ['away', 'While you are away']],
  tokens: [['grants', 'Acts your agents take for you'], ['apps', 'Connected apps'], ['connect', 'Connect an agent'], ['machines', 'Your machines'], ['sub', 'Sign-in ID']],
};

const account: readonly Place[] = ACCOUNT_LINKS.flatMap(([page, name, , href]): Place[] => [{ name, href, under: PREFERENCES }, ...(PARTS[page] ?? []).map(([id, part]): Place => ({ name: part, href: `${href}#${id}`, under: name }))]);

const sprout: readonly Place[] = [
  { name: YOUR_SPROUT.label, href: YOUR_SPROUT.href, under: PREFERENCES },
  { name: 'My writing voice', href: `${YOUR_SPROUT.href}/voice`, under: YOUR_SPROUT.label },
  ...CARDS.flatMap((c): Place[] => {
    const href = `${YOUR_SPROUT.href}/${c.id}`;
    return [
      { name: c.title, href, under: YOUR_SPROUT.label, also: [`your ${c.id} card`] },
      ...c.sections.flatMap((s): Place[] => (s.title ? [{ name: s.title, href: `${href}#c-${s.id}`, under: c.title }] : [])),
    ];
  }),
];

const admin: readonly Place[] = [
  { name: CONTROL_ROOM.label, href: CONTROL_ROOM.href, under: ADMIN },
  ...ADMIN_MENU.flatMap((g) => g.lines.flatMap((l) => [{ name: l.label, href: l.href, under: ADMIN }, ...pagesOf(l).map((t): Place => ({ name: t.label, href: t.href, under: ADMIN }))])),
  ...Object.values(SPROUT_TABS).flatMap((tabs) => tabs.slice(1).map(([page, name]): Place => ({ name, href: sproutHref(page), under: ADMIN }))),
];

/** Every place, each once: what everyone has, then what opens to an admin. */
export const PLACES: readonly Place[] = [...new Map([...MAIN, ...sprout, ...account, ...admin].map((p) => [`${p.name}\n${p.href}`, p])).values()];
const forAdmins = new Set(admin.map((p) => p.href));

const byWords = new Map<string, Place[]>();
for (const place of PLACES) for (const words of [place.name, ...(place.also ?? [])]) byWords.set(words, [...(byWords.get(words) ?? []), place]);

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const longestFirst = (a: string, b: string): number => b.length - a.length;
/** A way a person writes one step down a menu: `Preferences, Notifications`, `Admin > Jobs`, `Settings, then Tokens`. */
const DOWN = String.raw`(?:\s*(?:>|→|›|/)\s*|,? then |, )`;
const MENU_WORDS = Object.values(MENUS).flat();
const NAME = new RegExp(`(?<![\\w/-])(?:(${MENU_WORDS.map(escaped).sort(longestFirst).join('|')})(\\*{0,2}${DOWN}\\*{0,2}))?(${[...byWords.keys()].sort(longestFirst).map((w) => escaped(w).replace(/^your /, '[Yy]our ')).join('|')})(?![\\w-])`, 'g');

/** What keeps its own words: code, a link, and a bare address. */
const WHOLE = /(```[\s\S]*?```|`[^`\n]*`|!?\[[^\]\n]*\]\([^)\n]*\)|https?:\/\/\S+)/;
const SAYS_VANTAGE = /\bVantage\b/;
/** Words just before a name, or just after it, that make a common name Vantage's own. */
const BEFORE = /\bVantage(?:'s)?(?:,? (?:open|go to|under|in|see|find|then)| page)?,? (?:the |your )?\*{0,2}$/i;
const AFTER = /^\*{0,2} (?:page |card |menu )?(?:in|of|on) Vantage\b/;
/** Nothing of the sentence stands before this but a list's mark or the opening of bold. */
const STARTS = /(?:^|[.!?:]\s+|\n)\s*(?:(?:[-*+]|\d+[.)])\s+)?\*{0,2}$/;
/** The sentence a name stands in says Vantage. */
const inItsSentence = (before: string, after: string): boolean => SAYS_VANTAGE.test(`${before.split(/[.!?]\s|\n/).at(-1)!} ${after.split(/[.!?](?:\s|$)|\n/)[0]!}`);

export type PlacePiece = { readonly text: string } | { readonly text: string; readonly href: string };

/** The one place a name means where it stands, or none when it may mean two or may be another app's. */
function meant(words: string, menu: string | undefined, before: string, after: string): Place | undefined {
  const found = byWords.get(words[0] === 'Y' && byWords.has(`y${words.slice(1)}`) ? `y${words.slice(1)}` : words) ?? [];
  const ours = menu !== undefined && inItsSentence(before, after);
  const under = menu ? found.filter((p) => p.under !== undefined && (MENUS[p.under]?.includes(menu) ?? false)) : [];
  if (menu && !(ours && under.length)) return undefined;
  const of = new Map((menu ? under : found).map((p) => [p.href, p]));
  const only = of.size === 1 ? [...of.values()][0] : undefined;
  if (!only || menu) return only;
  const common = !words.includes(' ');
  if (common && only.under === ADMIN) return undefined;
  return BEFORE.test(before) || AFTER.test(after) || (!common && !STARTS.test(before)) ? only : undefined;
}

/** Someone's words, cut where they name a place: each place with the address it opens, and every other word as it was. Words that never say Vantage name none. */
export function placePieces(text: string): readonly PlacePiece[] {
  if (!SAYS_VANTAGE.test(text)) return [{ text }];
  const out: PlacePiece[] = [];
  const say = (piece: string): void => {
    const last = out.at(-1);
    if (!piece) return;
    if (last && !('href' in last)) out[out.length - 1] = { text: last.text + piece };
    else out.push({ text: piece });
  };
  text.split(WHOLE).forEach((part, i) => {
    if (i % 2) return say(part);
    let from = 0;
    for (const m of part.matchAll(NAME)) {
      const name = m[3]!;
      const start = m.index + m[0].length - name.length;
      const place = meant(name, m[1], part.slice(0, m.index), part.slice(start + name.length));
      if (!place) continue;
      say(part.slice(from, start));
      out.push({ text: name, href: place.href });
      from = start + name.length;
    }
    say(part.slice(from));
  });
  return out;
}

/** Markdown with each place it names as a link to it; `origin` makes each address whole, for words read outside the hub's own pages. */
export const linkPlaces = (text: string, origin = ''): string =>
  placePieces(text)
    .map((p) => ('href' in p ? `[${p.text}](${origin.replace(/\/$/, '')}${p.href})` : p.text))
    .join('');

/** A sentence that sends its reader somewhere inside Vantage. */
const SENDS = /\b(?:in|on|open|to|under|from)\s+(?:your\s+)?Vantage\b(?!\s*(?:mail|email))|\bVantage's\b/i;
const ACT = /\b(?:open|go to|press|click|tap|pick|choose|select|add|change|turn (?:it )?(?:on|off)|switch|set|find|edit|remove|take|type|paste|approve|connect)\b/i;
const LINK = /\[[^\]\n]+\]\([^)\n]+\)/;

/** The first line that sends a person somewhere in Vantage and links nothing, once the places it names are linked; none when every one says where. */
export function sentNowhere(text: string): string | undefined {
  return linkPlaces(text)
    .split('\n')
    .find((line) => SENDS.test(line) && ACT.test(line) && !LINK.test(line))
    ?.trim();
}

/** The places as an agent reads them, each a link to copy whole. */
export function placesText(origin: string): string {
  const base = origin.replace(/\/$/, '');
  const row = (p: Place): string => `- [${p.name}](${base}${p.href})${p.under ? `, under ${p.under}` : ''}`;
  return [
    '# Every place in Vantage, with its link',
    '',
    'Send a person to a place in Vantage only by its link: copy it from here.',
    '',
    '## For everyone',
    '',
    ...PLACES.filter((p) => !forAdmins.has(p.href)).map(row),
    '',
    '## For an admin',
    '',
    'Only someone with an admin role opens these.',
    '',
    ...PLACES.filter((p) => forAdmins.has(p.href)).map(row),
    '',
    '## In a space',
    '',
    'Put the space\'s short name where it says <space>.',
    '',
    `- its page: ${base}/w/<space>`,
    `- its work: ${base}/w/<space>?tab=work`,
    `- its documents: ${base}/w/<space>?tab=documents`,
    `- its records: ${base}/w/<space>/records`,
    `- its jobs: ${base}/w/<space>/jobs`,
    `- its settings: ${base}/settings/spaces/<space>; add #sp-members for who is in it, #sp-connectors for its connectors, or #sp-pubs for where it publishes`,
    '',
  ].join('\n');
}
