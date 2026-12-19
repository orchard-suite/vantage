/**
 * The hub reads a retired word of prose by meaning (VAN-3195). Code cannot
 * be sure what replaces a plain word such as Schedule: it depends on the
 * sentence, which may mean something else, tell history, or quote a
 * person. So the hub's writing model reads each paragraph that still says
 * the word, and answers rewrite or keep. A rewrite changes the name and
 * the few words that must agree with it, and nothing inside a quote, a
 * block quote, or code font: the hub checks that itself and takes no
 * rewrite that fails. What a person said (`said`) is never read.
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

const paragraphs = (text: string): string[] => text.split(/(\n[ \t]*\n)/);

/** Each paragraph of the record's prose that says the word outside a held part. */
export function spotsOf(f: Pick<DecisionFields, Prose>, name: string): Spot[] {
  const pattern = namePattern(name);
  return PROSE.flatMap((field) => paragraphs(f[field]).flatMap((text, at) => (pattern.test(open(text)) ? [{ field, at, text }] : [])));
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
- keep: the old name means something else here, such as the everyday word or another product's term; or the sentence tells history, what the thing was called then; or the old name sits in a person's own words. Give no text.

When you are not sure the old name means the retired idea, answer keep. Say why in one short plain sentence.`;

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
    // The finder reads quoted words too; the hub never changes them, so a name only they hold is kept.
    const quoted = PROSE.some((field) => namePattern(w.cited).test(f[field].replace(/`[^`\n]*`/g, ' ')));
    return quoted ? { how: 'kept', line: `The hub read where ${w.record} says "${w.cited}" and kept it: the name sits in quoted words, which the hub never changes. Nothing changed, and nobody has anything to do.` } : undefined;
  }
  const by = w.by ? await placedByRef(ctx.db, orgId, w.by) : undefined;
  const prompt = [
    `<retired name="${w.cited}" say="${w.use}"${w.by ? ` by="${w.by}"` : ''}>`,
    by ? `${by.title}\n\n${by.decision.slice(0, 1500)}` : '',
    '</retired>',
    ...spots.map((s, i) => `<paragraph n="${i + 1}" of="${s.field}">\n${s.text}\n</paragraph>`),
  ].join('\n');
  const answer = Answer.parse(await ask({ model: writingModel(ctx), system: SYSTEM, prompt, schema: SCHEMA, maxTokens: 4000 }));
  const next: Record<Prose, string[]> = { title: paragraphs(f.title), context: paragraphs(f.context), decision: paragraphs(f.decision), design: paragraphs(f.design), consequences: paragraphs(f.consequences) };
  const kept: string[] = [];
  let rewrote = 0;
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
    next[s.field][s.at] = s.field === 'title' ? text.slice(0, 200) : text;
    rewrote++;
  }
  const from = w.by ? `, as ${w.by} decided` : '';
  if (!rewrote) return { how: 'kept', line: `The hub read where ${w.record} says "${w.cited}" and kept it: ${sentence(kept[0] ?? 'it does not mean the retired idea')} Nothing changed, and nobody has anything to do.` };
  const line = `${w.record} now says ${w.use} where it said "${w.cited}", in ${rewrote} paragraph${rewrote === 1 ? '' : 's'}${from}.${kept.length ? ` It kept ${kept.length} other${kept.length === 1 ? '' : 's'}: ${sentence(kept[0]!)}` : ''} The hub made this wording fix itself, by meaning (VAN-3195). To undo it, patch the old words back: the record's history shows them.`;
  const fields: DecisionFields = { ...f, title: next.title.join(''), context: next.context.join(''), decision: next.decision.join(''), design: next.design.join(''), consequences: next.consequences.join('') };
  await hubWrite(ctx, orgId, row, fields, line);
  return { how: 'rewrote', line };
}

const sentence = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);
