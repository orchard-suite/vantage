/**
 * The shape of a turn's things (the `turn.things` event, turn-things.ts),
 * and its check, for the contract the app and the server share. It imports
 * nothing, as the contract imports nothing of the server.
 */

/** One thing a search turned up. A match is no proof: nothing says it was opened. */
export interface Match {
  readonly title: string;
  /** What kind of thing it is, in plain words: Firewall rule. */
  readonly what?: string;
  readonly address?: string;
  readonly link?: string;
}

/** What an answer rests on, or could not (sources.ts): a thing read, a search and what it turned up, or an app that did not answer. */
export interface Source {
  readonly how: 'read' | 'search' | 'missed';
  /** The app it is in: `vantage`, `outlook`, `web`, or the name its tools have. */
  readonly app: string;
  /** The app as a person names it. */
  readonly name: string;
  /** What was read, the words searched for, or what was looked for. */
  readonly title: string;
  /** What kind of thing it is, in plain words: Email, Query, Work item. */
  readonly what?: string;
  /** A web page's site: `example.com`. */
  readonly site?: string;
  /** A file's name, which says its type. */
  readonly file?: string;
  /** Its key or address, where the tool names one: only Copy ID gives it. */
  readonly address?: string;
  /** Its page, where the tool gives one. */
  readonly link?: string;
  /** The version read, where the app can say whether it changed since. */
  readonly version?: string;
  /** The call that read it, whose answer the peek shows, and which of the things in that answer it is. */
  readonly call: string;
  readonly part?: number;
  readonly at: string;
  /** How many matches a search had, the first of them, and how many the turn opened. */
  readonly count?: number;
  readonly matches?: readonly Match[];
  readonly opened?: number;
  /** Why an app did not answer, and what mends it: the person's sign-in, another try, or nothing they can do. */
  readonly why?: string;
  readonly mend?: 'sign-in' | 'retry';
  readonly signIn?: string;
}

/** A fact's mark that holds (fact-marks.ts): the exact words it gave, the source whose answer has them, and the call that answer came by where it is not the source's own. */
export interface HeldMark {
  readonly says: string;
  readonly source: number;
  readonly call?: string;
}

/** Where a key a turn named opens, and what it is called (the hub's KeyLink, with what kind of thing it is). */
export interface TurnLink {
  readonly url: string;
  readonly title?: string;
  readonly aside?: string;
  readonly kind: 'item' | 'record' | 'term';
}

/** One thing a step made or saved, as the hub noted it when it wrote it (made.ts); its card names it and links to it, never its text. */
export interface MadeThing {
  /** `created` for a new record or file; a document says `saved` whether it was new or not. */
  readonly verb: 'created' | 'saved';
  /** `workspace/document`, a record's key, or `files/<id>`. */
  readonly address: string;
  /** The version the change saved, where it has one. */
  readonly version?: string;
  /** A record's or a new file's title. */
  readonly title?: string;
  /** The thing's page on the hub. */
  readonly link: string;
  /** The words of a message sent to another chat (chat-send.ts), whose address is `chats/<id>`. */
  readonly says?: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Whether a value is a whole made thing. */
export const isMadeThing = (v: unknown): v is MadeThing =>
  isObject(v) && (v['verb'] === 'created' || v['verb'] === 'saved') && typeof v['address'] === 'string' && typeof v['link'] === 'string' && (v['version'] === undefined || typeof v['version'] === 'string') && (v['title'] === undefined || typeof v['title'] === 'string') && (v['says'] === undefined || typeof v['says'] === 'string');

const HOW: ReadonlySet<unknown> = new Set(['read', 'search', 'missed']);
const isSource = (v: unknown): v is Source => isObject(v) && HOW.has(v['how']) && ['app', 'name', 'title', 'call', 'at'].every((k) => typeof v[k] === 'string') && (v['matches'] === undefined || Array.isArray(v['matches']));

/** The sources that are whole, by their own place in the list: one from before a source named its app is left out, and a mark's number still finds its own. */
export const sourcesIn = (things: { readonly sources: readonly unknown[] }): (Source | undefined)[] => things.sources.map((s) => (isSource(s) ? s : undefined));

/** Whether a `turn.things` event's body is whole. */
export function isTurnThings(o: Record<string, unknown>): boolean {
  const { sources, links, asks, marks } = o;
  return (
    typeof o['turn'] === 'string' &&
    Array.isArray(sources) &&
    isObject(links) &&
    Object.values(links).every((l) => isObject(l) && typeof l['url'] === 'string') &&
    Array.isArray(asks) &&
    asks.every((k: unknown) => typeof k === 'string') &&
    (marks === undefined || (Array.isArray(marks) && marks.every((m: unknown) => isObject(m) && typeof m['says'] === 'string' && typeof m['source'] === 'number')))
  );
}
