/**
 * The words a record's ask is held to (VAN-0023). Apart from the ask's
 * shape in ask.ts, which the record's types read, so those types reach no
 * further than the shape: this check reads the organization's writing
 * settings, and through them most of the hub.
 */
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { titleFaults } from '../writing/title.ts';
import { writingSetting } from '../writing/settings.ts';
import { ASK_QUESTION_MAX, ASK_SHAPE, askOf, LABEL_MAX, type RecordAsk } from './ask.ts';
import { CHOICE_LINE_MAX } from '@vantage/mcp';
import { sha256 } from '../crypto.ts';
import { keepFirst, plainAtDoor } from '../writing/words-door.ts';
import type { Piece } from '../writing/words-judge.ts';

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

/** What an ask's first words are kept under: its own words, so an ask that changes leaves them behind. */
export const askKey = async (ask: RecordAsk): Promise<string> => `record-ask:${await sha256(JSON.stringify(askOf(ask)))}`;

/** A record's ask as the hub keeps it (VAN-0014 point 5): refused for the faults a plain check is sure of, then read by the cold reader as the card it makes. */
export async function plainAsk<A extends RecordAsk | null | undefined>(ctx: AppContext, p: Principal, ref: string, title: string, ask: A): Promise<A | RecordAsk> {
  if (!ask) return ask;
  await refuseHardAsk(ctx, p, ref, ask);
  const one = (at: string, is: string, text: string | undefined, max: number): Piece[] => (text ? [{ at, is, text, max }] : []);
  const swap = (now: ReadonlyMap<string, string>): RecordAsk =>
    askOf({
      question: now.get('question') ?? ask.question,
      choices: ask.choices.map((c, i) => ({ ...c, label: now.get(`choices.${i}.label`) ?? c.label, line: now.get(`choices.${i}.line`) ?? c.line, ...(c.because ? { because: now.get(`choices.${i}.because`) ?? c.because } : {}) })),
    });
  const plain = await plainAtDoor(ctx, p, {
    what: 'card',
    place: `record-ask:${ref}`,
    on: title,
    pieces: [
      { at: 'question', is: 'What it asks', text: ask.question, max: ASK_QUESTION_MAX, lines: true },
      ...ask.choices.flatMap((c, i) => [
        ...one(`choices.${i}.label`, `Choice ${i + 1}${c.pick ? ' (marked Recommended)' : ''}`, c.label, LABEL_MAX),
        ...one(`choices.${i}.line`, `Choice ${i + 1} does`, c.line, CHOICE_LINE_MAX),
        ...one(`choices.${i}.because`, `Why choice ${i + 1} is recommended`, c.because, CHOICE_LINE_MAX),
      ]),
    ],
    beside: ['With no answer, nothing is decided, and work that needs the decision waits.'],
    fit: (next) => {
      try {
        swap(next);
        return undefined;
      } catch (err) {
        return (err as Error).message;
      }
    },
  });
  if (!plain?.now.size) return ask;
  const now = swap(plain.now);
  await keepFirst(ctx, p.orgId, await askKey(now), plain.was);
  return now;
}
