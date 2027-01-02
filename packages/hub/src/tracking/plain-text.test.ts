/** Work a person reads is short and plain, and the hub holds its length (VAN-0010). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { move, put } from './write.ts';
import { claim, finish } from './work.ts';
import { ask, namedLinks } from './questions.ts';
import { QUESTION_MAX, WRITTEN_TITLE_MAX, RUN_TEXT_MAX } from './state.ts';

/** Choices of the chat's question shape, each with a line (VAN-3142). */
const choose = (...labels: string[]) => ({ header: 'A question', why: 'The work waits on it.', asks: 'choice' as const, choices: labels.map((label, i) => ({ label, line: `Pick ${label}.`, ...(i === 0 ? { pick: true, because: 'It is the safer path.' } : {}) })) });


const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const base = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  return { me };
});

async function seeded() {
  const t = await base();
  const { me } = t.made;
  return { t, me };
}

describe('plain work text', () => {
  test('a long title is saved with a word that it runs long, whoever writes it, and never refused; a copied one says nothing', async () => {
    const { t, me } = await seeded();
    const long = 'A nightly pass keeps the index of every shop page equal to what the shop holds, and how far it lags is watched';
    expect(long.length).toBeGreaterThan(WRITTEN_TITLE_MAX);
    const agent = await put(t.ctx, { ...me.principal, surface: 'mcp' as const }, { kind: 'SW', title: long }, 'w1');
    expect(agent.line).toContain(`it is ${long.length} characters`);
    expect(agent.line).toContain('guide#writing-a-title');
    expect((await put(t.ctx, me.principal, { kind: 'SW', title: long, copied: true }, 'w2')).line).not.toContain('the title is');
    expect((await put(t.ctx, me.principal, { kind: 'SW', title: long }, 'w3')).line).toContain(`the title is ${long.length} characters`);
  });

  test('a run summary or handoff past 400 characters is refused', async () => {
    const { t, me } = await seeded();
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Cache the prices' }, 'p1');
    await claim(t.ctx, me.principal, 'AUTH-1', undefined, 'c1');
    const wall = 'word '.repeat(RUN_TEXT_MAX / 5 + 1);
    expect((await refusal(finish(t.ctx, me.principal, 'AUTH-1', { run: { summary: wall, proof: [] } }, 'f1'))).message).toContain(`at most ${RUN_TEXT_MAX}`);
    expect((await refusal(finish(t.ctx, me.principal, 'AUTH-1', { run: { summary: 'Cached the prices.', handoff: wall, proof: [] } }, 'f2'))).message).toContain(`at most ${RUN_TEXT_MAX}`);
    expect((await finish(t.ctx, me.principal, 'AUTH-1', { run: { summary: 'Cached the prices. Pages load faster.', proof: [] } }, 'f3')).line).toContain('AUTH-1');
  });

  test('a question past its limit is refused with the topic; a bare address is named for it; a shaped one waits for its answer', async () => {
    const { t, me } = await seeded();
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Move the cache to Redis' }, 'q0');
    await claim(t.ctx, me.principal, 'AUTH-1', undefined, 'q1');
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'doing' }, 'q1m');
    const long = refusal(ask(t.ctx, me.principal, 'AUTH-1', 'word '.repeat(QUESTION_MAX / 5 + 1), 'q2', { header: 'A question', why: 'The work waits on it.', words: true }));
    expect((await long).message).toContain('guide#writing-for-a-person');
    expect(namedLinks('Approve the apply (https://ci.example.com/runs/12)? See [Run 12](https://ci.example.com/runs/12).')).toBe('Approve the apply ([ci.example.com](https://ci.example.com/runs/12))? See [Run 12](https://ci.example.com/runs/12).');
    expect((await ask(t.ctx, me.principal, 'AUTH-1', 'Approve the apply (https://ci.example.com/runs/12)?', 'q3', { header: 'A question', why: 'The work waits on it.', words: true })).line).toContain('waits on their answer');
    const shaped = '**Please approve the cache change:**\n[Run 12](https://ci.example.com/runs/12)\n\nIt moves the cache to Redis.\n\n**Risk is small.** Undo it by applying the commit before.';
    expect((await ask(t.ctx, me.principal, 'AUTH-1', shaped, 'q4', choose('Approved', 'Keep the old cache'))).line).toContain('waits on their answer');
  });
});
