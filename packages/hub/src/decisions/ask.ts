/**
 * What a record asks the person it waits on (VAN-0024): the whole question
 * in plain words with an everyday example, two to four choices that each
 * say what they cost, the writer's pick with why, and which choice is the
 * one accepting the record decides. The writer supplies it when it
 * proposes, and the hub refuses a proposal without it. Every surface draws
 * it with the one question card (VAN-3142, VAN-3147), and a choice is the
 * ruling: the deciding choice accepts the record, and any other declines
 * it with that choice as the reason. The words of the choice, as they were
 * put, become what its person said (VAN-0017).
 */
import { z } from 'zod';
import type { AskCard, CardChoice } from '../tracking/questions.ts';
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { titleFaults } from '../writing/title.ts';
import { writingSetting } from '../writing/settings.ts';
import { SAID_MAX } from './types.ts';

/** The longest question a record asks: what it is about, an example, and the question, read in one breath. */
export const ASK_QUESTION_MAX = 800;
const LABEL_MAX = 120;
const LINE_MAX = 200;

const oneLine = (what: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${what} is one line`)
    .max(max, `${what} is at most ${max} characters`)
    .refine((v) => !v.includes('\n'), `${what} is one line`);

export const AskChoiceSchema = z
  .object({
    /** The answer as a person says it: "Yes, bring them over". */
    label: oneLine('a choice label', LABEL_MAX),
    /** What it does and what it costs, in one line. */
    line: oneLine('a choice line', LINE_MAX),
    /** The writer's pick. */
    pick: z.literal(true).optional(),
    /** Why the writer picks it, on the pick. */
    because: oneLine('because', LINE_MAX).optional(),
    /** The choice accepting the record decides. */
    decides: z.literal(true).optional(),
  })
  .strict();

/** The shape the refusals name. */
export const ASK_SHAPE = `ask: { question: the whole question in plain words, what it is about with an everyday example and then the question itself, at most ${ASK_QUESTION_MAX} characters (guide#writing-a-title says how plain); choices: 2 to 4, each { label: the answer as a person says it, line: what it does and what it costs in one line, decides: true on the one choice accepting this record decides, pick: true and because: why, on your pick } } (guide#asking-for-a-ruling, VAN-0024)`;

export const AskSchema = z
  .object({
    question: z.string().trim().min(20, 'the question says what it is about, an example, and then asks').max(ASK_QUESTION_MAX, `the question is at most ${ASK_QUESTION_MAX} characters`),
    choices: z.array(AskChoiceSchema).min(2, 'an ask offers 2 to 4 choices').max(4, 'an ask offers 2 to 4 choices'),
  })
  .strict()
  .superRefine((a, c) => {
    if (a.choices.filter((x) => x.decides).length !== 1) c.addIssue({ code: 'custom', message: 'exactly one choice has decides: true, the one accepting this record decides' });
    const picks = a.choices.filter((x) => x.pick);
    if (picks.length !== 1) c.addIssue({ code: 'custom', message: 'exactly one choice has pick: true, your pick' });
    else if (!picks[0]!.because) c.addIssue({ code: 'custom', message: 'your pick says why in because, one line' });
    if (a.choices.some((x) => x.because && !x.pick)) c.addIssue({ code: 'custom', message: 'because goes only on the pick' });
    if (new Set(a.choices.map((x) => x.label.toLowerCase())).size !== a.choices.length) c.addIssue({ code: 'custom', message: 'each choice has its own label' });
  });
export type RecordAsk = z.infer<typeof AskSchema>;

/** The ask, checked, or the refusal that names what is wrong and the whole shape. */
export function askOf(value: unknown): RecordAsk {
  const r = AskSchema.safeParse(value);
  if (r.success) return r.data;
  throw new AskError(`${r.error.issues.map((i) => i.message).join('; ')}. ${ASK_SHAPE}`);
}

export class AskError extends Error {}

/** How the card heads a record's question. */
const HEADER = 'Your decision';

/** The record's ask as the one question card, answered by its rule route; `forOwner` when an admin rules for the person it waits on. */
export function askCard(d: { readonly ref: string; readonly ask: RecordAsk }, why?: string): AskCard {
  const choices: CardChoice[] = d.ask.choices.map((c) => ({ label: c.label, line: c.line, ...(c.pick ? { pick: true as const, ...(c.because ? { because: c.because } : {}) } : {}), then: c.decides ? 'Accepts the record: it takes effect now.' : 'Turns the record down: whoever wrote it gets your answer and rewrites it.', note: 'optional' as const }));
  return {
    id: null,
    header: HEADER,
    ...(why ? { why } : {}),
    text: d.ask.question,
    choices,
    multi: false,
    api: `/api/v1/decisions/${encodeURIComponent(d.ref)}/rule`,
    kind: 'approval',
  };
}

/** An answer to the ask, as the card or an agent sends it to the rule route. */
export const AskAnswerSchema = z
  .object({
    option: z.string().trim().min(1).max(LABEL_MAX),
    text: z.string().trim().max(400).optional(),
    /** The card names its question; a record has one. */
    question: z.string().nullable().optional(),
    forOwner: z.literal(true).optional(),
  })
  .strict();
export type AskAnswer = z.infer<typeof AskAnswerSchema>;

/** The ruling a choice makes, and what its person said in words the record keeps (VAN-0017); a label the ask does not offer is refused. */
export function rulingFromAsk(ask: RecordAsk, a: AskAnswer): { readonly accept: boolean; readonly note: string; readonly said: string } {
  const c = ask.choices.find((x) => x.label.toLowerCase() === a.option.toLowerCase());
  if (!c) throw new AskError(`"${a.option}" is not one of its choices: ${ask.choices.map((x) => `"${x.label}"`).join(', ')}`);
  const words = a.text ? ` ${a.text}` : '';
  const said = `Asked: ${ask.question} Answered: ${c.label}.${words}`.slice(0, SAID_MAX);
  return c.decides ? { accept: true, note: `${c.label}.${words}`.slice(0, 500), said } : { accept: false, note: `Answered: ${c.label}: ${c.line}${words}`.slice(0, 500), said };
}

/**
 * Refuses an agent's ask whose words would stop the person it asks: a key,
 * code, or the hub's inside words in its question or a choice, the faults
 * a title is held to (VAN-0023). A person's own words pass.
 */
export async function refuseHardAsk(ctx: AppContext, p: Principal, ref: string, ask: RecordAsk | null | undefined): Promise<void> {
  if (!ask || !isAgent(p) || p.mirror || p.module) return;
  const w = await writingSetting(ctx.db, p.orgId);
  for (const [where, text] of [['its question', ask.question], ...ask.choices.flatMap((c) => [[`the choice "${c.label}"`, c.label], [`the line of "${c.label}"`, c.line]])] as const) {
    const faults = titleFaults(w, text);
    if (faults.length) throw badRequest(`${ref} asks its person in words that would stop them: in ${where}, ${faults.join('; ')}. ${ASK_SHAPE}`);
  }
}
