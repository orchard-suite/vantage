/**
 * Suggestions on a person's draft of their standing instructions (VAN-5081
 * point 6): one call to the model, on the organization's credential, over
 * the draft and the layers above it. It answers the lines that repeat a
 * higher layer, the lines that clash with one, and a trimmed draft the
 * person may take or leave. It never saves.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { pricesOf } from '../revise/prices.ts';
import { allowance, refusal } from '../revise/limits.ts';
import type { ReadAsk } from '../sprout/desk-read.ts';
import { sdkAsk } from '../sprout/desk-read-run.ts';
import type { StackLayer } from '../sprout/stack-text.ts';
import { readModel } from '../sprout/read-model.ts';

/** One layer above the person's own, as the navigator shows it. */
export interface Above {
  readonly layer: Exclude<StackLayer, 'person'>;
  readonly name: string;
  readonly text: string;
}

/** A line of the draft and the line of a higher layer it repeats or clashes with. */
export interface Against {
  readonly line: string;
  readonly layer: string;
  readonly their: string;
}

export interface Suggestions {
  readonly repeats: readonly Against[];
  readonly clashes: readonly Against[];
  readonly trimmed: string;
}

/** The most the model may answer: a trimmed draft can be long. */
const OUT_TOKENS = 16_000;

const SYSTEM = [
  "You help a person write the standing instructions their AI agents follow. Their instructions are the lowest layer of a stack: the layers above them are set by their organization, and where two disagree, the upper one holds.",
  'Compare the draft with the layers above it. Answer only JSON, with no other words: {"repeats": [{"line": ..., "layer": ..., "their": ...}], "clashes": [{"line": ..., "layer": ..., "their": ...}], "trimmed": ...}.',
  '"repeats": each line of the draft that says what a higher layer already says, with the layer\'s name and the line it repeats, both word for word.',
  '"clashes": each line of the draft that a higher layer contradicts, with the layer\'s name and the line it clashes with, both word for word.',
  '"trimmed": the draft with every repeat taken out and every clash taken out or narrowed to what the layer above allows. Change nothing else: keep the person\'s own words, order, and headings.',
  'Never add a line of your own. When nothing repeats or clashes, answer empty lists and the draft unchanged.',
].join('\n');

const label = (a: Above): string => (a.layer === 'estate' ? 'estate' : `${a.layer} ${a.name}`);

export function suggestPrompt(draft: string, above: readonly Above[]): string {
  return [...above.flatMap((a) => [`<layer name="${label(a)}">`, a.text, '</layer>', '']), '<draft>', draft, '</draft>'].join('\n');
}

const againstList = (v: unknown): Against[] =>
  Array.isArray(v) ? v.flatMap((x) => (x && typeof x === 'object' && typeof x.line === 'string' && typeof x.layer === 'string' && typeof x.their === 'string' ? [{ line: x.line, layer: x.layer, their: x.their }] : [])) : [];

/** The model's answer as suggestions; a line it quotes that the draft does not hold is dropped, so nothing it made up reaches the person. */
export function suggestionsOf(answer: string, draft: string): Suggestions {
  const body = answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1);
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(body) as Record<string, unknown>;
  } catch {
    throw new Error('the suggestions did not come back as JSON');
  }
  const held = (a: Against): boolean => draft.includes(a.line.trim());
  return {
    repeats: againstList(parsed['repeats']).filter(held),
    clashes: againstList(parsed['clashes']).filter(held),
    trimmed: typeof parsed['trimmed'] === 'string' ? parsed['trimmed'] : draft,
  };
}

/** Suggestions on a draft, charged to the person as one small ask. */
export async function suggestStanding(ctx: AppContext, p: Principal, draft: string, above: readonly Above[], ask: ReadAsk = sdkAsk(ctx)): Promise<Suggestions> {
  if (!above.length) return { repeats: [], clashes: [], trimmed: draft };
  const refused = refusal(await allowance(ctx.db, ctx.config, p.orgId, p.userId));
  if (refused) throw refused;
  const answer = await ask({ model: readModel(ctx.config.AI_MODEL), system: SYSTEM, prompt: suggestPrompt(draft, above), maxTokens: OUT_TOKENS });
  const cost = pricesOf(ctx.config).cost(answer.model, answer.usage);
  await ctx.db.query("insert into ai_asks (id, org_id, user_id, model, ask, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd) values ($1, $2, $3, $4, 'standing', $5, $6, $7, $8, $9)", [`ask_${randomId()}`, p.orgId, p.userId, answer.model, answer.usage.input, answer.usage.output, answer.usage.cacheRead, answer.usage.cacheWrite, cost]);
  const s = suggestionsOf(answer.text, draft);
  ctx.log.info('me.standing.suggest', { userId: p.userId, repeats: s.repeats.length, clashes: s.clashes.length, costUsd: cost });
  return s;
}
