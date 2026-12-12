/**
 * A checkpoint in the text space (VAN-3161). A person's pack for a round,
 * `<workspace>#goals.<checkpoint>` at their personal workspace: every
 * goal they own that year with the checkpoint's fields, a long field cut
 * short. One goal's round in full, `GOAL-3#checkpoint.<checkpoint>`. Each
 * answers only its person and their manager.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { badRequest, forbidden } from '../http.ts';
import type { Found } from '../tracking/access.ts';
import { checkpointsFor, readsCheckpoints, roundEvents } from '../tracking/checkpoint-read.ts';
import { goalOf, isGoal, yearOf } from '../tracking/goal.ts';
import { dueOf, factsOf, freshSince, isOccurrence, occurrenceOf, roundYear, staleText } from '../tracking/goal-checkpoint.ts';
import { goalRound, type Pack, type PackField, type PackGoal } from '../tracking/goal-pack.ts';
import { workspaceSlug } from './links.ts';

/** One goal's round of a checkpoint: `checkpoint.mid-year`, or a round it names. */
export const CHECKPOINT_PART = /^checkpoint\.([a-z][a-z0-9-]*)(?::(\d{4}(?:-\d{2}-\d{2})?))?$/;

/** The most of one field a pack shows; the goal's own part reads the rest. */
export const PACK_FIELD_SHOWN = 400;

const day = (at: string): string => at.slice(0, 10);
const indent = (text: string, pad: string): string => text.split('\n').join(`\n${pad}`);

/** One field in lines: its name, how it came to say what it says, and its words. */
function fieldText(f: PackField, pad: string, more?: string): string {
  if (f.how === 'computed') return `${pad}${f.name}: ${f.text ?? 'nothing to read yet'}${f.sentAs !== undefined ? ` (sent as ${f.sentAs})` : ''}`;
  if (f.how === 'open') return `${pad}${f.name}: not written yet${f.ask ? `. It asks: ${f.ask}` : ''}${f.max ? ` (at most ${f.max} characters)` : ''}`;
  const text = f.text ?? '';
  const cut = more !== undefined && text.length > PACK_FIELD_SHOWN;
  const head = `${pad}${f.name} (${f.how === 'drafted' ? 'a draft' : 'written'} ${day(f.at ?? '')}, ${text.length}${f.max ? ` of ${f.max}` : ''} characters):`;
  return `${head}\n${pad}  ${indent(cut ? `${text.slice(0, PACK_FIELD_SHOWN)}...` : text, `${pad}  `)}${cut ? `\n${pad}  the rest: vantage_read ${more}` : ''}`;
}

const sentText = (g: PackGoal): string => (g.sent ? `sent ${day(g.sent.at)}${g.sent.changed ? ', and changed since' : ''}` : 'not sent');

/** A person's pack in text: the task that asks for it, the person's own fields, then each goal with its fields. */
export function packText(v: Pack): string {
  const c = v.checkpoint;
  const round = `${v.workspace}#goals.${c.id}:${v.occurrence}`;
  const drafted = v.goals[0]?.fields.find((f) => f.how !== 'computed')?.id;
  const mine = v.own.find((f) => f.how !== 'computed')?.id;
  const first = v.goals[0]?.key ?? '<goal>';
  const keep = (item: string, field: string): string => `vantage_item {"actions":[{"item":"${item}","checkpoint":{"id":"${c.id}","round":"${v.occurrence}","fields":{"${field}":"..."}}}]}`;
  const send = v.ask ? `Only you send it on: mark ${v.ask.key} done, by your own hand.` : "Only you mark a goal's round sent, on its page.";
  return [
    `${v.readOnly ? `${v.person.name}'s` : 'my'} ${c.name} for ${v.occurrence}, due ${v.due}${c.system ? `, to copy into ${c.system}` : ''}: ${v.goals.length} goal${v.goals.length === 1 ? '' : 's'}, ${v.sent} sent${v.readOnly ? '; you read it as their manager and change nothing' : ''}`,
    ...(v.ask ? [`asked by ${v.ask.key}, ${v.ask.done ? 'done: the round is sent' : 'open'}`] : []),
    ...(v.own.length ? ['For the whole review:', ...v.own.map((f) => fieldText(f, '  '))] : []),
    ...v.goals.flatMap((g) => [
      `${g.key}  ${g.title}  in ${g.workspace}${g.weight !== undefined ? `  weight ${g.weight}` : ''}  ${sentText(g)}`,
      ...g.fields.map((f) => fieldText(f, '  ', `${g.key}#checkpoint.${c.id}:${v.occurrence}`)),
      ...(g.unsure ? ['  needs you: say how sure you are of it this week'] : []),
      ...(g.stale ? [`  look first: ${g.stale}`] : []),
    ]),
    ...(v.quiet ? [`${v.quiet} more ${v.quiet === 1 ? 'needs' : 'need'} nothing this week`] : []),
    ...(v.goals.length || v.closed || v.quiet ? [] : [`${v.readOnly ? 'they own' : 'you own'} no goal for ${roundYear(v.occurrence)}`]),
    ...(v.closed ? [`${v.closed} more of ${v.readOnly ? 'their' : 'your'} goals you may not open`] : []),
    ...(v.readOnly || !drafted ? [] : [`keep a field: ${keep(first, drafted)}. ${send}`]),
    ...(v.readOnly || !mine || !v.ask ? [] : [`keep a field of the whole review on its task: ${keep(v.ask.key, mine)}`]),
    `this round: ${round}. Other checkpoints: ${v.checkpoints.filter((x) => x.id !== c.id).map((x) => `${v.workspace}#goals.${x.id}`).join(', ') || 'none'}`,
  ].join('\n');
}

/** One goal's round of a checkpoint, every field in full, for its person and their manager. */
export async function checkpointPart(ctx: AppContext, p: Principal, f: Found, checkpoint: string, round: string | undefined): Promise<string> {
  const s = f.item;
  if (!isGoal(f.kind.definition)) throw badRequest(`${s.key} is not a goal; only a goal has #checkpoint`);
  const owner = s.owner?.kind === 'user' ? s.owner.id : undefined;
  if (!owner) throw badRequest(`${s.key} is owned by ${s.owner ? 'a team' : 'no one'}, and a checkpoint is one person's review; it keeps none`);
  if (!(await readsCheckpoints(ctx.dbRead, p, owner))) throw forbidden(`${s.key}'s checkpoints are read by its owner and their manager, and nobody else`);
  const today = dayOf();
  const year = round ? roundYear(round) : (yearOf(s.labels) ?? Number(today.slice(0, 4)));
  const list = await checkpointsFor(ctx.dbRead, p.orgId, owner, year, f.kind.definition);
  const c = list.find((x) => x.id === checkpoint);
  if (!c) throw badRequest(`${s.key}'s review has no checkpoint ${checkpoint}; it has ${list.map((x) => `${x.id} (${x.name})`).join(', ')}`);
  const occurrence = round ?? occurrenceOf(c, year, today);
  if (!isOccurrence(c, occurrence)) throw badRequest(c.every ? `a round of ${c.name} is the Monday of its week: ${s.key}#checkpoint.${c.id}:${occurrenceOf(c, year, today)}` : `a round of ${c.name} is its year: ${s.key}#checkpoint.${c.id}:${year}`);
  const g = await goalOf(ctx, p, s);
  const weight = typeof s.labels['weight'] === 'number' ? s.labels['weight'] : undefined;
  const facts = factsOf({ title: s.title, state: s.state, weight, category: typeof s.labels['category'] === 'string' ? s.labels['category'] : undefined }, g);
  const events = (await roundEvents(ctx.dbRead, [s.id], owner, c.id, occurrence)).get(s.id) ?? [];
  const row = goalRound(c, { key: s.key, title: s.title, workspace: await workspaceSlug(ctx, s.workspaceId), weight }, facts, events, staleText(g.measure, freshSince(list, dueOf(c, occurrence))));
  return [
    `${s.key} ${c.name} for ${occurrence}, due ${dueOf(c, occurrence)}${c.system ? `, to copy into ${c.system}` : ''}: ${sentText(row)}`,
    ...row.fields.map((x) => fieldText(x, '  ')),
    ...(row.stale ? [`  look first: ${row.stale}`] : []),
  ].join('\n');
}
