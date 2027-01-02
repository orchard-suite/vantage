/**
 * A desk's customers as its pages say them (VAN-5108): what each waits for,
 * how long, and who of the desk was last in touch. Pure, so the hub that
 * reads them and the page that draws them say the same words.
 */
import { thingHref, thingOf } from '../../tracking/thing-ref.ts';
import type { DeskRow } from '../rows.ts';

/** A customer: a thing of the catalog, `<kind>:<key>`, or one it does not know. */
export interface Customer {
  readonly key: string;
  readonly name: string;
}

/** Whoever asked and is in no catalog, and a number or a mail address nobody knows. No kind of a catalog holds a hyphen, so none is ever taken for a thing of one. */
const PERSON = 'hub-user:';
const NUMBER = 'phone-number:';
const ADDRESS = 'mail-address:';

export const personKey = (userId: string): string => `${PERSON}${userId}`;
export const numberKey = (number: string): string => `${NUMBER}${number}`;
export const addressKey = (address: string): string => `${ADDRESS}${address}`;

/** What a customer's key names. */
export function keyOf(key: string): { readonly is: 'person' | 'number' | 'address'; readonly id: string } | { readonly is: 'thing'; readonly kind: string; readonly key: string } | undefined {
  if (key.startsWith(PERSON)) return { is: 'person', id: key.slice(PERSON.length) };
  if (key.startsWith(NUMBER)) return { is: 'number', id: key.slice(NUMBER.length) };
  if (key.startsWith(ADDRESS)) return { is: 'address', id: key.slice(ADDRESS.length) };
  const thing = thingOf(`:${key}`);
  return thing ? { is: 'thing', ...thing } : undefined;
}

export const CUSTOMERS_PAGE = '/desk/customers';

/** A customer's page: the catalog's page of the thing, or the desk's own of someone the catalog does not know. */
export function customerHref(key: string): string {
  const k = keyOf(key);
  return k?.is === 'thing' ? thingHref(k) : `${CUSTOMERS_PAGE}/${encodeURIComponent(key)}`;
}

/** One customer on the list. */
export interface CustomerRow extends Customer {
  readonly tickets: number;
  readonly calls: number;
  readonly mails: number;
  /** The longest any of it has waited for the desk, in working milliseconds; none when nothing waits on the desk. */
  readonly wait?: number;
  /** All of that wait fell while the desk was closed. */
  readonly closed?: true;
  /** One of them is past its time. */
  readonly late?: true;
  /** Who of the desk last reached them, and how. */
  readonly last?: { readonly who: string; readonly me?: true; readonly at: string; readonly how: How };
  /** How often they called since then, when nobody answered more than one of those calls. */
  readonly again?: number;
}

export type How = 'call' | 'mail' | 'ticket';

/** How long ago someone must have been in touch to stand on the list with nothing open. */
export const LATELY_DAYS = 30;

/** Who needs the desk most first: whoever called again and again, then the longest wait, then what waits on them, then the latest in touch. */
export const byNeed = (a: CustomerRow, b: CustomerRow): number =>
  (b.again ?? 0) - (a.again ?? 0) || (b.wait ?? -1) - (a.wait ?? -1) || openOf(b) - openOf(a) || (b.last?.at ?? '').localeCompare(a.last?.at ?? '') || a.name.localeCompare(b.name);

export const openOf = (c: Pick<CustomerRow, 'tickets' | 'calls' | 'mails'>): number => c.tickets + c.calls + c.mails;

const some = (n: number, one: string, many: string): string[] => (n ? [`${n} ${n === 1 ? one : many}`] : []);

/** What a customer has open, in a few words. */
export const openText = (c: Pick<CustomerRow, 'tickets' | 'calls' | 'mails'>): string => [...some(c.tickets, 'ticket', 'tickets'), ...some(c.calls, 'call', 'calls'), ...some(c.mails, 'mail', 'mails')].join(', ') || 'Nothing';

/** One thing that happened between a customer and the desk. */
export interface Moment {
  readonly id: string;
  readonly kind: How;
  readonly at: string;
  readonly title: string;
  readonly href?: string;
  /** What else it says of itself, in whole sentences. */
  readonly says?: string;
  /** Nobody answered it. */
  readonly bad?: true;
}

/** One customer as the desk knows them: what is open now, and everything before it, the newest first. */
export interface CustomerStory extends Customer {
  /** Everything of theirs that is open, the one owed most first. */
  readonly open: readonly DeskRow[];
  readonly past: readonly Moment[];
  readonly last?: CustomerRow['last'];
  readonly again?: number;
  /** How many days back it reads. */
  readonly days: number;
  readonly dayHours: number;
}

/** Whose customer one ticket is, and what else they have open. */
export interface TicketCustomer extends Customer {
  readonly open: readonly DeskRow[];
  /** The one who asked called, and nobody has reached them yet. */
  readonly called?: { readonly at: string; readonly number: string };
}
