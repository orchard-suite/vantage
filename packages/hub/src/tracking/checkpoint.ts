/**
 * A round of a checkpoint, kept on a goal (VAN-3161): the words of each
 * drafted field, and whether its person sent it on. It is a `checkpoint`
 * event that changes nothing else of the goal. The goal's owner writes
 * any drafted field and marks the round sent, by their own hand. An agent
 * they asked writes for them and never marks it sent. A job or a
 * background run drafts, and a draft never takes the place of words the
 * person wrote. A computed field is never written: it reads the record.
 * Only the person and their manager read a round back (time-seen.ts).
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import { realUserId, type Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { badRequest, forbidden } from '../http.ts';
import { findItem, requireAuthor } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { goalOf, isGoal, yearOf } from './goal.ts';
import { computed, factsOf, isOccurrence, keptOf, mondayOf, occurrenceOf, type KeptEvent } from './goal-checkpoint.ts';
import { goalSettings, type Checkpoint } from './goal-settings.ts';
import { kindById } from './kinds.ts';
import { reviewKind } from './my-goals.ts';
import { NOTE_MAX, type ItemState } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

export interface KeepInput {
  /** The checkpoint's id, as the goal kind names it. */
  readonly checkpoint: string;
  /** The round: a year, or the Monday of a week; this one when absent. */
  readonly occurrence?: string | undefined;
  /** Drafted fields by id, each with its words. */
  readonly fields?: Readonly<Record<string, string>> | undefined;
  /** The person sent it on: keeps every field as it stood. */
  readonly sent?: boolean | undefined;
}

/** Whose hand a caller keeps a goal's checkpoint with: the owner's own, an agent the owner asked, or a job's draft. */
export type Keeper = 'own' | 'asked' | 'draft';

/** Whose hand a caller keeps a goal's checkpoint with, or why they may not. */
export function keeperOf(p: Principal, item: Pick<ItemState, 'key' | 'owner'>): { readonly hand: Keeper } | { readonly refused: string } {
  if (!item.owner) return { refused: `${item.key} has no owner, and a checkpoint is its owner's review; give it one first` };
  if (item.owner.kind !== 'user') return { refused: `${item.key} is owned by a team, and a checkpoint is one person's review; it is kept on the goals a person owns` };
  if (p.connector || p.mirror || p.module || p.importing || p.viewAs) return { refused: `only ${item.key}'s owner, an agent they asked, or a job that drafts for them keeps its checkpoint` };
  if (p.background || p.token?.kind === 'automation') return { hand: 'draft' };
  if (item.owner.id !== p.userId) return { refused: `only ${item.key}'s owner keeps its checkpoint; their manager reads the pack and changes nothing` };
  return { hand: p.agent ? 'asked' : 'own' };
}

/** The checkpoints of a person's review year: those of the kind that leads it, else of the goal's own kind. */
export async function checkpointsFor(db: Db, orgId: string, personId: string, year: number, own: Parameters<typeof goalSettings>[0]): Promise<readonly Checkpoint[]> {
  const lead = await reviewKind(db, orgId, personId, year);
  const kind = lead ? await kindById(db, lead) : undefined;
  return goalSettings(kind?.definition ?? own).checkpoints;
}

/** The `checkpoint` events of one person's round on each of some items, oldest first. */
export async function roundEvents(db: Db, itemIds: readonly string[], personId: string, checkpoint: string, occurrence: string): Promise<Map<string, KeptEvent[]>> {
  const out = new Map<string, KeptEvent[]>();
  if (!itemIds.length) return out;
  const rows = await db.query<{ item_id: string; at: Date; fields: Record<string, string> | null; draft: boolean | null; sent: boolean | null }>(
    `select item_id, at, data -> 'fields' as fields, (data ->> 'draft')::boolean as draft, (data ->> 'sent')::boolean as sent from item_events
      where item_id = any($1::text[]) and type = 'checkpoint' and data ->> 'userId' = $2 and data ->> 'checkpoint' = $3 and data ->> 'occurrence' = $4 order by position`,
    [[...itemIds], personId, checkpoint, occurrence],
  );
  for (const r of rows) out.set(r.item_id, [...(out.get(r.item_id) ?? []), { at: new Date(r.at).toISOString(), fields: r.fields ?? {}, ...(r.draft ? { draft: true as const } : {}), ...(r.sent ? { sent: true as const } : {}) }]);
  return out;
}

/** Whether a reader is a person or their manager: the only two who read that person's checkpoints. An admin who views as the person is neither. */
export async function readsCheckpoints(db: Db, p: Principal, personId: string): Promise<'own' | 'manager' | undefined> {
  const me = realUserId(p);
  if (me === personId) return 'own';
  return (await maybe(db, 'select 1 from person_managers where org_id = $1 and user_id = $2 and manager_id = $3', [p.orgId, personId, me])) ? 'manager' : undefined;
}

const names = (c: Checkpoint): string => c.goal.filter((f) => f.drafted).map((f) => f.id).join(', ') || 'none';

/** Keeps drafted fields of a round of a checkpoint on a goal, or marks the round sent. */
export async function keepCheckpoint(ctx: AppContext, p: Principal, ref: string, input: KeepInput, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  if (!isGoal(f.kind.definition)) throw badRequest(`${f.item.key} is not a goal; a checkpoint is kept on a goal`);
  const who = keeperOf(p, f.item);
  if ('refused' in who) throw forbidden(who.refused);
  const owner = f.item.owner!.id;
  const year = yearOf(f.item.labels) ?? Number(dayOf().slice(0, 4));
  const list = await checkpointsFor(ctx.db, p.orgId, owner, year, f.kind.definition);
  const c = list.find((x) => x.id === input.checkpoint);
  if (!c) throw badRequest(`${f.item.key}'s review has no checkpoint ${input.checkpoint}; it has ${list.map((x) => `${x.id} (${x.name})`).join(', ')}`);
  const occurrence = input.occurrence ?? occurrenceOf(c, year, dayOf());
  if (!isOccurrence(c, occurrence)) throw badRequest(c.every ? `a round of ${c.name} is the Monday of its week, such as ${mondayOf(dayOf())}` : `a round of ${c.name} is its year, such as ${year}`);
  const sent = input.sent === true;
  if (sent && who.hand !== 'own') throw forbidden(`only ${f.item.key}'s owner marks ${c.name} sent, by their own hand: sending it on is theirs to do`);
  const words: Record<string, string> = {};
  for (const [id, raw] of Object.entries(input.fields ?? {})) {
    const field = c.goal.find((x) => x.id === id);
    if (!field) throw badRequest(`${c.name} has no field ${id} for a goal; its drafted fields are ${names(c)}`);
    if (field.reads) throw badRequest(`${field.name} reads the goal's ${field.reads} and is never written; change the goal and it follows`);
    const text = raw.trim();
    if (!text && who.hand === 'draft') throw badRequest(`a draft of ${field.name} says something; leave the field out to leave it as it stands`);
    const max = field.max ?? NOTE_MAX;
    if (text.length > max) throw badRequest(tooLong(id, text.length, `${field.name} is at most ${max} characters${field.max ? `, the most ${c.system ?? 'the review system'} takes` : ''}`));
    words[id] = text;
  }
  if (!sent && !Object.keys(words).length) throw badRequest(`name a field of ${c.name} to keep (${names(c)}), or send sent: true`);
  const facts = sent ? factsOf({ title: f.item.title, state: f.item.state, weight: typeof f.item.labels['weight'] === 'number' ? f.item.labels['weight'] : undefined, category: typeof f.item.labels['category'] === 'string' ? f.item.labels['category'] : undefined }, await goalOf(ctx, p, f.item)) : undefined;
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const named = (x: ItemState): ReturnType<typeof namedBy> => namedBy(f.kind.definition, x, members);
    const kept = keptOf((await roundEvents(tx, [s.id], owner, c.id, occurrence)).get(s.id) ?? []);
    const draft = who.hand === 'draft';
    // A draft leaves a field its person wrote, and words that stand already are not written again.
    const left = Object.keys(words).filter((id) => draft && kept.fields[id] && !kept.fields[id].draft);
    const next = Object.fromEntries(Object.entries(words).filter(([id, text]) => !left.includes(id) && !(kept.fields[id]?.text === text && kept.fields[id].draft === draft)));
    const leftWords = left.length ? `${left.join(', ')} ${left.length === 1 ? 'stands' : 'stand'} as its owner wrote ${left.length === 1 ? 'it' : 'them'}` : '';
    const ids = Object.keys(next);
    if (!ids.length && !(sent && (!kept.sent || kept.sent.changed))) return { events: [], line: `unchanged: ${s.key} ${c.name} for ${occurrence}: ${leftWords || (sent ? 'it is sent already, and nothing changed since' : 'those words stand already')}`, key: s.key, named };
    // Sending keeps every field as it stood: what the record said, and the words in each drafted field.
    const whole = sent ? { ...Object.fromEntries(c.goal.flatMap((x) => { const v = x.reads ? computed(x, facts!) : kept.fields[x.id]?.text; return v ? [[x.id, v]] : []; })), ...next } : next;
    return {
      events: [{ id: s.id, data: { type: 'checkpoint', userId: owner, checkpoint: c.id, occurrence, fields: whole, ...(draft ? { draft: true as const } : {}), ...(sent ? { sent: true as const } : {}) } }],
      line: `${s.key} ${sent ? 'sent' : draft ? 'drafted' : 'kept'} ${c.name} for ${occurrence}${ids.length ? `: ${ids.join(', ')}` : ''}${leftWords ? `; ${leftWords}` : ''}`,
      key: s.key,
      named,
    };
  });
}
