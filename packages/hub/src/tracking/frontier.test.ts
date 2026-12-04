/** A parent's frontier and fog, and the work a finish frees (VAN-0007): read from links and states, never stored. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { readDesk } from '../desk/read.ts';
import { itemPart } from '../text/items.ts';
import { find } from './read.ts';
import { hold, link, move, put } from './write.ts';
import { SHAPED } from './footing-kit.ts';

const KINDS = [
  'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work, parts: [TW] }\nviews: []\n',
  'title: Team unknowns\nkind: { prefix: UNK, name: Team unknowns, base: unknown }\nviews: []\n',
];

/** TW-1 with parts in every place a plan has: ready, waiting, held, shaping, and in triage, and UNK-1 that three of them wait on. */
async function world() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const p = ada.principal;
  const titles = ['Orders are safe', 'Queue the orders', 'Write the order worker', 'Retry a lost order', 'Drain the old writer', 'Pick the retry limit', 'Alert on a lost order', 'Load test the queue'];
  for (const [i, title] of titles.entries()) await put(t.ctx, p, { kind: 'TW', title, owner: 'me', ...(i ? { parent: 'TW-1', labels: { size: 'small' }, body: SHAPED } : {}) }, `w${i}`);
  await put(t.ctx, p, { kind: 'UNK', title: 'Which queue do orders use', owner: 'me', labels: { by: 'research' } }, 'u1');
  for (const key of ['TW-2', 'TW-3', 'TW-4', 'TW-5', 'TW-6', 'TW-8']) await move(t.ctx, p, key, { to: 'shaping' }, `s-${key}`);
  for (const key of ['TW-2', 'TW-3', 'TW-4', 'TW-5', 'TW-8']) await move(t.ctx, p, key, { to: 'ready' }, `r-${key}`);
  const waits: [string, string][] = [['TW-2', 'UNK-1'], ['TW-4', 'TW-3'], ['TW-4', 'UNK-1'], ['TW-5', 'UNK-1']];
  for (const [from, to] of waits) await link(t.ctx, p, from, { rel: 'waits-on', target: to }, `l-${from}-${to}`);
  await hold(t.ctx, p, 'TW-8', undefined, 'h8');
  return { t, ada, ws, p };
}

describe('the frontier', () => {
  test('lists what can be worked now, the one that frees the most first; what waits, and on what; and what is not shaped yet', async () => {
    const { t, p } = await world();
    const text = (await itemPart(t.ctx, p, 'TW-1', 'frontier'))!;
    expect(text.split('\n')[0]).toBe('TW-1 frontier: 2 can be worked now, 3 wait, 2 not shaped yet; 1 being worked');
    const now = text.split('Waits:')[0]!;
    expect(now.indexOf('UNK-1 Which queue do orders use')).toBeLessThan(now.indexOf('TW-3 Write the order worker'));
    expect(now).toContain('; frees 2');
    expect(text).toContain('TW-4 Retry a lost order; ready; owner ada@example.com');
    expect(text).toMatch(/TW-4 Retry a lost order.*; waits on TW-3, UNK-1/);
    expect(text.split('Not shaped yet:')[1]).toMatch(/TW-6 Pick the retry limit; shaping[\s\S]*TW-7 Alert on a lost order; triage/);
    expect(text).not.toContain('TW-8');
    expect(await itemPart(t.ctx, p, 'TW-1', 'frontier')).toBe(text);
  });

  test("shows on the parent's page", async () => {
    const { t, ada, ws } = await world();
    const page = await (await t.app.request(`/w/${ws.slug}/work/TW-1`, { headers: ada.headers })).text();
    expect(page).toContain('<h2 id="w-frontier">Frontier</h2>');
    expect(page).toContain('<span class="m">frees 2</span>');
    expect(page).toContain('<span class="m">on TW-3, UNK-1</span>');
  });
});

describe('a finish that frees work', () => {
  test('answers with the items it freed, and puts each on its owner’s Desk until it starts', async () => {
    const { t, p } = await world();
    const answered = await move(t.ctx, p, 'UNK-1', { to: 'answered', note: 'The platform queue.' }, 'a1');
    expect(answered.line).toContain('frees TW-2, TW-5, free to start now');
    expect((await find(t.ctx, p, { fact: 'freed' })).rows.map((r) => r.key).sort()).toEqual(['TW-2', 'TW-5']);
    const desk = async () => (await readDesk(t.ctx, p, (s) => s)).desk.rows.filter((r) => r.form === 'freed').map((r) => r.key).sort();
    expect(await desk()).toEqual(['TW-2', 'TW-5']);
    await move(t.ctx, p, 'TW-2', { to: 'building' }, 'b2');
    expect(await desk()).toEqual(['TW-5']);
    // A finish that frees nothing says nothing of it.
    expect((await move(t.ctx, p, 'TW-3', { to: 'building' }, 'b3')).line).not.toContain('frees');
  });
});
