/** An address as a person is known by, and the addresses inside a sentence: pure, so a page in the browser reads them as the hub does. */

declare const personAddress: unique symbol;

/** An address the hub keys a person by, normal: what a page names a person by, so their name and face come from one place. Only normalAddress makes one. */
export type PersonAddress = string & { readonly [personAddress]: true };

/**
 * Who a page draws: a person by their address, or by their id in the hub
 * with the name the page already has for them, or, for words that name
 * no one the hub knows (a team, a tracker account), only the name. A bare
 * string is none of them, so a page cannot pass a name where it meant a
 * person.
 */
export type Who = PersonAddress | { readonly id?: string; readonly name: string };

/** An address as the hub keys it: lower case, a `person:` prefix dropped; undefined when it is no address. */
export function normalAddress(raw: string | null | undefined): PersonAddress | undefined {
  const a = raw?.trim().replace(/^person:/i, '').toLowerCase();
  return a && /^[^\s@:]+@[^\s@:]+$/.test(a) ? (a as PersonAddress) : undefined;
}

/** A person as a page draws them: by their address when they have one, else by the name they go by. */
export const whoOf = (address: string | null | undefined, name: string): Who => normalAddress(address) ?? { name };

/** A person by their id in the hub, with the name the page has for them; null when there is no one. */
export const userWho = (id: string | null | undefined, name: string): Who => (id ? { id, name } : { name });

/** A person as a record or an item writes them: by their address when it is one, else only the words, such as a team's name. */
export const toWho = (raw: string): Who => normalAddress(raw) ?? { name: raw };

/** An address inside a sentence. */
const ADDRESS_IN_TEXT = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** Each address in a sentence as `as` names it: "by user@example.com" reads "by Avery Example". */
export const namesIn = (text: string, as: (address: string) => string): string => text.replace(ADDRESS_IN_TEXT, (a) => as(a));
