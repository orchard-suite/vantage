/**
 * What Sprout made, as cards in the conversation (VAN-5042 point 11): each
 * thing a hub tool says it created or saved, read from the tool's answer,
 * once per thing in a run of steps (the last save wins). The card names the
 * thing and links to it; its text stays on the thing.
 */
import { madeThings, type MadeThing } from '../../../../hub/src/text/change-lines.ts';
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
