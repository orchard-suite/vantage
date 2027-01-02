/**
 * The door an agent's item action goes through (VAN-0014 point 5): every
 * text in it that a person will read (`ITEM_READERS` says which) is read by
 * the cold reader before the action runs. A card is read whole, with the
 * lines the hub draws on it; anything else is read as words that tell.
 * What comes out is the same action, in plainer words where the hub had to
 * say them.
 */
import { ITEM_READERS, itemTexts, textsOf, withTexts, type SentText } from '@vantage/mcp';
import { parseDecisionRef } from '@vantage/model';
import { isAgent, type Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { registryByPrefix } from '../decisions/repo.ts';
import { leadOf } from '../desk/approval-card.ts';
import { findReadable, type Found } from '../tracking/access.ts';
import { shapeOf } from '../tracking/ask-shape.ts';
import { bodyOf } from '../tracking/item-turn.ts';
import { NOTE_MAX, type EventData, type Question } from '../tracking/state.ts';
import { startShapeOf } from '../tracking/start-ask.ts';
import { stepsOf, stepText, type StepLine } from '../tracking/step-ask.ts';
import { askBeside, askPieces, stepBeside, stepPieces } from '../writing/card-pieces.ts';
import { plainAtDoor, type AtDoor, type Plain } from '../writing/words-door.ts';
import type { Piece } from '../writing/words-judge.ts';
import type { Action } from './item-tools.ts';

/** What each kind of words is to its reader, where "Why" does not say it. */
const IS: Readonly<Record<string, string>> = {
  note: 'A note on this work',
  'note_edit.text': 'A note on this work',
  'finish.summary': 'What the agent says it did',
  'align.brief': 'How the request was weighed',
  'suggest.values.note': 'The suggested ruling, and why',
  'suggest.unsure': 'What it would need to know',
  'suggest.set.need': 'The need these requests share',
  'showcase.sentence': 'What the finished work does',
  'attach.caption': 'What the picture shows',
  'note_settle.outcome': 'What came of it',
  'link.why': 'Why this work waits on the other',
  ask: 'The explanation of the card',
};

/** A question or a Start card as its reader gets it, or nothing when its shape is one the ask itself refuses. */
function askCard(a: Action): Pick<AtDoor, 'what' | 'pieces' | 'beside' | 'fit'> | undefined {
  const shaped = (x: Action) => (x.work ? startShapeOf(x, x.work) : shapeOf(x.ask!, x));
  const refuses = (x: Action): string | undefined => {
    try {
      shaped(x);
      return undefined;
    } catch (err) {
      return (err as Error).message;
    }
  };
  if (refuses(a) !== undefined) return undefined;
  return {
    what: 'card',
    pieces: askPieces({ ...a, ask: a.ask! }),
    beside: askBeside({ ...a, plain: !!a.work && !a.choices?.length, start: !!a.work, choices: shaped(a).choices ?? [] }),
    fit: (next) => refuses(withTexts(a, next)),
  };
}

/** The steps of one task as the one card they make; a step the card shows already is not read again. */
function stepCard(a: Action, shown: readonly Question[]): Pick<AtDoor, 'what' | 'pieces' | 'beside' | 'fit'> | undefined {
  try {
    stepsOf(a.task!);
  } catch {
    return undefined;
  }
  const known = new Set(shown.flatMap((q) => (q.step ? [q.text, q.sent ?? q.text] : [])));
  return {
    what: 'card',
    pieces: stepPieces((a.task!.steps ?? []).map((s) => (known.has(stepText(s.title.trim(), s.body?.trim())) ? undefined : s)), a.task!.late),
    beside: stepBeside(a.task!.steps ?? []),
    fit: (next) => {
      try {
        stepsOf(withTexts(a, next).task!);
        return undefined;
      } catch (err) {
        return (err as Error).message;
      }
    },
  };
}

/** A name in a note's words, such as @user or an address, asks that person to read it. */
const NAMES = /(?:^|[\s(])@[\w.]/;

/** Whether an action's note is for a person. Beside an act, a note says why and people read it. Alone, it is for the next worker unless it says otherwise, answers someone, names someone, or is public. One sent out by mail always is. */
export function noteIsForPerson(a: Pick<Action, 'note' | 'reader' | 'to' | 'audience' | 'draft' | 'reply_to' | 'send_to' | 'answer_from'>, alone: boolean): boolean {
  if (!alone || a.send_to?.length || a.answer_from || a.draft) return true;
  if (a.reader) return a.reader === 'person';
  return a.to === undefined && (a.audience === 'public' || a.reply_to !== undefined || NAMES.test(a.note ?? ''));
}

const QUIET = new Set(['item', 'key', 'note', 'from', 'to', 'audience', 'draft', 'files', 'reader', 'reply_to', 'replaces', 'send_to', 'answer_from']);

/** Whether the note an edit changes is one people read. */
async function editsForPerson(ctx: AppContext, f: Found, a: NonNullable<Action['note_edit']>): Promise<boolean> {
  const row = await maybe<{ data: EventData; agent_id: string | null }>(ctx.db, 'select data, agent_id from item_events where item_id = $1 and position = $2', [f.item.id, a.id]);
  if (!row) return false;
  return row.data.type !== 'noted' || a.audience === 'public' || row.data.audience === 'public' || row.data.draft === true || row.data.reader === 'person' || row.data.re !== undefined || !row.agent_id;
}

/** The texts of an action a person reads, each as words that tell. */
async function telling(ctx: AppContext, a: Action, f: Found | undefined, record: boolean): Promise<Piece[]> {
  const alone = Object.entries(a).every(([k, v]) => v === undefined || QUIET.has(k));
  const reads = async (t: SentText): Promise<boolean> => {
    // What a person said to do is kept in their words.
    if (t.path === 'note') return a.start === undefined && (record || noteIsForPerson(a, alone));
    if (t.path === 'note_edit.text') return !!f && editsForPerson(ctx, f, a.note_edit!);
    if (t.at === 'suggest.values.note') return true;
    return ITEM_READERS[t.path] === 'person';
  };
  const texts = textsOf(a);
  const mine = await Promise.all(texts.map(reads));
  return texts
    .filter((_, i) => mine[i])
    .map((t): Piece => {
      const max = itemTexts().get(t.path) ?? NOTE_MAX;
      return { at: t.at, is: IS[t.at] ?? IS[t.path] ?? 'Why', text: t.text, max, ...(t.text.includes('\n') || max > 1_000 ? { lines: true as const } : {}) };
    });
}

/** What the door says of an action: the action to run, the words it took the place of, and what the answer adds. */
export interface Through {
  readonly action: Action;
  readonly was: Plain['was'];
  readonly said: string;
  /** It is a card, and the reader passed it as it goes through. */
  readonly cardRead?: true | undefined;
}

/** A task in new words, each changed step with the words it was sent in, so the same step sent again is known. */
function sentAs(was: Action, now: Action): Action {
  if (!now.task?.steps) return now;
  const words = (s: StepLine): string => stepText(s.title.trim(), s.body?.trim());
  return { ...now, task: { ...now.task, steps: now.task.steps.map((s, i) => (words(s) === words(was.task!.steps![i]!) ? s : { ...s, sent: words(was.task!.steps![i]!) })) } };
}

/** Reads what an action says to a person. Throws the words' refusal the first time they stop the reader. */
export async function throughDoor(ctx: AppContext, p: Principal, a: Action): Promise<Through> {
  const as: Through = { action: a, was: {}, said: '' };
  if (!isAgent(p) || p.mirror || p.module || !a.item) return as;
  const f = await findReadable(ctx, p, a.item).catch(() => undefined);
  const ref = f ? undefined : parseDecisionRef(a.item);
  const record = ref?.kind === 'qualified' && !!(await registryByPrefix(ctx.db, p.orgId, ref.prefix));
  // An item the caller cannot open is the act's to refuse.
  if (!f && !record) return as;
  const card = a.ask !== undefined && !a.explain ? askCard(a) : a.task ? stepCard(a, f?.item.questions ?? []) : undefined;
  if (!card && (a.task || (a.ask !== undefined && !a.explain))) return as;
  const w: AtDoor = {
    ...(card ?? { what: 'telling', pieces: await telling(ctx, a, f, record) }),
    place: placeOf(a),
    ...(f ? { itemId: f.item.id, on: `${f.item.key} (${f.item.title})` } : {}),
  };
  if (!w.pieces.length) return as;
  const facts = f && !f.publicly ? leadOf(await bodyOf(ctx, f.item)) : '';
  const plain = await plainAtDoor(ctx, p, facts ? { ...w, facts } : w);
  return plain ? { action: sentAs(a, withTexts(a, plain.now)), was: plain.was, said: plain.said, ...(card && plain.pass ? { cardRead: true as const } : {}) } : as;
}

/** The act that carries the words, so a second try is known from a first. */
function placeOf(a: Action): string {
  return Object.entries(a).find(([k, v]) => v !== undefined && !QUIET.has(k) && !['header', 'why', 'title', 'labels', 'owner'].includes(k))?.[0] ?? 'note';
}
