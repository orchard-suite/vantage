/**
 * The domains a person's session reads (ORC-0080 point 7). A domain is one
 * name with two halves: its words, a layer kept here, and its tools, the
 * Toolshed pack of the same name. Who reads a domain's words is who holds
 * that pack, as Toolshed's rings say: the hub keeps no member list of its
 * own. A space may name the domains its work needs; a session in it reads
 * those the person holds. A session in a space that names none, or in no
 * space, reads every domain the person holds.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { holding } from '../toolshed/packs.ts';
import { liveDomains } from './layers.ts';

/** A domain's name: lowercase words joined by hyphens, as a pack's name is. */
export const DOMAIN_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** One domain's live words, as a session reads them. */
export interface DomainWords {
  readonly name: string;
  readonly version: number;
  readonly text: string;
}

/** The domains a space names in its settings, in its order; undefined where it names none, and an empty list where it names an empty one. */
export function spaceDomains(settings: Readonly<Record<string, unknown>>): string[] | undefined {
  const v = settings['domains'];
  return Array.isArray(v) ? v.filter((d): d is string => typeof d === 'string' && DOMAIN_NAME.test(d)) : undefined;
}

/** The names of the packs a person holds anywhere, as Toolshed says now; none where the hub reads no Toolshed or it does not answer. */
async function heldPacks(ctx: AppContext, p: Principal): Promise<Set<string>> {
  const who = await maybe<{ email: string | null }>(ctx.db, 'select email from users where id = $1', [p.userId]);
  const held = who?.email ? await holding(ctx.config, who.email) : undefined;
  if (!held || 'error' in held) return new Set();
  return new Set(held.on.flatMap((o) => o.packs.map((k) => k.pack)));
}

/**
 * The domain words a session of p's reads: those `named` lists, in its
 * order, when a space names its domains; else every domain with words,
 * by name. Either way, only the domains whose pack p holds.
 */
export async function domainWords(ctx: AppContext, p: Principal, named?: readonly string[]): Promise<DomainWords[]> {
  const live = await liveDomains(ctx.db, p.orgId);
  if (!live.size) return [];
  const held = await heldPacks(ctx, p);
  const names = named ?? [...live.keys()];
  return names.flatMap((name) => {
    const words = live.get(name);
    return words && held.has(name) ? [{ name, version: words.version, text: words.text.trim() }] : [];
  });
}
