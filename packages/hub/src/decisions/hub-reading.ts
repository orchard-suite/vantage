/**
 * The hub reads a retired word of prose by meaning (VAN-3195). Code cannot
 * be sure what replaces a plain word such as Schedule: it depends on the
 * sentence, which may mean something else, tell history, or quote a
 * person. So the hub's writing model reads each paragraph that still says
 * the word, and answers rewrite or keep. A rewrite changes the name and
 * the few words that must agree with it, and nothing inside a quote, a
 * block quote, or code font: the hub checks that itself and takes no
 * rewrite that fails. What a person said (`said`) is never read, and
 * neither is the Decision of a record that quotes its person: those are
 * their words (VAN-0017). A second read then checks each rewrite as a
 * newcomer would, and one that does not read right, or that moved the
 * meaning, is left as it was.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { namePattern } from '../text/retired-words.ts';
import type { JsonAsk } from '../writing/title-judge.ts';
import { writingModel } from '../writing/title-judge.ts';
import { hubWrite } from './hub-wording.ts';
import { placedById, placedByRef, type DecisionFields } from './repo.ts';
import { fieldsOf } from './write.ts';

/** A retired word of prose one record still says, and the record that retired it. */
export interface WordRead {
  readonly recordId: string;
  /** The record that says it, by citation. */
  readonly record: string;
  readonly cited: string;
  readonly use: string;
  /** The record that retired the word, by citation. */
  readonly by?: string | undefined;
}

/** What the hub did with it: the line a person reads, and whether the record changed. */
export interface WordReading {
  readonly how: 'rewrote' | 'kept';
  readonly line: string;
}

/** The parts of a paragraph the hub never changes: code font, quoted words, and a block quote's lines. */
const HELD = /```[\s\S]*?```|`[^`\n]*`|"[^"\n]*"|“[^”\n]*”|^[ \t]*>.*$/gm;

/** A paragraph with its held parts taken out. */
export const open = (text: string): string => text.replace(HELD, ' ');

/** The held parts of a paragraph, in order. */
export const held = (text: string): string[] => text.match(HELD) ?? [];

const words = (text: string): string[] => open(text).toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** How many of `a`'s words `b` lacks, counting repeats. */
function lost(a: readonly string[], b: readonly string[]): number {
  const left = new Map<string, number>();
  for (const w of b) left.set(w, (left.get(w) ?? 0) + 1);
  let n = 0;
  for (const w of a) {
    const have = left.get(w) ?? 0;
    if (have) left.set(w, have - 1);
    else n++;
  }
  return n;
}

/** Words that may change beside each use of the name, so a or an, a plural, and a verb can agree. */
const SLACK = 4;

/**
 * Why a rewrite of one paragraph is not taken, or nothing when it is: it
 * still says the word, it changed a held part, or it changed more than the
 * name and the words that agree with it.
 */
export function refusal(before: string, after: string, name: string, use: string): string | undefined {
  const pattern = namePattern(name);
  if (pattern.test(open(after))) return `it still says ${name}`;
  if (JSON.stringify(held(before)) !== JSON.stringify(held(after))) return 'it changed words in quotes or code font';
  const uses = open(before).match(new RegExp(pattern.source, `${pattern.flags}g`))?.length ?? 0;
  const [a, b] = [words(before), words(after)];
  if (lost(a, b) > uses * (words(name).length + SLACK)) return 'it took out more than the name';
  if (lost(b, a) > uses * (words(use).length + SLACK)) return 'it added more than the new name';
  return undefined;
}

const PROSE = ['title', 'context', 'decision', 'design', 'consequences'] as const;
type Prose = (typeof PROSE)[number];

interface Spot {
  readonly field: Prose;
  /** The paragraph's place among the field's paragraphs. */
  readonly at: number;
  readonly text: string;
}

/** A fenced block: held whole, wherever its blank lines fall. */
const FENCE = /(```[\s\S]*?```)/;
/** Where one paragraph ends and the next begins: blank lines, or the line break before a list item, each with the indent that follows. */
const BREAK = /(\n(?:[ \t]*\n)+[ \t]*|\n[ \t]*(?=(?:[-*+]|\d+\.)[ \t]))/;

/**
 * A text as the paragraphs the hub reads one at a time, with what sits
 * between them, so joining them gives the text back. One item of a list is
 * a paragraph of its own: a long list with no blank line is never one
 * paragraph the model must write out whole to change one word.
 */
const paragraphs = (text: string): string[] => text.split(FENCE).flatMap((part, i) => (i % 2 ? [part] : part.split(BREAK)));

/** A model token holds about this many characters of prose, counted low so an answer is never cut short. */
const CHARS_A_TOKEN = 3;
/** The tokens an answer spends on each paragraph beside its text: the number, the verdict, and why. */
const VERDICT_TOKENS = 200;

/** The room an answer needs to give a verdict on each paragraph, and to write out `chars` of text. */
export const roomFor = (count: number, chars = 0): number => 500 + count * VERDICT_TOKENS + Math.ceil(chars / CHARS_A_TOKEN);

/** The prose of a record the hub may reword. The Decision of a record that quotes its person (`said`) is their words (VAN-0017), so it is held whole. */
export const openFields = (f: Pick<DecisionFields, 'said'>): readonly Prose[] => (f.said.length ? PROSE.filter((p) => p !== 'decision') : PROSE);

/** Each paragraph of the record's open prose that says the word outside a held part. */
export function spotsOf(f: Pick<DecisionFields, Prose | 'said'>, name: string): Spot[] {
  const pattern = namePattern(name);
  return openFields(f).flatMap((field) => paragraphs(f[field]).flatMap((text, at) => (pattern.test(open(text)) ? [{ field, at, text }] : [])));
}

const Answer = z.object({ paragraphs: z.array(z.object({ n: z.number().int(), verdict: z.enum(['rewrite', 'keep']), text: z.string().optional(), why: z.string().max(400) })) });

const SCHEMA = {
  type: 'object',
  required: ['paragraphs'],
  properties: {
    paragraphs: {
      type: 'array',
      items: {
        type: 'object',
        required: ['n', 'verdict', 'why'],
        properties: {
          n: { type: 'integer', description: 'The paragraph number' },
          verdict: { type: 'string', enum: ['rewrite', 'keep'] },
          text: { type: 'string', description: 'For rewrite: the whole paragraph with the new name' },
          why: { type: 'string', description: 'One short sentence a person reads: why it was rewritten or kept' },
        },
      },
    },
  },
} as const;

const SYSTEM = `You fix one retired name in a decision record. A later record retired the name and says what to say in its place. You get each paragraph of an older record that still says the old name.

For each paragraph, answer one of two verdicts.
- rewrite: the old name means the retired idea here. Give the whole paragraph back with the new name. Change only the name and the few words beside it that must agree with the new one: a or an, a plural, the form of a verb. Change no other word, no punctuation, and no order. Change nothing inside quotes, a block quote, or code font.
- keep: the old name means something else here, such as the everyday word or another product's term; or the sentence tells history, what the thing was called then, or names an old part by the name it had; or the old name sits in a person's own words. Give no text.

What to say in its place is not always a name that drops in. It may be a phrase, or a choice of words for different meanings. Then pick the word that fits this sentence, and reword the few words beside it so the paragraph reads as plain, correct English a person would write. Never drop a phrase in where a noun stood. When the paragraph cannot read right within those limits, answer keep.

When you are not sure the old name means the retired idea, answer keep. Say why in one short plain sentence.`;

const Checked = z.object({ paragraphs: z.array(z.object({ n: z.number().int(), pass: z.boolean(), why: z.string().max(400) })) });

const CHECK_SCHEMA = {
  type: 'object',
  required: ['paragraphs'],
  properties: {
    paragraphs: {
      type: 'array',
      items: {
        type: 'object',
        required: ['n', 'pass', 'why'],
        properties: {
          n: { type: 'integer', description: 'The paragraph number' },
          pass: { type: 'boolean' },
          why: { type: 'string', description: 'One short sentence a person reads: why it passes or fails' },
        },
      },
    },
  },
} as const;

const CHECK = `You check a wording fix to a decision record. A retired name was replaced in each paragraph. You get each paragraph as it was and as it is now.

Pass a paragraph only when both of these hold.
- It reads as plain, correct English a person would write. Fail it when the new words were dropped in where they do not fit: a phrase standing where a noun was, a sentence that no longer parses, a name that now reads oddly.
- It says what it said before, with the new name for the same idea. Fail it when the meaning moved, or when the old name was the name of an old part and the sentence tells history.

When you are not sure, fail it. Say why in one short plain sentence.`;

/** A rewrite the first read gave and the hub's own checks took. */
interface Taken {
  readonly spot: Spot;
  readonly text: string;
}

/** The rewrites that read right to a second reader, and why each of the others did not. */
async function checked(ask: JsonAsk, model: string, w: WordRead, taken: readonly Taken[]): Promise<{ readonly pass: Taken[]; readonly failed: string[] }> {
  if (!taken.length) return { pass: [], failed: [] };
  const prompt = [`<retired name="${w.cited}" say="${w.use}" />`, ...taken.map((t, i) => `<paragraph n="${i + 1}">\n<before>\n${t.spot.text}\n</before>\n<after>\n${t.text}\n</after>\n</paragraph>`)].join('\n');
  const answer = Checked.parse(await ask({ model, system: CHECK, prompt, schema: CHECK_SCHEMA, maxTokens: roomFor(taken.length) }));
  const pass: Taken[] = [];
  const failed: string[] = [];
  for (const [i, t] of taken.entries()) {
    const a = answer.paragraphs.find((x) => x.n === i + 1);
    if (!a) throw new Error(`the check gave no verdict for paragraph ${i + 1} of ${w.record}`);
    if (a.pass) pass.push(t);
    else failed.push(a.why.trim());
  }
  return { pass, failed };
}

/**
 * Reads one retired word of prose in one record. Answers what the hub did,
 * or undefined when the record no longer says it outside a held part.
 * Throws when the model does not answer or a rewrite is refused, so the
 * finding waits for the next read and no person is asked.
 */
export async function readWord(ctx: AppContext, orgId: string, w: WordRead, ask: JsonAsk): Promise<WordReading | undefined> {
  const row = await placedById(ctx.db, orgId, w.recordId);
  if (!row) return undefined;
  const f = fieldsOf(row);
  const spots = spotsOf(f, w.cited);
  if (!spots.length) {
    // The finder reads quoted words and a person's own Decision too; the hub never changes them, so a name only they hold is kept.
    const quoted = PROSE.some((field) => namePattern(w.cited).test(f[field].replace(/`[^`\n]*`/g, ' ')));
    return quoted ? { how: 'kept', line: `The hub read where ${w.record} says "${w.cited}" and kept it: the name sits in quoted words or in what its person decided in their own words, which the hub never changes. Nothing changed, and nobody has anything to do.` } : undefined;
  }
  const by = w.by ? await placedByRef(ctx.db, orgId, w.by) : undefined;
  const prompt = [
    `<retired name="${w.cited}" say="${w.use}"${w.by ? ` by="${w.by}"` : ''}>`,
    by ? `${by.title}\n\n${by.decision.slice(0, 1500)}` : '',
    '</retired>',
    ...spots.map((s, i) => `<paragraph n="${i + 1}" of="${s.field}">\n${s.text}\n</paragraph>`),
  ].join('\n');
  // The answer writes each rewritten paragraph out whole, so its room is what those paragraphs hold.
  const room = roomFor(spots.length, spots.reduce((n, x) => n + x.text.length, 0));
  const answer = Answer.parse(await ask({ model: writingModel(ctx), system: SYSTEM, prompt, schema: SCHEMA, maxTokens: room }));
  const next: Record<Prose, string[]> = { title: paragraphs(f.title), context: paragraphs(f.context), decision: paragraphs(f.decision), design: paragraphs(f.design), consequences: paragraphs(f.consequences) };
  const kept: string[] = [];
  const taken: Taken[] = [];
  for (const [i, s] of spots.entries()) {
    const a = answer.paragraphs.find((x) => x.n === i + 1);
    if (!a) throw new Error(`the model gave no verdict for paragraph ${i + 1} of ${w.record}`);
    if (a.verdict === 'keep') {
      kept.push(a.why.trim());
      continue;
    }
    const text = (a.text ?? '').trim();
    const no = text ? refusal(s.text, text, w.cited, w.use) : 'it gave no text';
    if (no) throw new Error(`the rewrite of ${w.record}'s ${s.field} is not taken: ${no}`);
    taken.push({ spot: s, text: s.field === 'title' ? text.slice(0, 200) : text });
  }
  // A second read, as a newcomer: a rewrite that does not read right stays as it was.
  const { pass, failed } = await checked(ask, writingModel(ctx), w, taken);
  for (const t of pass) next[t.spot.field][t.spot.at] = t.text;
  kept.push(...failed);
  const rewrote = pass.length;
  const from = w.by ? `, as ${w.by} decided` : '';
  if (!rewrote) return { how: 'kept', line: `The hub read where ${w.record} says "${w.cited}" and kept it: ${sentence(kept[0] ?? 'it does not mean the retired idea')} Nothing changed, and nobody has anything to do.` };
  const line = `${w.record} now says ${w.use} where it said "${w.cited}", in ${rewrote} paragraph${rewrote === 1 ? '' : 's'}${from}.${kept.length ? ` It kept ${kept.length} other${kept.length === 1 ? '' : 's'}: ${sentence(kept[0]!)}` : ''} The hub made this wording fix itself, by meaning (VAN-3195). To undo it, patch the old words back: the record's history shows them.`;
  const fields: DecisionFields = { ...f, title: next.title.join(''), context: next.context.join(''), decision: next.decision.join(''), design: next.design.join(''), consequences: next.consequences.join('') };
  await hubWrite(ctx, orgId, row, fields, line);
  return { how: 'rewrote', line };
}

const sentence = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);
