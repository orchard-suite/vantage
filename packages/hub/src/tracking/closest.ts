/**
 * How close one text is to many, by the words they share. The words are
 * stems, which the database makes, so "refunds" meets "refund". A word few
 * of the texts hold says more than one many do. A text is close when it
 * holds enough of what was asked, and the asked words count more in its
 * name than in what stands under it. A text whose whole name was asked for
 * is close too: "Get a refund" for a refund to a gift card. Pure, so each kind of thing that may
 * answer a request is judged by the one rule.
 */

/** Words that ask, and say nothing of what for. */
const ASKING = new Set(['abl', 'add', 'allow', 'anyth', 'can', 'could', 'get', 'help', 'issu', 'know', 'like', 'make', 'need', 'new', 'one', 'person', 'peopl', 'pleas', 'problem', 'request', 'someth', 'support', 'thank', 'thing', 'tri', 'use', 'want', 'way', 'work', 'would']);

/** The stems that can say what a text is about: words of three letters or more, each once, never a number or a path. */
export const telling = (stems: readonly string[]): string[] => [...new Set(stems)].filter((w) => /^\p{L}{3,}$/u.test(w) && !ASKING.has(w));

/** One part of a text: its stems, and what a word found there counts, up to 1. */
export interface Said {
  readonly stems: readonly string[];
  readonly counts: number;
}

/** The least share of what was asked a text must hold to be shown, from 0 to 1. */
const CLOSE = 0.4;

/** What was asked: the stems of its title, and of what was written under it. */
export interface Asked {
  readonly title: readonly string[];
  readonly body: readonly string[];
}

/** The texts closest to what was asked, the closest first. What each says starts with its name. One shared word is enough only where one was asked, or where it is the whole of a text's name. */
export function closest<T>(asked: Asked, from: readonly { readonly it: T; readonly says: readonly Said[] }[], most: number): T[] {
  const title = telling(asked.title);
  const all = [...new Set([...title, ...telling(asked.body)])];
  if (!all.length) return [];
  const texts = from.map((f) => {
    const counts = new Map<string, number>();
    for (const s of f.says) for (const w of s.stems) counts.set(w, Math.max(counts.get(w) ?? 0, s.counts));
    const name = telling(f.says[0]?.stems ?? []);
    return { it: f.it, counts, named: name.length > 0 && name.every((w) => title.includes(w)) };
  });
  // A word no text holds weighs as one a single text does: it is news, and never a reason to show nothing.
  const weight = new Map(all.map((w) => [w, Math.log(1 + texts.length / (Math.max(1, texts.filter((t) => t.counts.has(w)).length) + 0.5))]));
  const share = (words: readonly string[], counts: ReadonlyMap<string, number>): number => {
    const whole = words.reduce((s, w) => s + weight.get(w)!, 0);
    return whole ? words.reduce((s, w) => s + weight.get(w)! * (counts.get(w) ?? 0), 0) / whole : 0;
  };
  const found = texts.flatMap(({ it, counts, named }) => {
    if (!named && all.filter((w) => counts.has(w)).length < Math.min(2, all.length)) return [];
    const near = Math.max(share(title, counts), share(all, counts));
    return named || near >= CLOSE ? [{ it, near }] : [];
  });
  return found.sort((a, b) => b.near - a.near).slice(0, most).map((f) => f.it);
}
