/**
 * People as a page names them. Records, items, and sentences name a person
 * by an address, which stays the identity everywhere it is stored. A page
 * shows the name that person goes by, from the organization's names the
 * frame carries. An address with no name behind it shows its name part.
 */
import { agentTitle, type AgentShown } from '../../../hub/src/auth/agent-shown.ts';
import type { Prefs } from '../../../hub/src/prefs/model.ts';
import { namesIn, normalAddress, type Who } from '../../../hub/src/auth/address.ts';

export { normalAddress };

export type NameShow = Prefs['names.show'];

let known: ReadonlyMap<string, string> = new Map();
let photos: ReadonlyMap<string, string> = new Map();
let accounts: ReadonlyMap<string, string> = new Map();
let show: NameShow = 'full';
let reader: string | undefined;

/** The organization's names and photos, how the reader asked people to read in rows, and who the reader is, by id. */
export function setPeople(names: Readonly<Record<string, string>>, how: NameShow, faces: Readonly<Record<string, string>> = {}, ids: Readonly<Record<string, string>> = {}, me?: string): void {
  known = new Map(Object.entries(names));
  photos = new Map(Object.entries(faces));
  accounts = new Map(Object.entries(ids));
  show = how;
  reader = me;
}

/** The address a person goes by: theirs, or their account's by their id; undefined for words that name no one the hub knows. */
const addressOf = (who: Who): string | undefined => (typeof who === 'string' ? who : who.id ? accounts.get(who.id) : undefined);

/** Where a person's photo is, when they keep one. */
export function photoOf(who: Who): string | undefined {
  const a = addressOf(who);
  return a ? photos.get(a) : undefined;
}

/** Whether a page's word for someone is a team's, `team:<slug>`. */
export const isTeam = (who: Who): boolean => (typeof who === 'string' ? who : who.name).startsWith('team:');

/** The name a person goes by: their address's, from the organization's names, else the one the page gave; a team's own name, from `team:<slug>`. */
export function whoName(who: Who): string {
  const a = addressOf(who);
  const said = typeof who === 'string' ? who : who.name;
  return (a && known.get(a)) || (said === who || isTeam(who) ? nameOf(said) : said);
}

/** An agent as the reader reads it: "Claude, for you". */
export const agentWords = (a: AgentShown): string => agentTitle(a, reader, whoName);

/** How the reader reads people in rows. */
export const nameShow = (): NameShow => show;

/** The name a person goes by, from an address (or `person:<address>`); a team by its own name, from `team:<slug>`; any other name stays as written. */
export function nameOf(raw: string): string {
  const a = normalAddress(raw);
  if (!a) return known.get(raw) ?? raw;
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

/**
 * Every person the organization names, once each, by the address their
 * account goes by, sorted by name: the choices a picker offers. A person
 * known by several addresses is still one choice; the hub reads any of
 * their addresses as them.
 */
export function everyone(): readonly { readonly address: string; readonly name: string }[] {
  const main = accounts.size ? new Set(accounts.values()) : undefined;
  return [...known]
    .filter(([address]) => !main || main.has(address))
    .map(([address, name]) => ({ address, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
