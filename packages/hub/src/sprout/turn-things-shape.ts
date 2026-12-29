/**
 * The shape of a turn's things (the `turn.things` event, turn-things.ts),
 * and its check, for the contract the app and the server share. It imports
 * nothing, as the contract imports nothing of the server.
 */

/** One thing a turn read or found (sources.ts). */
export interface Source {
  readonly title?: string;
  /** Its key or address, where the tool names one. */
  readonly address?: string;
  /** Its page, where the tool gives one. */
  readonly link?: string;
  /** The tool that read it, without its server's prefix. */
  readonly tool: string;
  /** Read when the tool opened it, found when it only turned up in a search. */
  readonly how: 'read' | 'found';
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

/** Whether a `turn.things` event's body is whole. */
export function isTurnThings(o: Record<string, unknown>): boolean {
  const sources = o['sources'];
  const links = o['links'];
  const asks = o['asks'];
  return (
    typeof o['turn'] === 'string' &&
    Array.isArray(sources) &&
    sources.every((x: unknown) => isObject(x) && typeof x['tool'] === 'string' && (x['how'] === 'read' || x['how'] === 'found')) &&
    isObject(links) &&
    Object.values(links).every((l) => isObject(l) && typeof l['url'] === 'string') &&
    Array.isArray(asks) &&
    asks.every((k: unknown) => typeof k === 'string')
  );
}
