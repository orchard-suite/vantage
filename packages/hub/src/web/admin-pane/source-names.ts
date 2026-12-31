/**
 * What a source of instructions and tools is called, and which entry of the
 * shed is the organization itself (VAN-5048). The page, a person's page, and
 * the text all name a source here, so one never reads two ways.
 */
import { slug } from '@vantage/model';
import { normalAddress } from '../../auth/address.ts';
import type { Scope } from '../../scopes/repo.ts';
import { labelOf, personAt, type People } from '../../shared/facts.ts';
import { unitNames } from '../../toolshed/words.ts';
import { titled } from './facts.ts';

/** A unit of the shed as the organization's tree has it. */
export interface Unit {
  readonly id: string;
  readonly name: string;
  readonly top: boolean;
}

/** What a unit of the shed is called, and its scope where the organization's tree has it: by its name, by its id, or by its name written as an id is, where only one unit is written so. */
export function unitsOf(scopes: readonly Scope[]): (unit: string) => Unit | undefined {
  const by = new Map([...unitNames(scopes)].map(([id, name]) => [name, id]));
  const tree = new Map(scopes.map((s) => [s.id, s]));
  const written = new Map<string, Scope | null>();
  for (const s of scopes) written.set(slug(s.name), written.has(slug(s.name)) ? null : s);
  return (unit) => {
    const s = tree.get(by.get(unit) ?? unit) ?? written.get(slug(unit));
    return s ? { id: s.id, name: s.name, top: s.kind === 'organization' } : undefined;
  };
}

interface Placed {
  readonly name: string;
  readonly unit: string;
  readonly above: readonly string[];
  readonly layer?: string | undefined;
}

/** The entry that is the organization itself, whose tools stand with the organization's own words. One with words of its own is a source beside it. */
export const rootOf = <T extends Placed>(entries: readonly T[], unit: (name: string) => Unit | undefined): T | undefined => entries.find((e) => !e.above.length && !e.layer && (unit(e.unit)?.top ?? false));

interface Called extends Placed {
  readonly title?: string;
  /** Whose own tools these are, by address. */
  readonly person?: string;
}

/** Whose alone an entry is, by address: as the shed says it, or where its name is an address. */
export const personOfEntry = (e: Called): string | undefined => normalAddress(e.person) ?? normalAddress(e.name);

/**
 * What each entry is called, by its name in the shed: the title the shed
 * gives it, the person whose own it is, the unit it stands for where it is
 * the only entry that does, and else its own name in words. No two read the
 * same, and none reads as the organization's own row does.
 */
export function namesOf(entries: readonly Called[], unit: (name: string) => Unit | undefined, folk: People, organization: string): ReadonlyMap<string, string> {
  const of = (e: Called): string => {
    if (e.title) return e.title;
    const address = personOfEntry(e);
    if (address) {
      const who = personAt(folk, address);
      return who ? (who.displayName ?? labelOf(who)) : address;
    }
    const place = unit(e.unit);
    return place && !place.top && entries.filter((o) => unit(o.unit)?.id === place.id).length === 1 ? place.name : titled(e.name);
  };
  const root = rootOf(entries, unit);
  const taken = new Set([slug(organization)]);
  const out = new Map<string, string>();
  for (const e of entries) {
    if (e === root) continue;
    const said = of(e);
    const name = !taken.has(slug(said)) ? said : slug(said) === slug(organization) ? `More from ${organization}` : `${said} (${e.name})`;
    taken.add(slug(name));
    out.set(e.name, name);
  }
  return out;
}
