/**
 * What a record's person said, reworded for every other reader (VAN-0030).
 * `said` keeps their words as they said them, which only the people who
 * decided the record read; `words` keeps one line for each, as the hub's
 * writing model reworded it: the same meaning, every name, figure, and
 * condition, as the person would have written it by hand. The writer of a
 * record never sets `words`. A line the model could not reword at the
 * write waits, empty, and the upkeep here rewords it.
 */
import type { AppContext } from '../context.ts';
import { jsonAsk, writingModel } from '../writing/title-judge.ts';

/** How long a write waits on the writer before it keeps a line to reword later. */
const WRITE_WAIT_MS = 20_000;
/** How often a copy looks for records whose words fall behind. */
const EVERY_MS = 30_000;
/** Records one pass rewords. */
const BATCH = 10;
/** Passes a record gets on one copy before that copy leaves it. */
const TRIES = 3;

const SYSTEM = `You reword what a person said to their agent, in a chat, into the words of a decision record that other people read.

Each line is one thing they said. For each, write what they would have written if they had drafted the decision by hand: clear, plain, and professional, in their own voice ("I", "we").

- Keep their meaning exactly. Keep every name, number, date, condition, limit, and choice they gave. Add nothing they did not say, and drop nothing that changes what they meant.
- Drop filler, false starts, repeats, slang, swearing, and chat. Fix spelling, grammar, and capitals.
- A line that records a question and the choice they picked ("Asked: ... Answered: ...") keeps that shape; reword only words they typed after it.
- Keep it about as short as they said it. No dashes used as punctuation.

Answer with one reworded line for each line given, in the same order.`;

const SCHEMA = { type: 'object', properties: { lines: { type: 'array', items: { type: 'string' } } }, required: ['lines'], additionalProperties: false };

/** What the record is about, so the writer reads each line in its place. */
export interface About {
  readonly title: string;
  readonly decision: string;
}

/** The lines reworded, one for each, or undefined when the hub holds no writer or the writer did not answer in full. */
async function reword(ctx: AppContext, lines: readonly string[], about: About): Promise<string[] | undefined> {
  const ask = jsonAsk(ctx);
  if (!ask) return undefined;
  const prompt = `The record: ${about.title}\n\nIts Decision:\n${about.decision.slice(0, 2000)}\n\nThe lines to reword, as JSON:\n${JSON.stringify(lines)}`;
  const got = (await ask({ model: writingModel(ctx), system: SYSTEM, prompt, schema: SCHEMA, maxTokens: 400 + 200 * lines.length })) as { lines?: unknown };
  const out = Array.isArray(got?.lines) ? got.lines.map((l) => (typeof l === 'string' ? l.trim() : '')) : [];
  return out.length === lines.length && out.every((l) => l) ? out : undefined;
}

/**
 * The words for a record's `said`: a line it reworded before keeps its
 * words, and the rest are reworded now; a line the writer could not
 * reword in time is empty, for the upkeep.
 */
export async function wordsFor(ctx: AppContext, was: { readonly said: readonly string[]; readonly words: readonly string[] }, said: readonly string[], about: About, wait = WRITE_WAIT_MS): Promise<string[]> {
  const kept = new Map(was.said.flatMap((s, i) => (was.words[i] ? [[s, was.words[i]!] as const] : [])));
  const out = said.map((s) => kept.get(s) ?? '');
  const missing = said.filter((_, i) => !out[i]);
  if (!missing.length) return out;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((done) => (timer = setTimeout(() => done(undefined), wait)));
  const got = await Promise.race([reword(ctx, missing, about), late])
    .catch((err: unknown) => {
      ctx.log.warn('record.words.reword', { error: (err as Error).message });
      return undefined;
    })
    .finally(() => clearTimeout(timer));
  if (!got) return out;
  let n = 0;
  return out.map((w) => w || got[n++]!);
}

interface Behind {
  readonly id: string;
  readonly title: string;
  readonly decision: string;
  readonly said: string[];
  readonly words: string[];
}

/** One pass: the records whose words fall behind their said, reworded, each kept only while its said is what was read. */
async function wordsPass(ctx: AppContext, tries: Map<string, number>): Promise<void> {
  const rows = await ctx.db.query<Behind>(
    `select id, title, decision, said, words from decisions
      where jsonb_array_length(said) > 0 and (jsonb_array_length(words) <> jsonb_array_length(said) or words @> '[""]'::jsonb)
        and not (id = any($1::text[]))
      order by updated_at desc limit ${BATCH}`,
    [[...tries].flatMap(([id, n]) => (n >= TRIES ? [id] : []))],
  );
  for (const r of rows) {
    const words = await wordsFor(ctx, { said: r.said, words: r.words }, r.said, r, 60_000);
    if (words.every((w) => w)) {
      await ctx.db.query('update decisions set words = $2 where id = $1 and said = $3::jsonb', [r.id, JSON.stringify(words), JSON.stringify(r.said)]);
      tries.delete(r.id);
    } else tries.set(r.id, (tries.get(r.id) ?? 0) + 1);
  }
  if (rows.length) ctx.log.info('record.words.pass', { read: rows.length });
}

/** The upkeep that rewords what records' people said, on a copy that holds the hub's model credential. */
export function saidWords(ctx: AppContext): { start(): Promise<void>; stop(): Promise<void> } {
  let timer: ReturnType<typeof setInterval> | undefined;
  let busy: Promise<unknown> | undefined;
  const tries = new Map<string, number>();
  const tick = (): void => {
    if (busy || !jsonAsk(ctx)) return;
    busy = wordsPass(ctx, tries)
      .catch((err: unknown) => ctx.log.error('record.words.failed', { error: err }))
      .finally(() => (busy = undefined));
  };
  return {
    async start() {
      timer = setInterval(tick, EVERY_MS);
    },
    async stop() {
      if (timer) clearInterval(timer);
      await busy;
    },
  };
}
