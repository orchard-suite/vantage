/**
 * "What we do when" (VAN-3223): a desk's short lists of steps, one for each
 * thing that keeps coming back. A list may belong to some types of request,
 * a step is one of a few kinds, and a ticket finds its own list by its type
 * and its words. Pure, so the page that writes one and the hub that keeps
 * it hold it to the same rules.
 */
import { lengths } from './words.ts';

export type StepKind = 'do' | 'ask' | 'reply' | 'call' | 'later';

/** What a step asks of whoever works the ticket. A new kind is a line here, for every desk. */
export const STEP_KINDS: readonly { readonly id: StepKind; readonly label: string }[] = [
  { id: 'do', label: 'Do it' },
  { id: 'ask', label: 'Ask, and write down the answer' },
  { id: 'reply', label: 'Say it in the reply' },
  { id: 'call', label: 'Call someone' },
  { id: 'later', label: 'Come back to it later' },
];

export const MORNING = 'morning';
/** When a ticket comes back for a later step. */
export const LATERS: readonly { readonly value: string; readonly label: string }[] = [{ value: MORNING, label: 'The next morning' }, ...lengths('1h', '2h', '4h', '1d', '2d', '5d').map((l) => ({ value: l.value, label: `In ${l.label}` }))];

export interface PlayStep {
  /** Stays the same while the words change, so a tick stays with its step. */
  readonly id: string;
  readonly kind: StepKind;
  readonly text: string;
  /** The page a step opens, and what that page is, such as "the order form". */
  readonly link?: string;
  readonly opens?: string;
  /** Whom to call, and on what number. */
  readonly who?: string;
  readonly phone?: string;
  /** When the ticket comes back for it. */
  readonly when?: string;
}

/** A step as it is sent: what was left empty may be there and undefined. */
export type SentStep = Pick<PlayStep, 'id' | 'kind' | 'text'> & { readonly [K in 'link' | 'opens' | 'who' | 'phone' | 'when']?: string | undefined };

/** What a list says, beside its id. */
export interface PlayBody {
  /** What goes wrong, as it follows the word "when": "A till will not open". */
  readonly title: string;
  /** The types of request it is for, by name; any of them when empty. */
  readonly types: readonly string[];
  readonly steps: readonly PlayStep[];
}

export interface Play extends PlayBody {
  readonly id: string;
}

export const PLAY_MAX = { plays: 100, steps: 20, title: 80, text: 200, line: 80, link: 500 } as const;

/** What a link may fill in from the ticket it is opened on. */
export const FILLS = ['ticket', 'title', 'name', 'email'] as const;
export type Filled = Readonly<Record<(typeof FILLS)[number], string>>;
const FILL = new RegExp(`\\{(${FILLS.join('|')})\\}`, 'g');

/** A step's link on one ticket, its blanks filled in. */
export const filledLink = (link: string, by: Filled): string => link.replace(FILL, (_, k: keyof Filled) => encodeURIComponent(by[k]));

/** What a phone dials for a number as people write it. */
export const dialled = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, '')}`;

/** The small line under a step nobody did yet. */
export function stepNote(s: PlayStep): string {
  switch (s.kind) {
    case 'do':
      return s.link ? `Opens ${s.opens ?? 'a page'}${s.link.search(FILL) >= 0 ? ', filled in' : ''}` : '';
    case 'ask':
      return 'Write down what they say';
    case 'reply':
      return 'In your reply';
    case 'call':
      return [s.who, s.phone].filter(Boolean).join(', ');
    case 'later': {
      const label = LATERS.find((l) => l.value === s.when)?.label ?? LATERS[0]!.label;
      return `Comes back to you ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
    }
  }
}

/** A title as it follows the word "when": a name in capitals stays as it is. */
export const whenWords = (title: string): string => (/^\p{Lu}(?!\p{Lu}|\d)/u.test(title) ? title.charAt(0).toLowerCase() + title.slice(1) : title);

/** A list in a few words: whom it starts by calling, or how long it is. */
export function playShort(p: PlayBody): string {
  const [first] = p.steps;
  return first?.kind === 'call' && first.who ? `Call ${first.who} first` : `${p.steps.length} step${p.steps.length === 1 ? '' : 's'}`;
}

/** Words that say nothing of what a ticket is about. */
const SMALL = new Set('a an and are as at be but by can cannot did do does for from has have how i if in is it its me my no not of on or our out so that the their them they this to was we what when which who will with you your'.split(' '));
/** A word with its ending off, so "tills" meets "till" and "printing" meets "print". */
const stem = (w: string): string => w.replace(/(?:ing|ed|es|s)$/, (end) => (w.length - end.length < 3 ? end : ''));
const wordsOf = (text: string): ReadonlySet<string> => new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !SMALL.has(w)).map(stem));

export interface Fits {
  /** The one list that fits; none when two do as well, or none does. */
  readonly best?: Play;
  /** Every list it may follow, the closest first. */
  readonly all: readonly Play[];
}

/**
 * The lists a ticket may follow. One is its own when at least half of what
 * the list is about is in the ticket, some of it in its title, and no other
 * list is as close. The only list of its type is its own with no word in
 * common.
 */
export function playsFor(plays: readonly Play[], t: { readonly type: string | undefined; readonly title: string; readonly body: string }): Fits {
  const [title, body] = [wordsOf(t.title), wordsOf(t.body)];
  const scored = plays
    .filter((p) => !p.types.length || (t.type !== undefined && p.types.includes(t.type)))
    .map((p) => {
      const words = [...wordsOf(p.title)];
      const inTitle = words.filter((w) => title.has(w)).length;
      const inBody = words.filter((w) => !title.has(w) && body.has(w)).length;
      return { p, score: words.length ? (inTitle + inBody / 2) / words.length : 0, sure: inTitle > 0 && (inTitle + inBody) * 2 >= words.length };
    })
    .sort((a, b) => b.score - a.score || a.p.title.localeCompare(b.p.title));
  const all = scored.map((x) => x.p);
  const [first, second] = scored;
  if (first?.sure && first.score !== second?.score) return { best: first.p, all };
  const own = scored.filter((x) => x.p.types.length);
  return own.length === 1 && scored.length === 1 ? { best: own[0]!.p, all } : { all };
}
