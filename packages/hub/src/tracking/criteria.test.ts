/** An item's Done when as criteria (VAN-0007): read from its body, met by a tick that names its evidence, counted on its card, and held at the pass. */
import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { testApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import type { HttpError } from '../http.ts';
import { itemPart, itemThing } from '../text/items.ts';
import { criteriaLines } from './criteria.ts';
import { reportRun } from './live-run.ts';
import { tick } from './tick.ts';
import { hold, move, put } from './write.ts';

const KIND = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

const BODY = `Cache the prices so a page never waits on the price service.

## Done when

- The cache warms on deploy.
- Pages load in under a **second**, measured on
  the slowest page.
  - a detail of the line above, not a criterion
- [ ] A price change shows within a minute.

## Notes

- not a criterion
`;

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

async function world() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
  const p = ada.principal;
  await put(t.ctx, p, { kind: 'SW', title: 'Cache the prices', owner: 'me', body: BODY }, 'w1');
  return { t, ada, ws, p };
}

describe('the criteria of an item', () => {
  test('are the bullets under Done when: a wrapped line joins its bullet, a nested one is a detail, and a box is not part of the words', () => {
    expect(criteriaLines(BODY)).toEqual(['The cache warms on deploy.', 'Pages load in under a second, measured on the slowest page.', 'A price change shows within a minute.']);
    expect(criteriaLines('No list here.')).toEqual([]);
  });

  test('a tick names its evidence; the card counts them, #criteria lists them, and a reworded line is open again', async () => {
    const { t, p } = await world();
    expect((await tick(t.ctx, p, 'SW-1', { criterion: 1, commit: 'shop@4f2a9c1' }, 't1')).line).toBe('SW-1 criterion 1 met (commit shop@4f2a9c1): The cache warms on deploy.; 1 of 3 met');
    expect((await tick(t.ctx, p, 'SW-1', { criterion: 'Pages load in under a second, measured on the slowest page.', check: 'https://ci.example.com/runs/88' }, 't2')).line).toContain('2 of 3 met');
    expect((await tick(t.ctx, p, 'SW-1', { criterion: 1, commit: 'shop@4f2a9c1' }, 't3')).line).toBe('unchanged: SW-1 criterion 1 is met by commit shop@4f2a9c1');
    const card = (await itemThing(t.ctx, p, 'SW-1')).text;
    expect(card).toContain('criteria: 2 of 3 met (SW-1#criteria)');
    const list = (await itemPart(t.ctx, p, 'SW-1', 'criteria'))!;
    expect(list.split('\n')).toEqual([
      'SW-1 criteria: 2 of 3 met',
      expect.stringMatching(/^1\. \[x\] The cache warms on deploy\.; commit shop@4f2a9c1, \d{4}-\d{2}-\d{2}$/),
      expect.stringMatching(/^2\. \[x\] Pages load .*; check https:\/\/ci\.example\.com\/runs\/88, /),
      '3. [ ] A price change shows within a minute.',
    ]);
    await put(t.ctx, p, { item: 'SW-1', edits: [{ old: 'The cache warms on deploy.', new: 'The cache warms before traffic.' }] }, 'c1');
    expect((await itemThing(t.ctx, p, 'SW-1')).text).toContain('criteria: 1 of 3 met');
    expect((await tick(t.ctx, p, 'SW-1', { criterion: 2, open: true, note: 'The slow page was not measured.' }, 't4')).line).toBe('SW-1 criterion 2 is open again: Pages load in under a second, measured on the slowest page.; 0 of 3 met');
  });

  test('a tick names one piece of evidence, a commit as a SHA, and a criterion the item has', async () => {
    const { t, p } = await world();
    expect((await refusal(tick(t.ctx, p, 'SW-1', { criterion: 1, commit: 'abc1234', note: 'and a note' }, 'x1'))).message).toContain('a tick names one piece of evidence');
    expect((await refusal(tick(t.ctx, p, 'SW-1', { criterion: 1, commit: 'the cache commit' }, 'x2'))).message).toContain('is not a SHA');
    expect((await refusal(tick(t.ctx, p, 'SW-1', { criterion: 9, note: 'done' }, 'x3'))).message).toContain('SW-1 has no criterion 9; it has 3');
    await put(t.ctx, p, { kind: 'SW', title: 'No list', owner: 'me', body: 'Just words.' }, 'w2');
    expect((await refusal(tick(t.ctx, p, 'SW-2', { criterion: 1, note: 'done' }, 'x4'))).status).toBe(409);
  });

  test('an agent ticks with an item action, and a person over HTTP', async () => {
    const { t, ada } = await world();
    const hub = await agent(t, ada.headers);
    expect(await hub.call('vantage_item', { actions: [{ item: 'SW-1', tick: { criterion: 3, note: 'Watched a change land in 40 seconds.' } }] })).toContain('SW-1 criterion 3 met (note: Watched a change land in 40 seconds.)');
    const r = await t.json('/api/v1/items/SW-1/ticks', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': 'h1' }, body: JSON.stringify({ criterion: 1, check: 'deploy smoke' }) });
    expect(r.status).toBe(200);
    expect(r.body['line']).toContain('2 of 3 met');
  });
});

describe('a pass', () => {
  test('with a criterion still open needs a note that says why, and keeps which were open', async () => {
    const { t, p } = await world();
    await move(t.ctx, p, 'SW-1', { to: 'doing' }, 'm1');
    await hold(t.ctx, p, 'SW-1', undefined, 'h1');
    await tick(t.ctx, p, 'SW-1', { criterion: 1, commit: 'abc1234' }, 't1');
    const no = await refusal(move(t.ctx, p, 'SW-1', { to: 'done' }, 'm2'));
    expect(no.status).toBe(409);
    expect(no.message).toContain('SW-1 has 2 criteria of its Done when open (2. Pages load in under a second, measured on the slowest page.; 3. A price change shows within a minute.); finish with one open needs a note that says why');
    expect((await move(t.ctx, p, 'SW-1', { to: 'done', note: 'The price feed is out of our hands; its own item tracks it.' }, 'm3')).line).toContain('SW-1 moved doing → done');
    const [ev] = await t.ctx.db.query<{ data: { open?: string[] } }>("select data from item_events where type = 'moved' order by position desc limit 1");
    expect(ev!.data.open).toHaveLength(2);
    expect(await itemPart(t.ctx, p, 'SW-1', 'history')).toContain('with 2 criteria open');
  });

  test('with every criterion met needs nothing more than its kind asks', async () => {
    const { t, p } = await world();
    await move(t.ctx, p, 'SW-1', { to: 'doing' }, 'm1');
    await hold(t.ctx, p, 'SW-1', undefined, 'h1');
    for (const n of [1, 2, 3]) await tick(t.ctx, p, 'SW-1', { criterion: n, note: `met ${n}` }, `t${n}`);
    expect((await move(t.ctx, p, 'SW-1', { to: 'done' }, 'm2')).line).toContain('SW-1 moved doing → done');
  });
});

describe("a run's end", () => {
  test('meets each criterion its evidence names with proof, and leaves a line with none open', async () => {
    const { t, p } = await world();
    const row = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'cache-builder', client: 'token' });
    const runtime: Principal = { ...p, agent: { id: row.id, label: 'cache-builder' }, surface: 'mcp' };
    await move(t.ctx, p, 'SW-1', { to: 'doing' }, 'm1');
    await reportRun(t.ctx, runtime, 'SW-1', { event: 'started', run: 'g-1', runtime: 'graft', trigger: 'person' }, 'r1');
    const ended = await reportRun(t.ctx, runtime, 'SW-1', { event: 'ended', run: 'g-1', outcome: 'done', evidence: [{ line: 'The cache warms on deploy.', proof: ['https://ci.example.com/runs/91'] }, { line: 'A price change shows within a minute.', proof: [] }] }, 'r2');
    expect(ended.line).toBe('run g-1 on SW-1 ended done; its evidence met a criterion (SW-1#criteria)');
    expect((await itemPart(t.ctx, p, 'SW-1', 'criteria'))!).toMatch(/1\. \[x\] The cache warms on deploy\.; check https:\/\/ci\.example\.com\/runs\/91/);
  });
});

describe("the item's page", () => {
  test('shows each criterion, met with its evidence or open, and a writer ticks or opens one there', async () => {
    const { t, ada, ws, p } = await world();
    await tick(t.ctx, p, 'SW-1', { criterion: 1, commit: 'abc1234' }, 't1');
    const page = await (await t.app.request(`/w/${ws.slug}/work/SW-1`, { headers: ada.headers })).text();
    expect(page).toContain('<h2 id="w-criteria">Done when <span class="ct">1 of 3 met</span></h2>');
    expect(page).toMatch(/<span class="crit-t">The cache warms on deploy\.<\/span><span class="crit-ev">commit abc1234, [\d-]+<\/span><button class="btn sm ghost" type="button" data-work="\/api\/v1\/items\/SW-1\/ticks" data-body="\{&quot;criterion&quot;:1,&quot;open&quot;:true\}"/);
    expect(page).toContain('<form class="work-tick" data-api="/api/v1/items/SW-1/ticks" data-n="2">');
  });
});
