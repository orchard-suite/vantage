/**
 * The words of a press on Start that covers several items: which start at
 * once, which wait for a yes from someone who may start builders in their
 * space (VAN-2045), and whom it asks. The button says it before the
 * press. Pure, so a page and the app say the same thing.
 */

/** What one press on Start does to the items it covers. */
export interface StartSplit {
  /** How many start in the reader's own name. */
  readonly mine: number;
  /** How many wait for a yes. */
  readonly asks: number;
  /** Whose yes, one line for each space asked. */
  readonly who: readonly string[];
  /** How many the reader may neither start nor ask for. */
  readonly not: number;
}

/** The split of some items, each with whose yes it waits for, or `no` for one the reader only reads. */
export function splitOf(items: readonly { readonly yes?: string | undefined; readonly no?: boolean | undefined }[]): StartSplit {
  const asked = items.filter((i) => !i.no && i.yes !== undefined);
  return { mine: items.filter((i) => !i.no && i.yes === undefined).length, asks: asked.length, who: [...new Set(asked.map((i) => i.yes!))], not: items.filter((i) => i.no).length };
}

/** Whom a split asks, in a sentence: the one space's people, or others where it asks in more than one. */
export const askedWho = (s: Pick<StartSplit, 'who'>): string => (s.who.length === 1 ? s.who[0]! : 'others');

/** What the button says: Start 7; Start 5, ask Ada for 2; Ask Ada to start 7. */
export const startWords = (s: StartSplit): string => (!s.asks ? `Start ${s.mine}` : s.mine ? `Start ${s.mine}, ask ${askedWho(s)} for ${s.asks}` : `Ask ${askedWho(s)} to start ${s.asks}`);

/** What the press did, in a sentence. */
export const startedWords = (s: Pick<StartSplit, 'mine' | 'asks' | 'who'>): string => [...(s.mine || !s.asks ? [`${s.mine} started.`] : []), ...(s.asks ? [`${s.asks} ${s.asks === 1 ? 'waits' : 'wait'} for a yes from ${s.who.join(', and from ')}.`] : [])].join(' ');
