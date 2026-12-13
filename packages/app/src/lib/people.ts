/**
 * People as a page names them. Records, items, and sentences name a person
 * by an address, which stays the identity everywhere it is stored. A page
 * shows the name that person goes by, from the organization's names the
 * frame carries. An address with no name behind it shows its name part.
 */
import type { Prefs } from '../../../hub/src/prefs/model.ts';
import { namesIn, normalAddress } from '../../../hub/src/auth/address.ts';

export { normalAddress };

export type NameShow = Prefs['names.show'];

let known: ReadonlyMap<string, string> = new Map();
let photos: ReadonlyMap<string, string> = new Map();
let show: NameShow = 'full';

/** The organization's names and photos, and how the reader asked people to read in rows. */
export function setPeople(names: Readonly<Record<string, string>>, how: NameShow, faces: Readonly<Record<string, string>> = {}): void {
  known = new Map(Object.entries(names));
  photos = new Map(Object.entries(faces));
  show = how;
}

/** Where a person's photo is, from an address (or `person:<address>`), or the name they go by when it is theirs alone; undefined when they keep none. */
export function photoOf(raw: string): string | undefined {
  return photos.get(normalAddress(raw) ?? raw.trim());
}

/** How the reader reads people in rows. */
export const nameShow = (): NameShow => show;

/** The name a person goes by, from an address (or `person:<address>`); any other name stays as written. */
export function nameOf(raw: string): string {
  const a = normalAddress(raw);
  if (!a) return raw;
  return known.get(a) ?? raw.replace(/^person:/i, '').split('@')[0]!;
}

/** Each address in a sentence as the name its person goes by: "by user@example.com" reads "by Avery Example". */
export const named = (text: string): string => namesIn(text, nameOf);

/** An agent's label without whom it works for: the reader is the one it works for. */
export const forWhom = (text: string): string => text.replace(/ for [^\s@]+@[^\s,.:;]+(\.[^\s,.:;]+)*/g, '');

/** Up to two initials: "Ada Example" is AE, "local-developer" is LD. */
export function initials(name: string): string {
  const words = name.split(/[\s._@-]+/).filter(Boolean);
  const letters = (words.length > 1 ? [words[0]!, words[1]!] : [name]).map((w) => w[0] ?? '');
  return (words.length > 1 ? letters.join('') : name.slice(0, 2)).toUpperCase();
}

/** Every person the organization names, by address, sorted by name: the choices a picker offers. */
export function everyone(): readonly { readonly address: string; readonly name: string }[] {
  return [...known].map(([address, name]) => ({ address, name })).sort((a, b) => a.name.localeCompare(b.name));
}
