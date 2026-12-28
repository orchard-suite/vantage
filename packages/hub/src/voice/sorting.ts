/**
 * How a person's messages sort (VAN-5097), worked out with no model: how
 * each was written (typed, a draft of Sprout's they edited or sent as it
 * was, or one that reads like an assistant wrote it), who writes to whom
 * the way they write to a close peer, and whether the way they write
 * changed for good. Everything here answers counts and choices; the words
 * stay with the caller, who drops them.
 */
import type { Reader } from './model.ts';

export type How = 'edited' | 'typed' | 'asis' | 'ai';

/** One message a person sent. */
export interface Sent {
  readonly id: string;
  readonly channel: 'email' | 'teams';
  readonly at: string;
  readonly words: string;
  readonly readers: readonly Reader[];
  readonly url?: string | undefined;
}

/** What Sprout wrote for them, as it drafted it. */
export interface Draft {
  readonly at: string;
  readonly words: string;
}

export interface Sorted extends Sent {
  readonly how: How;
  /** The draft it began as, when Sprout wrote one. */
  readonly draft?: string;
}

/** Lines an assistant writes and few people type. One is chance; two in a message, or one in every kind, is a pattern. */
export const TELLS: readonly { readonly id: string; readonly find: RegExp }[] = [
  { id: 'reach-out', find: /\bI (?:wanted|am writing|'m writing|just wanted) to (?:reach out|follow up|touch base|circle back)\b/i },
  { id: 'finds-well', find: /\bhope this (?:email|message|note|finds)\b/i },
  { id: 'hesitate', find: /\b(?:please )?(?:do not|don['’]t) hesitate to\b/i },
  { id: 'feel-free', find: /\bplease feel free to (?:reach|let|contact)\b/i },
  { id: 'happy-to', find: /\bI['’]?(?:d| would) be (?:more than )?happy to\b/i },
  { id: 'ensure', find: /\bto ensure (?:a|that|we|alignment|smooth|continued)\b/i },
  { id: 'furthermore', find: /(?:^|[.!?]\s+)(?:Furthermore|Moreover|Additionally),/m },
  { id: 'noting', find: /\b(?:it['’]s |it is )?worth (?:noting|mentioning)\b/i },
  { id: 'moving-forward', find: /\bmoving forward\b/i },
  { id: 'streamline', find: /\b(?:streamlin(?:e|ed|ing)|leverag(?:e|ed|ing)|seamless(?:ly)?|robust|utiliz(?:e|ed|ing)|facilitat(?:e|ed|ing))\b/i },
  { id: 'appreciate', find: /\b(?:I )?(?:truly |greatly |really )?appreciate your (?:time|understanding|patience|continued|prompt|attention|support)\b/i },
  { id: 'clarification', find: /\bif you have any (?:further |additional )?(?:questions|concerns|clarification)\b/i },
  { id: 'not-only', find: /\bnot only\b[^.]{3,80}\bbut also\b/i },
  { id: 'dash', find: /\w ?— ?\w/ },
  { id: 'headed-list', find: /^\s*(?:[-•*]\s*)?\*{0,2}[A-Z][\w &/]{2,40}:\*{0,2}\s+\S.{20,}\n\s*(?:[-•*]\s*)?\*{0,2}[A-Z][\w &/]{2,40}:\*{0,2}\s+\S/m },
];

export const tellsIn = (words: string): string[] => TELLS.filter((t) => t.find.test(words)).map((t) => t.id);
/** Whether a message reads like an assistant wrote it: two tells in a short one, three in a long one, where chance finds more. */
export const looksWritten = (words: string): boolean => tellsIn(words).length >= (count(words) > 220 ? 3 : 2);

const tokens = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
export const count = (s: string): number => tokens(s).length;

/** How much of two texts is the same, 0 to 1, by the runs of three words they share. */
export function alike(a: string, b: string): number {
  const runs = (s: string): Set<string> => { const t = tokens(s); return new Set(t.length < 3 ? [t.join(' ')] : t.slice(2).map((_, i) => t.slice(i, i + 3).join(' '))); };
  const [x, y] = [runs(a), runs(b)];
  if (!x.size || !y.size) return 0;
  const both = [...x].filter((r) => y.has(r)).length;
  return (2 * both) / (x.size + y.size);
}

const SAME = 0.96;
const FROM_DRAFT = 0.35;
/** A draft is sent within this of being written, or it is another message on the same thing. */
const DRAFT_LIFE_MS = 14 * 86_400_000;

/** Sorts each message by how it was written, finding the draft it began as. */
export function sortSent(sent: readonly Sent[], drafts: readonly Draft[]): Sorted[] {
  return sent.map((m): Sorted => {
    const at = Date.parse(m.at);
    let best: { d: Draft; like: number } | undefined;
    for (const d of drafts) {
      const gap = at - Date.parse(d.at);
      if (gap < -60_000 || gap > DRAFT_LIFE_MS) continue;
      const like = alike(m.words, d.words);
      if (like > (best?.like ?? FROM_DRAFT)) best = { d, like };
    }
    if (best) return { ...m, how: best.like >= SAME ? 'asis' : 'edited', draft: best.d.words };
    return { ...m, how: looksWritten(m.words) ? 'ai' : 'typed' };
  });
}

export const madeOf = (list: readonly Sorted[]): Record<How, number> => ({ edited: 0, typed: 0, asis: 0, ai: 0, ...Object.fromEntries((['edited', 'typed', 'asis', 'ai'] as const).map((h) => [h, list.filter((m) => m.how === h).length])) });

/** Most of what they send is written by an assistant: that is their voice then, and the study says so. */
export function mostlyWritten(made: Record<How, number>): boolean {
  const all = made.edited + made.typed + made.asis + made.ai;
  return all >= 20 && (made.ai + made.asis) / all > 0.5;
}

const GREETS = /^\s*(?:hi|hello|hey|good (?:morning|afternoon|evening)|dear|greetings)\b|^\s*[A-Z][a-z]+(?: [A-Z][a-z]+)?,\s*(?:\n|$)/;
const SIGNS = /\n\s*(?:thanks|thank you|best|regards|kind regards|sincerely|cheers|respectfully)[,.!]?\s*(?:\n.{0,60})?$/i;
const JOKES = /\b(?:lol|haha+|lmao|rofl)\b|[😀-🙏🤣🤷🤦]|(?:^|\s)[:;]-?[)DP](?:\s|$)/u;

export interface Traits {
  readonly n: number;
  readonly words: number;
  readonly greets: number;
  readonly signs: number;
  readonly jokes: number;
}
const mean = (xs: readonly number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const share = (xs: readonly Sent[], f: RegExp): number => mean(xs.map((m) => (f.test(m.words) ? 1 : 0)));
export const traitsOf = (list: readonly Sent[]): Traits => ({ n: list.length, words: mean(list.map((m) => count(m.words))), greets: share(list, GREETS), signs: share(list, SIGNS), jokes: share(list, JOKES) });

/** The way two sets of messages are alike, in the words a person would use. */
export const inCommon = (t: Traits): string => [t.words < 30 ? 'short' : '', t.greets < 0.25 ? 'no greeting' : '', t.jokes >= 0.05 ? 'jokes' : t.signs < 0.25 ? 'no sign-off' : ''].filter(Boolean).join(', ');

const casual = (t: Traits, all: Traits): boolean => t.words < Math.min(30, all.words) && t.greets < Math.max(0.25, all.greets * 0.7) && (t.jokes >= 0.05 || t.signs < 0.2);
/** The least messages to one person that say how they are written to. */
const PEER_LEAST = 15;
/** The most people one study asks about. */
const PEERS_ASKED = 5;

export interface Peer {
  readonly reader: Reader;
  readonly traits: Traits;
  readonly seen: readonly Sent[];
}

/** The newest few, each from a day of its own, to show where a thing was seen. */
export const lately = <T extends { readonly at: string }>(list: readonly T[]): T[] => [...new Map([...list].sort((a, b) => a.at.localeCompare(b.at)).map((m) => [m.at.slice(0, 10), m])).values()].slice(-3);

/** People written to alone, often, and the casual way: the ones a study asks whether they are close peers. */
export function peersIn(list: readonly Sorted[], placed: (r: Reader) => boolean): Peer[] {
  const by = new Map<string, Sorted[]>();
  for (const m of list) if (m.readers.length === 1 && (m.how === 'typed' || m.how === 'edited')) by.set(m.readers[0]!.address, [...(by.get(m.readers[0]!.address) ?? []), m]);
  const all = traitsOf(list);
  return [...by.values()]
    .flatMap((ms): Peer[] => {
      const reader = ms.at(-1)!.readers[0]!;
      const traits = traitsOf(ms);
      return ms.length >= PEER_LEAST && !placed(reader) && casual(traits, all) ? [{ reader, traits, seen: lately(ms) }] : [];
    })
    .sort((a, b) => b.traits.n - a.traits.n)
    .slice(0, PEERS_ASKED);
}

const MONTHS_EACH = 3;
const LEAST_EACH = 60;

export interface Shift {
  /** The first month of the new way, as YYYY-MM. */
  readonly from: string;
  readonly before: Traits;
  readonly after: Traits;
  /** What moved, in a sentence. */
  readonly line: string;
}

/**
 * Whether the way they write changed and stayed changed: a month before
 * which, and since which, every month is on its own side of the middle by
 * its length or its greetings. One odd month is not a change.
 */
export function shiftIn(list: readonly Sorted[]): Shift | undefined {
  const own = list.filter((m) => m.channel === 'email' && (m.how === 'typed' || m.how === 'edited'));
  const months = [...new Set(own.map((m) => m.at.slice(0, 7)))].sort();
  let best: { shift: Shift; size: number } | undefined;
  for (let i = MONTHS_EACH; i <= months.length - MONTHS_EACH; i++) {
    const from = months[i]!;
    const [was, now] = [own.filter((m) => m.at.slice(0, 7) < from), own.filter((m) => m.at.slice(0, 7) >= from)];
    if (was.length < LEAST_EACH || now.length < LEAST_EACH) continue;
    const [before, after] = [traitsOf(was), traitsOf(now)];
    const held = (of: (t: Traits) => number, least: number): number => {
      const [a, b] = [of(before), of(after)];
      if (Math.abs(a - b) < least) return 0;
      const middle = (a + b) / 2;
      const sides = months.map((m) => ({ old: m < from, up: of(traitsOf(own.filter((x) => x.at.startsWith(m)))) > middle }));
      return sides.filter((s) => s.up === (s.old ? a > b : b > a)).length / months.length >= 0.85 ? Math.abs(a - b) / Math.max(a, b, 0.01) : 0;
    };
    const long = held((t) => t.words, Math.max(8, before.words * 0.3));
    const greet = held((t) => t.greets, 0.35);
    const size = Math.max(long, greet);
    if (size && size > (best?.size ?? 0)) {
      const line = long >= greet ? `Your mail got ${after.words < before.words ? 'shorter' : 'longer'}, and it stayed that way.` : `You ${after.greets < before.greets ? 'stopped opening' : 'began to open'} with a greeting, and it stayed that way.`;
      best = { shift: { from, before, after, line }, size };
    }
  }
  return best?.shift;
}

/** The lines a mail ends with every time (a name, a title, a phone number) are a signature, not a voice: each is taken out. */
export function withoutSignature(list: readonly Sent[]): Sent[] {
  const mail = list.filter((m) => m.channel === 'email');
  const seen = new Map<string, number>();
  const lines = (m: Sent): string[] => m.words.split('\n').map((l) => l.trim()).filter(Boolean);
  for (const m of mail) for (const l of new Set(lines(m).slice(-8))) seen.set(l, (seen.get(l) ?? 0) + 1);
  const least = Math.max(5, mail.length * 0.2);
  const sign = new Set([...seen].filter(([l, n]) => n >= least && !/^(?:thanks|thank you|best|regards|cheers)\b/i.test(l)).map(([l]) => l));
  return list.map((m) => (m.channel === 'email' ? { ...m, words: lines(m).filter((l) => !sign.has(l)).join('\n') } : m)).filter((m) => count(m.words) > 0);
}

/** A sample spread over the whole time, what they edited first. */
export function sampleOf<T extends Sorted>(list: readonly T[], most: number): T[] {
  const rank: Record<How, number> = { edited: 0, typed: 1, asis: 2, ai: 3 };
  const by = [...list].sort((a, b) => a.at.localeCompare(b.at));
  const take = (xs: readonly T[], n: number): T[] => (xs.length <= n ? [...xs] : Array.from({ length: n }, (_, i) => xs[Math.floor(((i + 0.5) * xs.length) / n)]!));
  const out: T[] = [];
  for (const how of Object.keys(rank).sort((a, b) => rank[a as How] - rank[b as How]) as How[]) {
    const left = most - out.length;
    if (left <= 0) break;
    out.push(...take(by.filter((m) => m.how === how), how === 'edited' ? Math.ceil(left / 2) : left));
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
