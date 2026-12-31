/**
 * What Sprout made, as chips in the conversation (VAN-5042 point 11): each
 * thing the hub noted a step created or saved, once per thing (the last save
 * wins). A chip stands by the step while the turn works, and under the
 * answer once it ends (VAN-5041 point 15). It names the thing and links to it;
 * its text stays on the thing. A message Sprout sent another of the person's
 * chats is one line, with its words. Under a turn's
 * answer, one line says what the turn rests on, as the hub kept it when it
 * ended (turn.things; sources.ts), so an answer always shows it (VANW-151).
 */
import { madeThings, type MadeThing } from '../../../../hub/src/text/change-lines.ts';
import type { AskedQuestion } from '../../../../hub/src/sprout/contract.ts';
import type { TurnThings } from '../state/conversation.ts';
import { resolveToolCall } from '../work-log/entry.ts';
import { shownSources, type ShownSource } from './sources.ts';
import type { WorkSource } from './work-rows.ts';

export interface MadeRow {
  readonly kind: 'made';
  readonly id: string;
  readonly at: string;
  /** The turn whose step made it. */
  readonly turn: string;
  readonly thing: MadeThing;
  /** The thing's page in this app. */
  readonly href: string;
}

/** All a finished turn made, as chips under its answer. */
export interface MadeThingsRow {
  readonly kind: 'made-things';
  readonly id: string;
  readonly at: string;
  readonly things: readonly MadeRow[];
}

/** What a turn rests on, as one quiet line under its answer (VANW-151). */
export interface ReadRow {
  readonly kind: 'read';
  readonly id: string;
  readonly at: string;
  readonly sources: readonly ShownSource[];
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

/** Each thing once, in the order each was last saved. */
function eachOnce(rows: readonly MadeRow[]): MadeRow[] {
  const by = new Map<string, MadeRow>();
  for (const row of rows) {
    // Each message sent to a chat is a line of its own.
    const key = row.thing.says === undefined ? row.thing.address : row.id;
    const was = by.get(key)?.thing;
    by.delete(key);
    // A record made and then saved is still one it made.
    by.set(key, { ...row, thing: { ...row.thing, verb: was?.verb === 'created' ? 'created' : row.thing.verb, ...(was?.title && !row.thing.title ? { title: was.title } : {}) } });
  }
  return [...by.values()];
}

/** The chips of a finished turn, from what its steps made; none when they made nothing. */
export const madeThingsOf = (turn: string, rows: readonly MadeRow[]): MadeThingsRow[] => {
  const things = eachOnce(rows);
  return things.length ? [{ kind: 'made-things', id: `made-things:${turn}`, at: things.at(-1)!.at, things }] : [];
};

/** A row for each thing the steps made. */
export function madeRowsOf(group: readonly WorkSource[]): MadeRow[] {
  const rows: MadeRow[] = [];
  for (const entry of group) {
    if (entry.kind !== 'tool' || !entry.ended) continue;
    // What the hub noted the step wrote, whatever tool carried it; a step from before it kept them is read from its hub tool's answer.
    const made = entry.ended.made ?? (entry.ended.error || !resolveToolCall(entry.name, entry.input).hub ? [] : madeThings(entry.ended.output));
    for (const thing of made) rows.push({ kind: 'made', id: `made:${entry.id}:${thing.address}${thing.says === undefined ? '' : ` ${rows.length}`}`, at: entry.at, turn: entry.turn, thing, href: pathOf(thing.link) });
  }
  return eachOnce(rows);
}

/** The line of what a turn rests on, under its answer; none when it reached for nothing. */
export const readRowOf = (turn: string, at: string, things: TurnThings): ReadRow[] => {
  const sources = shownSources(turn, things);
  return sources.length ? [{ kind: 'read', id: `read:${turn}`, at, sources }] : [];
};
