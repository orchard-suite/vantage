/**
 * A round of a checkpoint, kept on a goal (VAN-3161): the words of each
 * drafted field, and whether its person sent it on. It is a `checkpoint`
 * event that changes nothing else of the goal. The goal's owner writes
 * any drafted field and marks the round sent, by their own hand. An agent
 * they asked writes for them and never marks it sent. A job or a
 * background run drafts, and a draft never takes the place of words the
 * person wrote. A computed field is never written: it reads the record.
 * The person's own fields, once across their goals, are kept the same way
 * on the task that asks them for the round; marking that task done sends
 * the whole pack (checkpoint-sent.ts). Only the person and their manager
 * read a round back (time-seen.ts).
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { badRequest, forbidden } from '../http.ts';
import { findItem, requireAuthor } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { goalOf, isGoal, yearOf } from './goal.ts';
import { factsOf, isOccurrence, keptOf, mondayOf, occurrenceOf, roundYear, snapshot } from './goal-checkpoint.ts';
import { askLabels, checkpointsFor, keeperOf, roundEvents } from './checkpoint-read.ts';
import type { CheckpointField } from './goal-settings.ts';
import { rootOf } from './kinds.ts';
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

const names = (fields: readonly CheckpointField[]): string => fields.filter((f) => f.drafted).map((f) => f.id).join(', ') || 'none';

/** Keeps drafted fields of a round of a checkpoint on a goal, or marks the round sent; on the task that asks a person for the round, keeps their own fields. */
export async function keepCheckpoint(ctx: AppContext, p: Principal, ref: string, input: KeepInput, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  const ask = rootOf(f.kind.definition) === 'task' ? askLabels(f.item.labels) : undefined;
  if (!ask && !isGoal(f.kind.definition)) throw badRequest(`${f.item.key} is not a goal; a checkpoint is kept on a goal, and its person's own fields on the task that asks them for the round`);
  const who = keeperOf(p, f.item);
  if ('refused' in who) throw forbidden(who.refused);
  const owner = f.item.owner!.id;
  const year = ask ? roundYear(ask.round) : (yearOf(f.item.labels) ?? Number(dayOf().slice(0, 4)));
  const list = await checkpointsFor(ctx.db, p.orgId, owner, year, ask ? {} : f.kind.definition);
  if (ask && input.checkpoint !== ask.checkpoint) throw badRequest(`${f.item.key} asks for ${ask.checkpoint}, round ${ask.round}; it keeps no other checkpoint`);
  const c = list.find((x) => x.id === input.checkpoint);
  if (!c) throw badRequest(`${f.item.key}'s review has no checkpoint ${input.checkpoint}; it has ${list.map((x) => `${x.id} (${x.name})`).join(', ')}`);
  const occurrence = input.occurrence ?? ask?.round ?? occurrenceOf(c, year, dayOf());
  if (ask && occurrence !== ask.round) throw badRequest(`${f.item.key} asks for round ${ask.round} of ${c.name}; it keeps no other round`);
  if (!isOccurrence(c, occurrence)) throw badRequest(c.every ? `a round of ${c.name} is the Monday of its week, such as ${mondayOf(dayOf())}` : `a round of ${c.name} is its year, such as ${year}`);
  const sent = input.sent === true;
  if (sent && ask) throw badRequest(`mark ${f.item.key} done to send ${c.name} on: that keeps every goal of the pack as it stood`);
  if (sent && who.hand !== 'own') throw forbidden(`only ${f.item.key}'s owner marks ${c.name} sent, by their own hand: sending it on is theirs to do`);
  const fields = ask ? c.person : c.goal;
  const words: Record<string, string> = {};
  for (const [id, raw] of Object.entries(input.fields ?? {})) {
    const field = fields.find((x) => x.id === id);
    if (!field) throw badRequest(`${c.name} has no field ${id} for ${ask ? 'its person' : 'a goal'}; its drafted fields are ${names(fields)}`);
    if (field.reads) throw badRequest(`${field.name} reads ${ask ? "its person's goals" : `the goal's ${field.reads}`} and is never written; change the goal and it follows`);
    const text = raw.trim();
    if (!text && who.hand === 'draft') throw badRequest(`a draft of ${field.name} says something; leave the field out to leave it as it stands`);
    const max = field.max ?? NOTE_MAX;
    if (text.length > max) throw badRequest(tooLong(id, text.length, `${field.name} is at most ${max} characters${field.max ? `, the most ${c.system ?? 'the review system'} takes` : ''}`));
    words[id] = text;
  }
  if (!sent && !Object.keys(words).length) throw badRequest(`name a field of ${c.name} to keep (${names(fields)})${ask ? '' : ', or send sent: true'}`);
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
    const whole = sent ? { ...snapshot(fields, facts!, kept), ...next } : next;
    return {
      events: [{ id: s.id, data: { type: 'checkpoint', userId: owner, checkpoint: c.id, occurrence, fields: whole, ...(draft ? { draft: true as const } : {}), ...(sent ? { sent: true as const } : {}) } }],
      line: `${s.key} ${sent ? 'sent' : draft ? 'drafted' : 'kept'} ${c.name} for ${occurrence}${ids.length ? `: ${ids.join(', ')}` : ''}${leftWords ? `; ${leftWords}` : ''}`,
      key: s.key,
      named,
    };
  });
}
