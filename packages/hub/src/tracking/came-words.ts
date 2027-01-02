/**
 * How an item came in, as shapes and words with no read of their own, so
 * the page in the browser says it as the hub does (VAN-5039).
 */
import type { AskerStanding } from '../filers.ts';

/** How an item was filed. */
export type Way = 'app' | 'agent' | 'mail' | 'product' | 'hub' | 'script' | 'import' | 'system';

/** What the filing event keeps of it: the way, and for an agent the hub tool it called. */
export interface Came {
  readonly way: Way;
  readonly tool?: string;
  /** When a customer's mail came in, which is when they asked, whenever it was filed (VAN-3224). */
  readonly at?: string;
}

/** How an item was filed, and by whom, as its page and its text say it. */
export interface Filing {
  /** The way in, in plain words, as they follow the asker's name. */
  readonly how?: string;
  /** How its asker stands in its space now (VAN-2027). */
  readonly stands?: AskerStanding;
  /** Who filed it, when they filed it for its asker (VAN-3155). */
  readonly filedBy?: string;
  /** Its asker is known by an address alone: they have never signed in, and hear by mail. */
  readonly unmet?: true;
  /** The reader is who asked. */
  readonly mine?: true;
  /** Whether its words are still the asker's, or someone else changed them since; absent for the reader's own. */
  readonly words?: 'theirs' | 'changed';
  /** Its owner has it to decide, or had it to decide: a request, or work that still sits in its inbox. Work its own team filed is asked of nobody (VAN-3214). */
  readonly routed?: 'to-decide' | 'decided';
}

/** The way in as words a person reads, after "Filed by Priya Shah". */
export function howText(c: Came, names: { readonly mine?: boolean; readonly agent?: string | undefined; readonly product?: string | undefined }): string | undefined {
  const whose = names.mine ? 'your' : 'their';
  switch (c.way) {
    case 'app':
      return 'in the app';
    case 'agent':
      return `through ${whose} agent${names.agent ? ` ${names.agent}` : ''}${c.tool ? `, with ${c.tool}` : ''}`;
    case 'mail':
      return 'by mail';
    case 'product':
      return names.product ? `through ${names.product}` : 'through another product';
    case 'hub':
      return 'from another hub';
    case 'script':
      return `by a script with ${whose} key`;
    // The ticket it came from says it already.
    case 'import':
    case 'system':
      return undefined;
  }
}

/** How an asker stands in a space, with their group there when it has one, as the item's header says it. */
export function standsText(stands: AskerStanding, lane?: string): string {
  // Their manager's group there is the manager's alone, so the standing says it all.
  if (stands === 'manager') return "This person's manager";
  const said = { member: 'A member of this space', stakeholder: 'A stakeholder of this space', filer: 'Not a member of this space', admin: 'A Platform admin', neither: 'No longer able to file here' }[stands];
  return lane ? `${said}, in the ${lane} group` : said;
}

/** Who asked for the item a card is about, for one its reader did not file (VAN-5039). */
export interface AskedFor {
  readonly who: string;
  /** The day they filed it, as a person says it. */
  readonly on: string;
  readonly how?: string;
  readonly stands?: string;
  readonly words?: 'theirs' | 'changed';
  /** Its owner has it to decide, and is the reader or not. */
  readonly routed?: 'reader' | 'owner';
}
