/**
 * What Sprout made, as cards in the conversation (VAN-5042 point 11): each
 * thing the hub noted a step created or saved, once per thing in a run of
 * steps (the last save wins). The card names the thing and links to it;
 * its text stays on the thing. A message Sprout sent another of the person's
 * chats is one line, with its words. Under a turn's
 * answer, one line links each thing the turn read or found, as the hub
 * kept them when it ended (turn.things), so an answer always shows what it
 * rests on (VANW-151).
 */
import { madeThings, type MadeThing } from '../../../../hub/src/text/change-lines.ts';
import type { AskedQuestion, Source } from '../../../../hub/src/sprout/contract.ts';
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

/** Open questions put before the person: their own cards, under the answer or the line that asks them. */
export interface AsksRow {
  readonly kind: 'turn-asks';
  readonly id: string;
  readonly questions: readonly AskedQuestion[];
}

/** The page a link names, as this app routes it. */
export function pathOf(link: string): string {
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
      // Each message sent to a chat is a line of its own.
      const key = thing.says === undefined ? thing.address : `${thing.address} ${by.size}`;
      const was = by.get(key);
      by.delete(key);
      // A record made and then saved in one run is still one it made.
      const verb = was?.thing.verb === 'created' ? 'created' : thing.verb;
      by.set(key, { kind: 'made', id: `made:${entry.id}:${key}`, at: entry.at, thing: { ...thing, verb, ...(was?.thing.title && !thing.title ? { title: was.thing.title } : {}) }, href: pathOf(thing.link) });
    }
  }
  return [...by.values()];
}

/** The line of what a turn read or found, under its answer; none when it read nothing. */
export const readRowOf = (turn: string, at: string, things: TurnThings): ReadRow[] =>
  things.sources.length ? [{ kind: 'read', id: `read:${turn}`, at, things: things.sources.map((t) => ({ ...t, ...(t.link ? { href: pathOf(t.link) } : {}) })) }] : [];
