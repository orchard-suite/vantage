/**
 * Sprout's side of every explanation (VAN-0014 point 7): the facts it
 * reads, and the call that must come back plain. The hub measures what it
 * wrote (tracking/explain-words.ts) and sends it back with what is wrong,
 * so a long or an inside answer is written again before a person sees it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { pricesOf } from '../revise/prices.ts';
import type { ReadAsk } from '../sprout/desk-read.ts';
import type { Found } from '../tracking/access.ts';
import { criteriaOf, withoutDoneWhen } from '../tracking/criteria.ts';
import { CHOICE_WORDS, PART_WORDS, SENTENCE_WORDS } from '../tracking/explain-words.ts';
import { bodyOf } from '../tracking/item-turn.ts';
import { stateOf } from '../tracking/kinds.ts';
import { notes } from '../tracking/read.ts';
import { COLD_READER } from './cold-reader.ts';

/** How a copy that runs Sprout writes explanations: the call, and the model. */
export interface ExplainRun {
  readonly ask: ReadAsk;
  readonly model: string;
}

/** How many times one press may be written before the plainest try is kept. */
const TRIES = 3;
/** How much of the item's own text, and of each note, Sprout reads. */
const BODY_MAX = 6_000;
const NOTE_MAX = 600;
/** How many of its newest notes it reads. */
const NOTES = 3;

/** The three parts, as Sprout is asked for them. */
export const PLAIN_JOB = `Explain it like the reader is five. They pressed Explain because the card made no sense to them. Give three parts:

- "what": what this is, and why they would care. Say what the thing does for them, never what it is called.
- "do": the one thing they do, and where. Never repeat the card's own hard words: say the act, with an example ("add a second phone or email", not "set up recovery methods"). When there are choices, say what each one does, in a few words each, by its name on the card. When the facts do not say where, name the public product's usual place, and never make up an address or a menu.
- "left": what still has to happen after they do it, and who does it. Look at the lines not done yet and the notes. When something else stands in the way, such as a thing to buy first, say so. When nothing is left, say "Nothing."

Hard limits, which a program checks: ${PART_WORDS} words at most in each part (in "do", ${CHOICE_WORDS} more for each choice), ${SENTENCE_WORDS} words at most in each sentence, no item keys, no short forms such as API, no code. Use fewer words when fewer do. Cut every word that does not help them act: no history, no caution, no "the card does not say", nothing about who can check what.`;

/** An item as plain facts: what it is for, what is done and not done, and what was last learned. */
export async function itemFacts(ctx: AppContext, f: Found): Promise<string[]> {
  const s = f.item;
  const body = await bodyOf(ctx, s);
  // The part for the agent is how it is built, which no reader asked for.
  const about = withoutDoneWhen(body).split(/^##\s+for the agent\b/im)[0]!.trim().slice(0, BODY_MAX);
  const lines = criteriaOf(body, s.ticks);
  const said = (await notes(ctx, f, { limit: NOTES })).lines.map((l) => l.trim().slice(0, NOTE_MAX)).filter(Boolean);
  return [
    `Item: ${s.key} (${s.title}), in ${stateOf(f.kind.definition, s.state)?.text ?? s.state}.`,
    ...(about ? ['What the item says:', about] : []),
    ...(lines.length ? ['What must be true for it to be finished:', ...lines.map((c) => `- ${c.tick ? 'done' : 'not done yet'}: ${c.text}`)] : []),
    ...(said.length ? ['Its newest notes:', ...said] : []),
  ];
}

/**
 * Asks until the answer is plain. `read` takes the model's words and
 * answers what they hold and what is wrong with them. A try that is not
 * plain goes back with its faults; after the last, the one with the
 * fewest is kept. Every call is metered to the person who pressed.
 */
export async function writePlain<T>(ctx: AppContext, p: Principal, o: ExplainRun, job: string, facts: string, read: (text: string) => { readonly value?: T; readonly faults: readonly string[] }): Promise<T> {
  const card = `<card>\n${facts}\n</card>`;
  let prompt = card;
  let best: { value: T; faults: readonly string[] } | undefined;
  for (let i = 0; i < TRIES; i++) {
    const a = await o.ask({ model: o.model, system: `${COLD_READER}\n\n${job}`, prompt });
    await ctx.db.query("insert into ai_asks (id, org_id, user_id, model, ask, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd) values ($1, $2, $3, $4, 'explain', $5, $6, $7, $8, $9)", [`ask_${randomId()}`, p.orgId, p.userId, a.model, a.usage.input, a.usage.output, a.usage.cacheRead, a.usage.cacheWrite, pricesOf(ctx.config).cost(a.model, a.usage)]);
    const { value, faults } = read(a.text);
    if (value !== undefined && !faults.length) return value;
    if (value !== undefined && (!best || faults.length < best.faults.length)) best = { value, faults };
    prompt = `${card}\n\nYou wrote:\n${a.text.trim()}\n\nIt is not plain enough yet:\n${faults.map((x) => `- ${x}`).join('\n')}\n\nWrite all of it again, shorter and simpler, in the same JSON.`;
  }
  if (!best) throw new Error('the model gave no explanation');
  ctx.log.warn('card.explain.not_plain', { faults: best.faults.length, first: best.faults[0] });
  return best.value;
}

/** The JSON in a model's words, between the first open and the last close; undefined when there is none. */
export function jsonIn(text: string, open: '[' | '{'): unknown {
  try {
    return JSON.parse(text.slice(text.indexOf(open), text.lastIndexOf(open === '[' ? ']' : '}') + 1));
  } catch {
    return undefined;
  }
}
