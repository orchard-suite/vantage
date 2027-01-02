/**
 * Who holds a thing the reader waits on, in a person's words (ORC-4026
 * point 6): the mover the fold names, by name, with what it does and since
 * when. The Desk's second list and the agent's own-work text read it.
 */
import type { AppContext } from '../context.ts';
import { DESK_QUEUE, HUB_QUEUE, type MoverKind, type Moving } from './mover.ts';
import { people } from './item-turn.ts';

export interface Holder {
  readonly kind: MoverKind;
  /** Who, as a person reads it: a name, an agent, "your machine", "the hub", "your agents", or a team. */
  readonly name: string;
  /** Since when it holds the thing. */
  readonly since: string;
  /** What it does next, as the item's next turn says it. */
  readonly line: string;
}

/** What the reader waits on, before it is named: its mover, its next turn's words, and the agent that works it, if one does. */
export interface Held {
  readonly key: string;
  readonly mover: Moving;
  readonly line: string;
  readonly agent?: string | undefined;
}

/** Each held thing's holder, by key, named in one read of people and one of teams. */
export async function holdersOf(ctx: AppContext, readerId: string, held: readonly Held[]): Promise<Record<string, Holder>> {
  const idOf = (m: Moving): string | undefined => (m.kind === 'person' || m.kind === 'machine' ? m.who : m.who.startsWith('agents:') ? m.who.slice('agents:'.length) : undefined);
  const names = await people(ctx, held.map((h) => idOf(h.mover) ?? null));
  const teamIds = [...new Set(held.flatMap((h) => (h.mover.who.startsWith('team:') ? [h.mover.who.slice('team:'.length)] : [])))];
  const teams = new Map(teamIds.length ? (await ctx.dbRead.query<{ id: string; name: string }>('select id, coalesce(name, slug) as name from teams where id = any($1::text[])', [teamIds])).map((t) => [t.id, t.name]) : []);
  const out: Record<string, Holder> = {};
  for (const h of held) {
    const m = h.mover;
    const id = idOf(m);
    const self = id === readerId;
    const who = id ? (names.get(id) ?? 'a person') : '';
    const name =
      m.kind === 'run'
        ? (h.agent ?? 'an agent')
        : m.kind === 'machine'
          ? self ? 'your machine' : `the machine of ${who}`
          : m.kind === 'person'
            ? who
            : m.who === HUB_QUEUE
              ? 'the hub'
              : m.who === DESK_QUEUE
              ? 'its service desk'
              : m.who.startsWith('team:')
                ? `team ${teams.get(m.who.slice('team:'.length)) ?? 'a team'}`
                : self ? 'your agents' : `the agents of ${who}`;
    out[h.key] = { kind: m.kind, name, since: m.since, line: h.line };
  }
  return out;
}
