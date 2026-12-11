/**
 * Marking a checkpoint's ask done sends the round on (VAN-3161): in the
 * same write, every goal of the person's pack keeps its fields as they
 * stood, and the ask keeps the person's own. Only the person marks it
 * done, by their own hand: sending a review on is theirs to do. A goal
 * whose round is sent already, with nothing changed since, is left.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { forbidden } from '../http.ts';
import type { Found } from './access.ts';
import { askLabels, checkpointsFor, keeperOf, roundEvents } from './checkpoint-read.ts';
import { membersOf, namedBy } from './gate.ts';
import { factsOf, keptOf, roundYear, snapshot, type GoalFacts } from './goal-checkpoint.ts';
import { ownFacts, packRows } from './goal-pack.ts';
import type { Checkpoint } from './goal-settings.ts';
import { classOf, kindById, rootOf } from './kinds.ts';
import type { ItemState } from './state.ts';
import type { Pending } from './write.ts';

/** What a move sends on: the round, each goal of the pack with its facts, and what the person's own fields read. */
export interface Sending {
  readonly c: Checkpoint;
  readonly owner: string;
  readonly occurrence: string;
  readonly goals: readonly { readonly id: string; readonly facts: GoalFacts; readonly named: (s: ItemState) => ReturnType<typeof namedBy> }[];
  readonly own: GoalFacts;
}

/** What moving an item to a state sends on: set only for a checkpoint's ask that moves to done, by its person's own hand. */
export async function sending(ctx: AppContext, p: Principal, f: Found, to: string): Promise<Sending | undefined> {
  const def = f.kind.definition;
  const ask = rootOf(def) === 'task' ? askLabels(f.item.labels) : undefined;
  if (!ask || classOf(def, to) !== 'done') return undefined;
  const who = keeperOf(p, f.item);
  if ('refused' in who || who.hand !== 'own') throw forbidden(`only its person marks ${f.item.key} done, by their own hand: it says they sent the round on`);
  const owner = f.item.owner!.id;
  const year = roundYear(ask.round);
  const c = (await checkpointsFor(ctx.db, p.orgId, owner, year, {})).find((x) => x.id === ask.checkpoint);
  // A review that no longer holds the checkpoint has nothing to keep: the task closes like any other.
  if (!c) return undefined;
  const { rows } = await packRows(ctx, p, owner, year, false);
  const kinds = await ctx.db.query<{ id: string; kind_id: string }>('select id, kind_id from items where id = any($1::text[])', [rows.map((r) => r.id)]);
  const names = new Map<string, (s: ItemState) => ReturnType<typeof namedBy>>();
  for (const k of new Set(kinds.map((r) => r.kind_id))) {
    const kind = await kindById(ctx.db, k);
    if (!kind) continue;
    const members = await membersOf(ctx.db, p.orgId, kind.definition);
    names.set(k, (s) => namedBy(kind.definition, s, members));
  }
  const goals = rows.flatMap((r) => {
    const named = names.get(kinds.find((k) => k.id === r.id)?.kind_id ?? '');
    return named ? [{ id: r.id, facts: factsOf({ title: r.title, state: r.state, weight: r.weight, category: r.category }, r.goal), named }] : [];
  });
  return { c, owner, occurrence: ask.round, goals, own: ownFacts(rows) };
}

/** The events that keep a round as sent, on each goal of the pack and on the ask, with what the move's line says of them. */
export async function sentWith(tx: Db, s: Sending | undefined, askId: string): Promise<{ readonly events: Pending[]; readonly line: string }> {
  if (!s) return { events: [], line: '' };
  const kept = await roundEvents(tx, [...s.goals.map((g) => g.id), askId], s.owner, s.c.id, s.occurrence);
  const data = (fields: Record<string, string>): Pending['data'] => ({ type: 'checkpoint', userId: s.owner, checkpoint: s.c.id, occurrence: s.occurrence, fields, sent: true });
  const events: Pending[] = [];
  for (const g of s.goals) {
    const was = keptOf(kept.get(g.id) ?? []);
    if (was.sent && !was.sent.changed) continue;
    events.push({ id: g.id, data: data(snapshot(s.c.goal, g.facts, was)), named: g.named });
  }
  if (s.c.person.length) events.push({ id: askId, data: data(snapshot(s.c.person, s.own, keptOf(kept.get(askId) ?? []))) });
  return { events, line: `; ${s.c.name} for ${s.occurrence} is kept as sent, ${s.goals.length} ${s.goals.length === 1 ? 'goal' : 'goals'}` };
}
