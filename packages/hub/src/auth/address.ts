/** An address as a person is known by, and the addresses inside a sentence: pure, so a page in the browser reads them as the hub does. */

/** An address as the hub keys it: lower case, a `person:` prefix dropped; undefined when it is no address. */
export function normalAddress(raw: string | null | undefined): string | undefined {
  const a = raw?.trim().replace(/^person:/i, '').toLowerCase();
  return a && /^[^\s@:]+@[^\s@:]+$/.test(a) ? a : undefined;
}

/** An address inside a sentence. */
const ADDRESS_IN_TEXT = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** Each address in a sentence as `as` names it: "by user@example.com" reads "by Avery Example". */
export const namesIn = (text: string, as: (address: string) => string): string => text.replace(ADDRESS_IN_TEXT, (a) => as(a));
