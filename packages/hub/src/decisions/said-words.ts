/**
 * What a record's person decided, in words every reader may see (VAN-0030).
 * `said` keeps their words as they said them, which only the people who
 * decided the record read. `words` is what the hub's writing model makes of
 * the whole of `said`: only what they decided,
 * cleaned up as they would have written it by hand. What decides nothing
 * (asking the agent to record it, where it goes, a reason, a feeling, a plan
 * for one piece of work) gets no words. `words_of` keeps the `said` they
 * were written from. The writer of a record never sets either; words the
 * model could not write at the write wait for the upkeep here.
 */
import type { AppContext } from '../context.ts';
import { jsonAsk, writingModel } from '../writing/title-judge.ts';

/** How long a write waits on the writer before it leaves the words to the upkeep. */
const WRITE_WAIT_MS = 20_000;
/** How often a copy looks for records whose words fall behind. */
const EVERY_MS = 30_000;
/** Records one pass writes. */
const BATCH = 10;
/** Passes a record gets on one copy before that copy leaves it. */
const TRIES = 3;

const SYSTEM = `A person decided something while talking to their agent in a chat. The agent kept what they said. Write what they decided, as the words of a decision record other people read.

First, split what they said into parts, a sentence or a clause each, and name each part's kind:
- "decision": a rule, a choice, a limit, a condition, or what the decision covers.
- "request": asking the agent to record it, remember it, file it, or apply it, or saying where it should be kept (a space, a page, a registry).
- "reason": why they want it, a worry, a feeling, or something everyone already knows.
- "plan": how to carry out one piece of work (a schedule, how long it will take, the steps of one job), when the decision is a rule for many.
- "chat": filler, false starts, repeats, slang, and asides.

Then write the lines from the "decision" parts alone. Write them as they would have written the decision by hand: clear, plain, and professional, in their own voice ("I", "we"). Keep their meaning exactly, and every name, number, date, condition, and limit the decision parts hold. Add nothing they did not say. Fix spelling, grammar, and capitals. One thought to a line. No dashes used as punctuation.

A line that records a question and the choice they picked ("Asked: ... Answered: ...") is a decision: copy it as it stands, and reword only words they typed after it.

They always decided something, so there is always at least one line.`;

const KINDS = ['decision', 'request', 'reason', 'plan', 'chat'];
const SCHEMA = {
  type: 'object',
  properties: {
    parts: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, kind: { type: 'string', enum: KINDS } }, required: ['text', 'kind'], additionalProperties: false } },
    lines: { type: 'array', items: { type: 'string' } },
  },
  required: ['parts', 'lines'],
  additionalProperties: false,
};

/** What the record is about, so the writer reads what was said in its place. */
export interface About {
  readonly title: string;
}

/** A record's words and the `said` they were written from. */
export interface Worded {
  readonly words: string[];
  readonly words_of: string[] | null;
}

const same = (a: readonly string[] | null | undefined, b: readonly string[]): boolean => !!a && JSON.stringify(a) === JSON.stringify(b);

/** What the person decided, from all they said, or undefined when the hub holds no writer or the writer did not answer. */
async function distil(ctx: AppContext, said: readonly string[], about: About): Promise<string[] | undefined> {
  const ask = jsonAsk(ctx);
  if (!ask) return undefined;
  const chars = said.join('\n').length;
  // The record's title says what it is about. Its Decision is the agent's, and leads the writer to keep what the agent kept.
  const prompt = `The record: ${about.title}\n\nWhat the person said, line by line, as JSON:\n${JSON.stringify(said)}`;
  const got = (await ask({ model: writingModel(ctx), system: SYSTEM, prompt, schema: SCHEMA, maxTokens: 600 + chars })) as { lines?: unknown };
  const out = Array.isArray(got?.lines) ? got.lines.flatMap((l) => (typeof l === 'string' && l.trim() ? [l.trim()] : [])) : [];
  return out.length ? out : undefined;
}

/**
 * The words for a record whose person said `said`. Words already written
 * from the same `said` stay; otherwise the writer writes them now. Words
 * the writer could not write in time stay as they were, behind their
 * `said`, for the upkeep.
 */
export async function wordsFor(ctx: AppContext, was: Partial<Worded>, said: readonly string[], about: About, wait = WRITE_WAIT_MS): Promise<Worded> {
  if (!said.length) return { words: [], words_of: [] };
  if (same(was.words_of, said)) return { words: was.words ?? [], words_of: [...said] };
  const behind = { words: was.words ?? [], words_of: was.words_of ?? null };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((done) => (timer = setTimeout(() => done(undefined), wait)));
  const got = await Promise.race([distil(ctx, said, about), late])
    .catch((err: unknown) => {
      ctx.log.warn('record.words.write', { error: (err as Error).message });
      return undefined;
    })
    .finally(() => clearTimeout(timer));
  return got ? { words: got, words_of: [...said] } : behind;
}

interface Behind {
  readonly id: string;
  readonly title: string;
  readonly said: string[];
  readonly words: string[];
  readonly words_of: string[] | null;
}

/** One pass: the records whose words fall behind their said, written again, each kept only while its said is what was read. */
async function wordsPass(ctx: AppContext, tries: Map<string, number>): Promise<void> {
  const rows = await ctx.db.query<Behind>(
    `select id, title, said, words, words_of from decisions
      where jsonb_array_length(said) > 0 and words_of is distinct from said
        and not (id = any($1::text[]))
      order by updated_at desc limit ${BATCH}`,
    [[...tries].flatMap(([id, n]) => (n >= TRIES ? [id] : []))],
  );
  for (const r of rows) {
    const got = await wordsFor(ctx, r, r.said, r, 60_000);
    if (same(got.words_of, r.said)) {
      await ctx.db.query('update decisions set words = $2, words_of = $3::jsonb where id = $1 and said = $3::jsonb', [r.id, JSON.stringify(got.words), JSON.stringify(r.said)]);
      tries.delete(r.id);
    } else tries.set(r.id, (tries.get(r.id) ?? 0) + 1);
  }
  if (rows.length) ctx.log.info('record.words.pass', { read: rows.length });
}

/** The upkeep that writes what records' people decided, on a copy that holds the hub's model credential. */
export function saidWords(ctx: AppContext): { start(): Promise<void>; stop(): Promise<void> } {
  let timer: ReturnType<typeof setInterval> | undefined;
  let busy: Promise<unknown> | undefined;
  const tries = new Map<string, number>();
  const tick = (): void => {
    if (busy || !jsonAsk(ctx)) return;
    busy = ctx.load
      .loop('record words', () => wordsPass(ctx, tries), { apart: true })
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
