/**
 * What Sprout made, as cards in the conversation (VAN-5042 point 11): each
 * thing a hub tool says it created or saved, read from the tool's answer,
 * once per thing in a run of steps (the last save wins). The card names the
 * thing and links to it; its text stays on the thing. Beside the cards,
 * one line links each thing the steps read, so an answer always shows what
 * it rests on (VANW-151).
 */
import { madeThings, type MadeThing } from '../../../../hub/src/text/change-lines.ts';
import { readThings, type ReadThing } from '../../../../hub/src/text/read-lines.ts';
import { resolveToolCall } from '../work-log/entry.ts';
import type { WorkSource } from './work-rows.ts';

export interface MadeRow {
  readonly kind: 'made';
  readonly id: string;
  readonly at: string;
  readonly thing: MadeThing;
  /** The thing's page in this app. */
  readonly href: string;
}

/** What the steps read, as one line of links under them (VANW-151): every thing a hub read or find answered, once each. */
export interface ReadRow {
  readonly kind: 'read';
  readonly id: string;
  readonly at: string;
  readonly things: readonly (ReadThing & { readonly href: string })[];
}

/** The hub tools whose answers name what they read. */
const READS = new Set(['vantage_read', 'vantage_find']);

/** The page a link names, as this app routes it. */
function pathOf(link: string): string {
  try {
    const u = new URL(link);
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return link;
  }
}

/** A card for each thing the steps made, in the order each was last saved. */
export function madeRowsOf(group: readonly WorkSource[]): MadeRow[] {
  const by = new Map<string, MadeRow>();
  for (const entry of group) {
    if (entry.kind !== 'tool' || !entry.ended || entry.ended.error || !resolveToolCall(entry.name, entry.input).hub) continue;
    for (const thing of madeThings(entry.ended.output)) {
      const was = by.get(thing.address);
      by.delete(thing.address);
      // A record made and then saved in one run is still one it made.
      const verb = was?.thing.verb === 'created' ? 'created' : thing.verb;
      by.set(thing.address, { kind: 'made', id: `made:${entry.id}:${thing.address}`, at: entry.at, thing: { ...thing, verb, ...(was?.thing.title && !thing.title ? { title: was.thing.title } : {}) }, href: pathOf(thing.link) });
    }
  }
  return [...by.values()];
}

/** One line for what the steps read, or none when they read nothing of the hub's. */
export function readRowOf(group: readonly WorkSource[]): ReadRow | undefined {
  const by = new Map<string, ReadThing & { readonly href: string }>();
  let first: WorkSource | undefined;
  for (const entry of group) {
    if (entry.kind !== 'tool' || !entry.ended || entry.ended.error) continue;
    const call = resolveToolCall(entry.name, entry.input);
    if (!call.hub || !READS.has(call.toolName)) continue;
    first ??= entry;
    for (const t of readThings(entry.ended.output)) if (!by.has(t.link)) by.set(t.link, { ...t, href: pathOf(t.link) });
  }
  return first && by.size ? { kind: 'read', id: `read:${first.id}`, at: first.at, things: [...by.values()] } : undefined;
}
