/**
 * What a badge says (VAN-5102). The catalog writes how to earn it, as a
 * thing to do; whoever earned it reads the same words as a thing they did,
 * with the count they reached. So the two never say different things.
 */
import { shippedGuide } from '../guide/shipped.ts';
import type { Badge } from './catalog.ts';
import type { First } from './firsts.ts';

/** The verbs that do not only add "ed". */
const PAST: Readonly<Record<string, string>> = {
  bring: 'brought', build: 'built', choose: 'chose', come: 'came', get: 'got', give: 'gave', go: 'went', have: 'had', hold: 'hold', hand: 'handed', keep: 'kept', leave: 'left', let: 'let', make: 'made', pick: 'picked', put: 'put', read: 'read',
  reach: 'reached', say: 'said', see: 'saw', send: 'sent', set: 'set', spot: 'spotted', take: 'took', tell: 'told', tie: 'tied', win: 'won', write: 'wrote', do: 'did', find: 'found', plan: 'planned', settle: 'settled', stop: 'stopped', cut: 'cut', begin: 'began', run: 'ran', carry: 'carried', try: 'tried', teach: 'taught', tag: 'tagged', pin: 'pinned', undo: 'undid', split: 'split', star: 'starred', hear: 'heard', apply: 'applied', sum: 'summed',
};
const past = (verb: string): string => PAST[verb] ?? (verb.endsWith('e') ? `${verb}d` : `${verb}ed`);

/** Doing it, with the guide's own numbers filled in: how many pages a part has, how many words it teaches. */
export function doesOf(badge: Badge): string {
  const { guide } = shippedGuide();
  return badge.does
    .replace('{pages}', () => {
      const part = 'thing' in badge.measure ? badge.measure.thing : undefined;
      return String(guide.parts.find((p) => p.name === part)?.pages.length ?? 0);
    })
    .replace('{words}', () => String(new Set([...shippedGuide().pages.values()].flatMap((p) => p.words.map((w) => w.word))).size));
}

const comma = (n: number): string => n.toLocaleString('en-US');

/** A count in place of "this many": 1 weeks reads 1 week. */
const counted = (text: string, n: number): string => text.replace(/this many ((?:different |guide |of [a-z ]+? )?)(\w+?)s\b/i, (all, mid: string, noun: string) => (n === 1 && !mid.startsWith('of') ? `1 ${mid}${noun}` : all)).replace(/this many/i, comma(n));

/** The words as something done: "Make a deck." is "You made a deck." A second verb after "and" stays as the first says it. */
export function didWords(text: string): string {
  const m = /^([A-Z][a-z]+)( .*)$/s.exec(text);
  if (!m) return text;
  const rest = m[2]!.replace(/(, and |, | and )(then )?([a-z]+)(?= )/g, (all, join: string, then: string | undefined, verb: string) => (SECOND.has(verb) ? `${join}${then ?? ''}${past(verb)}` : all)).replace(/\bcomes\b/g, 'came').replace(/\bgets\b/g, 'got');
  return `You ${past(m[1]!.toLowerCase())}${rest}`;
}
/** The verbs that follow another in the catalog's own words. */
const SECOND = new Set(['see', 'get', 'pass', 'keep', 'have', 'do', 'give', 'fix', 'send', 'try', 'match', 'hand', 'plan', 'link', 'hear', 'ask', 'apply']);

/** Why a person holds a level: what they did, and how many of it. */
export function wonWords(badge: Badge, need: number): string {
  const whole = doesOf(badge);
  const won = typeof badge.won === 'string' ? badge.won : badge.won?.[need > 1 ? 1 : 0];
  if (won) return won.replace('{n}', comma(need));
  if (/this many/i.test(whole)) return didWords(counted(whole.split('. ')[0]!.replace(/\.?$/, '.'), need));
  const did = didWords(whole.split('. ')[0]!.replace(/\.?$/, '.'));
  return need > 1 ? `${did} That makes ${comma(need)}.` : did;
}
/** The same badge to anyone but its holder: what it asks for, with the count they reached. */
export const asksWords = (badge: Badge, need: number): string => counted(doesOf(badge), need);
export const wonFirst = (f: First): string => f.won ?? didWords(f.does);
