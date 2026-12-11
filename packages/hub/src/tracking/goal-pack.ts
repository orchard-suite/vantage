/**
 * A person's pack for one round of a checkpoint (VAN-3161): every goal
 * they own that year, each with the checkpoint's fields ready to copy
 * into the estate's review system. A computed field reads the record as
 * it stands now; a drafted field holds the newest words kept on the goal.
 * The person reads their own pack and their manager reads it, read only.
 * Nobody else does, whatever else they may open.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { HttpError, badRequest } from '../http.ts';
import { liveWorkspace } from '../in-service.ts';
import { readsCheckpoints, roundEvents } from './checkpoint.ts';
import { computed, dueOf, factsOf, isOccurrence, keptOf, occurrenceOf, overallPercent, staleText, type GoalFacts, type Kept, type KeptEvent } from './goal-checkpoint.ts';
import type { Checkpoint, CheckpointField } from './goal-settings.ts';
import { personGoals, type PersonGoalRow } from './my-goals.ts';

/** One field of a pack, ready to copy. */
export interface PackField {
  readonly id: string;
  readonly name: string;
  /** computed: read from the record now. drafted: a job wrote it and the person has not made it theirs. written: the person's words. open: nothing yet. */
  readonly how: 'computed' | 'drafted' | 'written' | 'open';
  readonly text?: string;
  /** When its words were kept. */
  readonly at?: string;
  /** What the field said when the round was sent, where the record says something else now. */
  readonly sentAs?: string;
  /** What a drafted field asks for, in the review system's words. */
  readonly ask?: string;
  /** The most characters the review system takes. */
  readonly max?: number;
}

export interface PackGoal {
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly weight?: number;
  readonly fields: readonly PackField[];
  /** When the person marked this goal's round sent, and whether they changed a field since. */
  readonly sent?: { readonly at: string; readonly changed: boolean };
  /** Why its number wants a look before the round goes anywhere. */
  readonly stale?: string;
}

export interface Pack {
  readonly person: { readonly id: string; readonly name: string };
  /** The personal workspace the pack is read at. */
  readonly workspace: string;
  /** The reader is the person's manager: they change nothing. */
  readonly readOnly: boolean;
  readonly checkpoint: Pick<Checkpoint, 'id' | 'name' | 'system' | 'every'>;
  /** The round: a year, or the Monday of a week. */
  readonly occurrence: string;
  readonly due: string;
  /** The person's own fields, once across their goals. */
  readonly own: readonly PackField[];
  /** Department goals first, then personal, each the heaviest first. */
  readonly goals: readonly PackGoal[];
  /** How many goals' rounds are sent. */
  readonly sent: number;
  /** Goals the person owns that year that the reader may not open, counted. */
  readonly closed: number;
  /** The checkpoints of the person's review year, to turn to another. */
  readonly checkpoints: readonly { readonly id: string; readonly name: string }[];
}

/** One field as a pack shows it, from what the record says and what the round keeps. */
function fieldOf(f: CheckpointField, facts: GoalFacts, kept: Kept): PackField {
  if (f.reads) {
    const text = computed(f, facts);
    const was = kept.sent ? kept.fields[f.id]?.text : undefined;
    return { id: f.id, name: f.name, how: 'computed', ...(text !== undefined ? { text } : {}), ...(was !== undefined && was !== text ? { sentAs: was } : {}) };
  }
  const k = kept.fields[f.id];
  const shape = { ...(f.ask ? { ask: f.ask } : {}), ...(f.max ? { max: f.max } : {}) };
  return k?.text ? { id: f.id, name: f.name, how: k.draft ? 'drafted' : 'written', text: k.text, at: k.at, ...shape } : { id: f.id, name: f.name, how: 'open', ...shape };
}

/** One goal's round of a checkpoint, from its facts and the events it keeps. */
export function goalRound(c: Checkpoint, g: { readonly key: string; readonly title: string; readonly workspace: string; readonly weight?: number | undefined }, facts: GoalFacts, events: readonly KeptEvent[], stale: string | undefined): PackGoal {
  const kept = keptOf(events);
  return { key: g.key, title: g.title, workspace: g.workspace, ...(g.weight !== undefined ? { weight: g.weight } : {}), fields: c.goal.map((f) => fieldOf(f, facts, kept)), ...(kept.sent ? { sent: kept.sent } : {}), ...(stale ? { stale } : {}) };
}

const rowFacts = (r: PersonGoalRow): GoalFacts => factsOf({ title: r.title, state: r.state, weight: r.weight, category: r.category }, r.goal);

/** The personal workspace a pack is read at, and whether the reader is its person or their manager; anyone else finds nothing there. */
export async function packReader(ctx: AppContext, p: Principal, slug: string): Promise<{ readonly owner: string; readonly slug: string; readonly readOnly: boolean }> {
  const ws = await maybe<{ slug: string; owner: string | null }>(ctx.dbRead, `select w.slug, w.owner_user_id as owner from workspaces w where w.org_id = $1 and w.slug = $2 and w.kind = 'personal' and ${liveWorkspace('w')}`, [p.orgId, slug]);
  const as = ws?.owner ? await readsCheckpoints(ctx.dbRead, p, ws.owner) : undefined;
  if (!ws?.owner || !as) throw new HttpError(404, `${slug} holds no pack you may read: a pack is its person's, read at their own workspace by them and their manager, and nobody else (guide#goal-checkpoints)`);
  return { owner: ws.owner, slug: ws.slug, readOnly: as === 'manager' };
}

/** A person's pack for one round of a checkpoint, as `p` may read it: their own, or a direct report's. */
export async function packOf(ctx: AppContext, p: Principal, slug: string, checkpoint: string, round?: string): Promise<Pack> {
  const at = await packReader(ctx, p, slug);
  const today = dayOf();
  const year = round ? Number(round.slice(0, 4)) : Number(today.slice(0, 4));
  const g = await personGoals(ctx, p, at.owner, year, at.readOnly);
  const c = g.checkpoints.find((x) => x.id === checkpoint);
  if (!c) throw badRequest(`${at.slug}'s review has no checkpoint ${checkpoint}; it has ${g.checkpoints.map((x) => `${x.id} (${x.name})`).join(', ')}`);
  const occurrence = round ?? occurrenceOf(c, year, today);
  if (!isOccurrence(c, occurrence)) throw badRequest(c.every ? `a round of ${c.name} is the Monday of its week: ${at.slug}#goals.${c.id}:${occurrenceOf(c, year, today)}` : `a round of ${c.name} is its year: ${at.slug}#goals.${c.id}:${year}`);
  const rows = [...g.department, ...g.personal];
  const ids = new Map((await ctx.dbRead.query<{ id: string; key: string }>('select id, key from items where org_id = $1 and key = any($2::text[])', [p.orgId, rows.map((r) => r.key)])).map((r) => [r.key, r.id]));
  const events = await roundEvents(ctx.dbRead, [...ids.values()], at.owner, c.id, occurrence);
  const goals = rows.map((r) => goalRound(c, r, rowFacts(r), events.get(ids.get(r.key) ?? '') ?? [], staleText(r.goal, today)));
  const overall = overallPercent(rows.map((r) => ({ percent: rowFacts(r).percent, weight: r.weight })));
  // The person's own fields are kept on the checkpoint's ask; a computed one reads their goals' percents by review weight.
  const own = c.person.map((f) => fieldOf(f, { percent: overall, state: '', title: '' }, { fields: {} }));
  return { person: g.person, workspace: at.slug, readOnly: at.readOnly, checkpoint: { id: c.id, name: c.name, ...(c.system ? { system: c.system } : {}), ...(c.every ? { every: c.every } : {}) }, occurrence, due: dueOf(c, occurrence), own, goals, sent: goals.filter((x) => x.sent).length, closed: g.closed, checkpoints: g.checkpoints.map((x) => ({ id: x.id, name: x.name })) };
}
