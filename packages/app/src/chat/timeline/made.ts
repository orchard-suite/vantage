/**
 * What Sprout made, as cards in the conversation (VAN-5042 point 11): each
 * thing the hub noted a step created or saved, once per thing in a run of
 * steps (the last save wins). The card names the thing and links to it;
 * its text stays on the thing. Under a turn's
 * answer, one line links each thing the turn read or found, as the hub
 * kept them when it ended (turn.things), so an answer always shows what it
 * rests on (VANW-151).
 */
import { madeThings, type MadeThing } from '../../../../hub/src/text/change-lines.ts';
import type { Source } from '../../../../hub/src/sprout/contract.ts';
import type { TurnThings } from '../state/conversation.ts';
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

/** What a turn read or found, as one line of links under its answer (VANW-151). A thing with no page is its name alone. */
export interface ReadRow {
  readonly kind: 'read';
  readonly id: string;
  readonly at: string;
  readonly things: readonly (Source & { readonly href?: string })[];
}

/** The things a turn's answer names that wait on the person: their own question cards, read live, under the answer. */
export interface AsksRow {
  readonly kind: 'turn-asks';
  readonly id: string;
  readonly turn: string;
  readonly keys: readonly string[];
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
    if (entry.kind !== 'tool' || !entry.ended) continue;
    // What the hub noted the step wrote, whatever tool carried it; a step from before it kept them is read from its hub tool's answer.
    const made = entry.ended.made ?? (entry.ended.error || !resolveToolCall(entry.name, entry.input).hub ? [] : madeThings(entry.ended.output));
    for (const thing of made) {
      const was = by.get(thing.address);
      by.delete(thing.address);
      // A record made and then saved in one run is still one it made.
      const verb = was?.thing.verb === 'created' ? 'created' : thing.verb;
      by.set(thing.address, { kind: 'made', id: `made:${entry.id}:${thing.address}`, at: entry.at, thing: { ...thing, verb, ...(was?.thing.title && !thing.title ? { title: was.thing.title } : {}) }, href: pathOf(thing.link) });
    }
  }
  return [...by.values()];
}

/** The rows a turn's things add under its answer: what it read or found, and the cards of what waits on the person. */
export function thingsRowsOf(turn: string, at: string, things: TurnThings | undefined): (ReadRow | AsksRow)[] {
  if (!things) return [];
  const read: ReadRow | undefined = things.sources.length ? { kind: 'read', id: `read:${turn}`, at, things: things.sources.map((t) => ({ ...t, ...(t.link ? { href: pathOf(t.link) } : {}) })) } : undefined;
  const asks: AsksRow | undefined = things.asks.length ? { kind: 'turn-asks', id: `turn-asks:${turn}`, turn, keys: things.asks } : undefined;
  return [...(read ? [read] : []), ...(asks ? [asks] : [])];
}
