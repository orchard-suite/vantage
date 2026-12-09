/**
 * The things a change made, read back from the lines `changeText` answers
 * (VAN-0005): one line per thing, `created` or `saved`, its address, the
 * version it saved when it has one, a record's title, and its page on the
 * hub. Sprout's conversation reads them to show a card for each thing it
 * made, never its text (VAN-5042 point 11). The words are `changeText`'s,
 * and its test holds this reader to them.
 */

export interface MadeThing {
  /** `created` for a new record; a document says `saved` whether it was new or not. */
  readonly verb: 'created' | 'saved';
  /** `workspace/document`, or a record's key. */
  readonly address: string;
  /** The version the change saved, for a document. */
  readonly version?: string;
  /** A record's title, as its line names it. */
  readonly title?: string;
  /** The thing's page on the hub. */
  readonly link: string;
}

const LINE = /^(created|saved) ([^\s:]+)(?:: (.*?)| version ([^\s.]+).*?| .*?)? (https?:\/\/\S+)$/;

/** Every thing a change's answer says it made or saved, in order; a refusal, a conflict, or an unchanged thing is none. */
export function madeThings(text: string): MadeThing[] {
  const out: MadeThing[] = [];
  for (const line of text.split('\n')) {
    const m = LINE.exec(line.trim());
    if (!m) continue;
    const [, verb, address, named, version, link] = m;
    const title = named?.trim() || undefined;
    out.push({ verb: verb as MadeThing['verb'], address: address!, link: link!, ...(version ? { version } : {}), ...(title ? { title } : {}) });
  }
  return out;
}
