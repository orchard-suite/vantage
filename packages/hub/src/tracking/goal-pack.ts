/**
 * A person's pack for one round of a checkpoint (VAN-3161): every goal
 * they own that year, each with the checkpoint's fields ready to copy
 * into the estate's review system. A computed field reads the record as
 * it stands now; a drafted field holds the newest words kept on the goal.
 * The person's own fields are kept on the task that asks them for the
 * round. A weekly check-in lists only the goals that need their owner.
 * The person reads their own pack and their manager reads it, read only.
 * Nobody else does, whatever else they may open.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { HttpError, badRequest } from '../http.ts';
import { liveWorkspace } from '../in-service.ts';
import { askOf, readsCheckpoints, roundEvents, type Ask } from './checkpoint-read.ts';
import { movedAt, type Moved } from './checkpoint-record.ts';
import { computed, dueOf, factsOf, freshSince, isOccurrence, keptOf, needsOwner, occurrenceOf, openDay, overallPercent, roundYear, staleText, sureThisWeek, type GoalFacts, type Kept, type KeptEvent } from './goal-checkpoint.ts';
import type { Checkpoint, CheckpointField } from './goal-settings.ts';
import { personGoals, type PersonGoalRow, type PersonGoals } from './my-goals.ts';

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
  /** A draft older than the record it was written from: the record moved since, so it wants drafting again. */
  readonly behind?: true;
}

/** Whether a field waits for a draft: nothing written yet, or a draft the record moved past. */
export const wantsDraft = (f: PackField): boolean => f.how === 'open' || f.behind === true;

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
  /** At a weekly check-in: its owner did not say how sure they are of it this week. */
  readonly unsure?: true;
  /** A drafted field waits and its record says nothing since the last checkpoint: there is nothing to draft it from. */
  readonly silent?: true;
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
  /** The day the round opens: a job drafts it from then through the day it is due. */
  readonly opens: string;
  /** The day the last dated checkpoint before this round was due: a drafted field is written from the record after it. */
  readonly since: string;
  /** The person's own fields, once across their goals. */
  readonly own: readonly PackField[];
  /** Department goals first, then personal, each the heaviest first. */
  readonly goals: readonly PackGoal[];
  /** The task that asks the person for this round, once the hub filed it: its key, and whether they marked it done. Their own drafted fields are kept on it. */
  readonly ask?: { readonly key: string; readonly done: boolean };
  /** At a weekly check-in: the goals that need nothing this week, counted and not listed. */
  readonly quiet: number;
  /** How many goals' rounds are sent. */
  readonly sent: number;
  /** Goals the person owns that year that the reader may not open, counted. */
  readonly closed: number;
  /** The checkpoints of the person's review year, to turn to another. */
  readonly checkpoints: readonly { readonly id: string; readonly name: string }[];
}

/** One field as a pack shows it, from what the record says and what the round keeps; `moved` is where in the log the record a draft is written from last moved. */
function fieldOf(f: CheckpointField, facts: GoalFacts, kept: Kept, moved?: number): PackField {
  if (f.reads) {
    const text = computed(f, facts);
    const was = kept.sent ? kept.fields[f.id]?.text : undefined;
    return { id: f.id, name: f.name, how: 'computed', ...(text !== undefined ? { text } : {}), ...(was !== undefined && was !== text ? { sentAs: was } : {}) };
  }
  const k = kept.fields[f.id];
  const shape = { ...(f.ask ? { ask: f.ask } : {}), ...(f.max ? { max: f.max } : {}) };
  if (!k?.text) return { id: f.id, name: f.name, how: 'open', ...shape };
  // A round that is sent stands as it was sent: nothing drafts it again.
  const behind = k.draft && !kept.sent && moved !== undefined && moved > k.position;
  return { id: f.id, name: f.name, how: k.draft ? 'drafted' : 'written', text: k.text, at: k.at, ...shape, ...(behind ? { behind: true as const } : {}) };
}

/** One goal's round of a checkpoint, from its facts and the events it keeps. */
export function goalRound(c: Checkpoint, g: { readonly key: string; readonly title: string; readonly workspace: string; readonly weight?: number | undefined; /** Where in the log its record last moved. */ readonly moved?: number | undefined }, facts: GoalFacts, events: readonly KeptEvent[], stale: string | undefined): PackGoal {
  const kept = keptOf(events);
  return { key: g.key, title: g.title, workspace: g.workspace, ...(g.weight !== undefined ? { weight: g.weight } : {}), fields: c.goal.map((f) => fieldOf(f, facts, kept, g.moved)), ...(kept.sent ? { sent: kept.sent } : {}), ...(stale ? { stale } : {}) };
}

const rowFacts = (r: PersonGoalRow): GoalFacts => factsOf({ title: r.title, state: r.state, weight: r.weight, category: r.category }, r.goal);

/** The personal workspace a pack is read at, and whether the reader is its person or their manager; anyone else finds nothing there. */
export async function packReader(ctx: AppContext, p: Principal, slug: string): Promise<{ readonly owner: string; readonly slug: string; readonly readOnly: boolean }> {
  const ws = await maybe<{ slug: string; owner: string | null }>(ctx.dbRead, `select w.slug, w.owner_user_id as owner from workspaces w where w.org_id = $1 and w.slug = $2 and w.kind = 'personal' and ${liveWorkspace('w')}`, [p.orgId, slug]);
  const as = ws?.owner ? await readsCheckpoints(ctx.dbRead, p, ws.owner) : undefined;
  if (!ws?.owner || !as) throw new HttpError(404, `${slug} holds no pack you may read: a pack is its person's, read at their own workspace by them and their manager, and nobody else (guide#goal-checkpoints)`);
  return { owner: ws.owner, slug: ws.slug, readOnly: as === 'manager' };
}

/** A person's goals for a review year with each one's id, as `p` may read them: what a pack lists and what sending it keeps. */
export async function packRows(ctx: AppContext, p: Principal, personId: string, year: number, readOnly: boolean): Promise<{ readonly goals: PersonGoals; readonly rows: readonly (PersonGoalRow & { readonly id: string })[] }> {
  const goals = await personGoals(ctx, p, personId, year, readOnly);
  const rows = [...goals.department, ...goals.personal];
  const ids = new Map((await ctx.dbRead.query<{ id: string; key: string }>('select id, key from items where org_id = $1 and key = any($2::text[])', [p.orgId, rows.map((r) => r.key)])).map((r) => [r.key, r.id]));
  return { goals, rows: rows.flatMap((r) => { const id = ids.get(r.key); return id ? [{ ...r, id }] : []; }) };
}

/** What a person's own computed field reads: their goals' percents by review weight. */
export const ownFacts = (rows: readonly PersonGoalRow[]): GoalFacts => ({ percent: overallPercent(rows.map((r) => ({ percent: rowFacts(r).percent, weight: r.weight }))), state: '', title: '' });

/** The task that asks a person for a round, as a pack shows it; one its person discarded is not shown. */
const shown = (ask: Ask | undefined): ask is Ask => ask !== undefined && !ask.gone;

/** A person's pack for one round of a checkpoint, as `p` may read it: their own, or a direct report's. */
export async function packOf(ctx: AppContext, p: Principal, slug: string, checkpoint: string, round?: string): Promise<Pack> {
  const at = await packReader(ctx, p, slug);
  const today = dayOf();
  const year = round && /^\d{4}(-\d{2}-\d{2})?$/.test(round) ? roundYear(round) : Number(today.slice(0, 4));
  const { goals: g, rows } = await packRows(ctx, p, at.owner, year, at.readOnly);
  const c = g.checkpoints.find((x) => x.id === checkpoint);
  if (!c) throw badRequest(`${at.slug}'s review has no checkpoint ${checkpoint}; it has ${g.checkpoints.map((x) => `${x.id} (${x.name})`).join(', ')}`);
  const occurrence = round ?? occurrenceOf(c, year, today);
  if (!isOccurrence(c, occurrence)) throw badRequest(c.every ? `a round of ${c.name} is the Monday of its week: ${at.slug}#goals.${c.id}:${occurrenceOf(c, year, today)}` : `a round of ${c.name} is its year: ${at.slug}#goals.${c.id}:${year}`);
  const found = await askOf(ctx.dbRead, p.orgId, at.owner, c.id, occurrence);
  const ask = shown(found) ? found : undefined;
  const events = await roundEvents(ctx.dbRead, [...rows.map((r) => r.id), ...(ask ? [ask.id] : [])], at.owner, c.id, occurrence);
  const since = freshSince(g.checkpoints, dueOf(c, occurrence));
  const moved = [...c.goal, ...c.person].some((f) => f.drafted) ? await movedAt(ctx.dbRead, rows.map((r) => r.id)) : new Map<string, Moved>();
  const all = rows.map((r) => {
    const stale = r.goal.measure ? staleText(r.goal.measure, since) : undefined;
    const at = r.goal.confidence?.at;
    const done = r.class === 'done';
    // A week asks about a goal only while it needs its owner; a dated round lists every goal.
    const needs = !c.every || needsOwner({ done, confidenceAt: at, stale }, occurrence);
    const unsure = c.every !== undefined && !done && !sureThisWeek(at, occurrence);
    const round = goalRound(c, { ...r, moved: moved.get(r.id)?.position }, rowFacts(r), events.get(r.id) ?? [], stale);
    // A field that waits has nothing to be drafted from when nobody noted or measured the goal after the last checkpoint.
    const silent = round.fields.some(wantsDraft) && !((moved.get(r.id)?.day ?? '') > since);
    return { needs, round: { ...round, ...(unsure ? { unsure: true as const } : {}), ...(silent ? { silent: true as const } : {}) } };
  });
  const goals = all.filter((x) => x.needs).map((x) => x.round);
  // The person's own fields are kept on the round's ask; a computed one reads their goals' percents by review weight.
  // The narrative is written from the goals' fields: it is behind once a goal's record or one of its fields moved.
  const newest = Math.max(0, ...[...moved.values()].map((m) => m.position), ...rows.flatMap((r) => (events.get(r.id) ?? []).map((e) => e.position ?? 0)));
  const own = c.person.map((f) => fieldOf(f, ownFacts(rows), keptOf(ask ? (events.get(ask.id) ?? []) : []), newest));
  return { person: g.person, workspace: at.slug, readOnly: at.readOnly, checkpoint: { id: c.id, name: c.name, ...(c.system ? { system: c.system } : {}), ...(c.every ? { every: c.every } : {}) }, occurrence, due: dueOf(c, occurrence), opens: openDay(c, occurrence), since, own, goals, ...(ask ? { ask: { key: ask.key, done: ask.class === 'done' } } : {}), quiet: all.length - goals.length, sent: goals.filter((x) => x.sent).length, closed: g.closed, checkpoints: g.checkpoints.map((x) => ({ id: x.id, name: x.name })) };
}
