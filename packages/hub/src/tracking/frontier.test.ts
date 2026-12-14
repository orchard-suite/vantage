/** A parent's frontier and fog, and the work a finish frees (VAN-0007): read from links and states, never stored. */
import { describe, expect, test } from 'bun:test';
import { itemPage, testApp } from '../testing.ts';
import { readDesk } from '../desk/read.ts';
import { itemPart } from '../text/items.ts';
import { find } from './read.ts';
import { hold, link, move, put } from './write.ts';
import { SHAPED } from './footing-kit.ts';

const KINDS = [
  'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work, parts: [TW] }\nviews: []\n',
  'title: Team unknowns\nkind: { prefix: UNK, name: Team unknowns, base: unknown }\nviews: []\n',
];

/** ADA-1 with parts in every place a plan has: ready, waiting, held, shaping, and in triage, and ADA-9 that three of them wait on. */
async function world() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const p = ada.principal;
  const titles = ['Orders are safe', 'Queue the orders', 'Write the order worker', 'Retry a lost order', 'Drain the old writer', 'Pick the retry limit', 'Alert on a lost order', 'Load test the queue'];
  for (const [i, title] of titles.entries()) await put(t.ctx, p, { kind: 'TW', title, owner: 'me', ...(i ? { parent: 'ADA-1', labels: { size: 'small' }, body: SHAPED } : {}) }, `w${i}`);
  await put(t.ctx, p, { kind: 'UNK', title: 'Which queue do orders use', owner: 'me', labels: { by: 'research' } }, 'u1');
  for (const key of ['ADA-2', 'ADA-3', 'ADA-4', 'ADA-5', 'ADA-6', 'ADA-8']) await move(t.ctx, p, key, { to: 'shaping' }, `s-${key}`);
  for (const key of ['ADA-2', 'ADA-3', 'ADA-4', 'ADA-5', 'ADA-8']) await move(t.ctx, p, key, { to: 'ready' }, `r-${key}`);
  const waits: [string, string][] = [['ADA-2', 'ADA-9'], ['ADA-4', 'ADA-3'], ['ADA-4', 'ADA-9'], ['ADA-5', 'ADA-9']];
  for (const [from, to] of waits) await link(t.ctx, p, from, { rel: 'waits-on', target: to }, `l-${from}-${to}`);
  await hold(t.ctx, p, 'ADA-8', undefined, 'h8');
  return { t, ada, ws, p };
}

describe('the frontier', () => {
  test('lists what can be worked now, the one that frees the most first; what waits, and on what; and what is not shaped yet', async () => {
    const { t, p } = await world();
    const text = (await itemPart(t.ctx, p, 'ADA-1', 'frontier'))!;
    expect(text.split('\n')[0]).toBe('ADA-1 frontier: 2 can be worked now, 3 wait, 2 not shaped yet; 1 being worked');
    const now = text.split('Waits:')[0]!;
    expect(now.indexOf('ADA-9 Which queue do orders use')).toBeLessThan(now.indexOf('ADA-3 Write the order worker'));
    expect(now).toContain('; frees 2');
    expect(text).toContain('ADA-4 Retry a lost order; ready; owner ada@example.com');
    expect(text).toMatch(/ADA-4 Retry a lost order.*; waits on ADA-3, ADA-9/);
    expect(text.split('Not shaped yet:')[1]).toMatch(/ADA-6 Pick the retry limit; shaping[\s\S]*ADA-7 Alert on a lost order; triage/);
    expect(text).not.toContain('ADA-8');
    expect(await itemPart(t.ctx, p, 'ADA-1', 'frontier')).toBe(text);
  });

  test("shows on the parent's page", async () => {
    const { t, ada, ws } = await world();
    const asides = ((await itemPage(t, `/w/${ws.slug}/work/ADA-1`, ada.headers)).frontier?.groups ?? []).flatMap((g) => g.rows.map((r) => r.aside));
    expect(asides).toContain('frees 2');
    expect(asides).toContain('on ADA-3, ADA-9');
  });
});

describe('a finish that frees work', () => {
  test('answers with the items it freed, and puts each on its owner’s Inbox until it starts', async () => {
    const { t, p } = await world();
    const answered = await move(t.ctx, p, 'ADA-9', { to: 'answered', note: 'The platform queue.' }, 'a1');
    expect(answered.line).toContain('frees ADA-2, ADA-5, free to start now');
    expect((await find(t.ctx, p, { fact: 'freed' })).rows.map((r) => r.key).sort()).toEqual(['ADA-2', 'ADA-5']);
    const desk = async () => (await readDesk(t.ctx, p, (s) => s)).desk.rows.filter((r) => r.form === 'freed').map((r) => r.key).sort();
    expect(await desk()).toEqual(['ADA-2', 'ADA-5']);
    await move(t.ctx, p, 'ADA-2', { to: 'building' }, 'b2');
    expect(await desk()).toEqual(['ADA-5']);
    // A finish that frees nothing says nothing of it.
    expect((await move(t.ctx, p, 'ADA-3', { to: 'building' }, 'b3')).line).not.toContain('frees');
  });
});
