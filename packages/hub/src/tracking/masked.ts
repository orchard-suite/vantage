/**
 * What the hub kept out of an item for looking like a secret: values masked
 * in what a source brought in (VANW-909), values cut from what an app sent
 * for a person, and files it did not keep (VANW-1435). Each says the kind of
 * secret, never the secret, and what the item's people do about it.
 */
import type { Db } from '../db/db.ts';

/** Values shaped like a secret, masked before the item kept them. A source's say only how many. */
export interface MaskedEvent {
  readonly type: 'masked';
  readonly count: number;
  /** What each kind is called, such as `a GitHub token`, in what an app sent. */
  readonly kinds?: readonly string[];
  /** The text file they were in; none for the request's own words. */
  readonly file?: string;
}

/** Why a file an app sent was not kept: it held a secret, or nothing could read it to say it holds none. */
export type Withheld = 'secret' | 'type' | 'moving' | 'unread' | 'no-reader' | 'size';

/** A file an app sent that was deleted before anyone could open it. */
export interface WithheldEvent {
  readonly type: 'withheld';
  readonly file: string;
  readonly why: Withheld;
  readonly kinds?: readonly string[];
}

const listed = (kinds: readonly string[]): string => (kinds.length < 2 ? (kinds[0] ?? 'a secret') : `${kinds.slice(0, -1).join(', ')} and ${kinds[kinds.length - 1]}`);

/** What a `masked` event says: the item is flagged until the values are changed where they came from. */
export function maskedWords(d: Pick<MaskedEvent, 'count' | 'kinds' | 'file'>): string {
  const it = d.count === 1 ? 'it' : 'them';
  if (d.kinds?.length) return `cut ${listed(d.kinds)} out of ${d.file ?? 'the words sent'}; have ${it} changed where ${d.count === 1 ? 'it is' : 'they are'} used`;
  return `masked ${d.count === 1 ? 'a value' : `${d.count} values`} shaped like a secret that its source brought in; rotate ${it} where ${d.count === 1 ? 'it' : 'they'} came from`;
}

/** What a `withheld` event says: the file is gone, why, and what to do. */
export function withheldWords(d: Pick<WithheldEvent, 'file' | 'why' | 'kinds'>): string {
  switch (d.why) {
    case 'secret':
      return `deleted ${d.file}: it shows ${listed(d.kinds ?? [])}; have ${(d.kinds?.length ?? 1) > 1 ? 'them' : 'it'} changed, and ask for the file again without ${(d.kinds?.length ?? 1) > 1 ? 'them' : 'it'}`;
    case 'type':
      return `deleted ${d.file}: only a picture, a PDF, or plain text up to 2 MB can be read for secrets; ask for it as one of those`;
    case 'moving':
      return `deleted ${d.file}: a moving picture cannot be read for secrets; ask for a still one`;
    case 'unread':
      return `deleted ${d.file}: it could not be read for secrets; ask for it again as a picture`;
    case 'size':
      return `left out ${d.file}: a file that comes with a request is at most 10 MB; ask for it another way`;
    case 'no-reader':
      return `deleted ${d.file}: this hub has no renderer to read a picture or a PDF for secrets; an admin turns the renderer on`;
  }
}

/** What the hub kept out of an item, for its card: how many values, and each thing said once; none when it kept nothing out. */
export async function keptOut(db: Db, itemId: string): Promise<{ readonly masked: number; readonly secrets: string } | undefined> {
  const events = (await db.query<{ data: MaskedEvent | WithheldEvent }>("select data from item_events where item_id = $1 and type in ('masked', 'withheld') order by position", [itemId])).map((r) => r.data);
  if (!events.length) return undefined;
  const sourced = events.reduce((n, d) => (d.type === 'masked' && !d.kinds ? n + d.count : n), 0);
  const said = events.flatMap((d) => (d.type === 'withheld' ? [withheldWords(d)] : d.kinds ? [maskedWords(d)] : []));
  return {
    masked: events.reduce((n, d) => (d.type === 'masked' ? n + d.count : n), 0),
    secrets: [...(sourced ? [maskedWords({ count: sourced })] : []), ...new Set(said)].join('. '),
  };
}
