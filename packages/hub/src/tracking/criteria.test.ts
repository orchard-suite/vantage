/** An item's Done when as criteria (VAN-0007): read from its body, met by a tick that names its evidence, counted on its card, and held at the pass. */
import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import type { HttpError } from '../http.ts';
import { itemPart, itemThing } from '../text/items.ts';
import { criteriaLines } from './criteria.ts';
import { reportRun } from './live-run.ts';
import { tick } from './tick.ts';
import { hold, move, put } from './write.ts';
import { findItem } from './access.ts';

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

/** A plan whose parts close by hand, and open again. */
const CHORES = `title: Chores
kind: { prefix: CH, name: Chores, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How a chore moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: closed, text: Closed, class: done }
    moves:
      - { from: open, to: closed, label: close, who: [author] }
      - { from: closed, to: open, label: reopen, who: [author] }
`;
const PLAN = 'title: Chore plan\nkind: { prefix: CP, name: Chore plan, base: roadmap-item, parts: [CH] }\nviews: []\n';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [KIND, CHORES, PLAN]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const p = ada.principal;
  await put(t.ctx, p, { kind: 'SW', title: 'Cache the prices', owner: 'me', body: BODY }, 'w1');
  return { ada, p, ws };
});

async function seeded() {
  const t = await base();
  const { ada, p, ws } = t.made;
  return { t, ada, ws, p };
}

describe('the criteria of an item', () => {
  test('are the bullets under Done when: a wrapped line joins its bullet, a nested one is a detail, and a box is not part of the words', () => {
    expect(criteriaLines(BODY)).toEqual(['The cache warms on deploy.', 'Pages load in under a second, measured on the slowest page.', 'A price change shows within a minute.']);
    expect(criteriaLines('No list here.')).toEqual([]);
  });

  test('a tick names its evidence; the card counts them, #criteria lists them, and a reworded line is open again', async () => {
    const { t, p } = await seeded();
    expect((await tick(t.ctx, p, 'ADA-1', { criterion: 1, commit: 'shop@4f2a9c1' }, 't1')).line).toBe('ADA-1 criterion 1 met (commit shop@4f2a9c1): The cache warms on deploy.; 1 of 3 met');
    expect((await tick(t.ctx, p, 'ADA-1', { criterion: 'Pages load in under a second, measured on the slowest page.', check: 'https://ci.example.com/runs/88' }, 't2')).line).toContain('2 of 3 met');
    expect((await tick(t.ctx, p, 'ADA-1', { criterion: 1, commit: 'shop@4f2a9c1' }, 't3')).line).toBe('unchanged: ADA-1 criterion 1 is met by commit shop@4f2a9c1');
    const card = (await itemThing(t.ctx, p, 'ADA-1')).text;
    expect(card).toContain('criteria: 2 of 3 met (ADA-1#criteria)');
    const list = (await itemPart(t.ctx, p, 'ADA-1', 'criteria'))!;
    expect(list.split('\n')).toEqual([
      'ADA-1 criteria: 2 of 3 met',
      expect.stringMatching(/^1\. \[x\] The cache warms on deploy\.; commit shop@4f2a9c1, \d{4}-\d{2}-\d{2}$/),
      expect.stringMatching(/^2\. \[x\] Pages load .*; check https:\/\/ci\.example\.com\/runs\/88, /),
      '3. [ ] A price change shows within a minute.',
    ]);
    await put(t.ctx, p, { item: 'ADA-1', edits: [{ old: 'The cache warms on deploy.', new: 'The cache warms before traffic.' }] }, 'c1');
    expect((await itemThing(t.ctx, p, 'ADA-1')).text).toContain('criteria: 1 of 3 met');
    expect((await tick(t.ctx, p, 'ADA-1', { criterion: 2, open: true, note: 'The slow page was not measured.' }, 't4')).line).toBe('ADA-1 criterion 2 is open again: Pages load in under a second, measured on the slowest page.; 0 of 3 met');
  });

  test('a tick names one piece of evidence, a commit as a SHA, and a criterion the item has', async () => {
    const { t, p } = await seeded();
    expect((await refusal(tick(t.ctx, p, 'ADA-1', { criterion: 1, commit: 'abc1234', note: 'and a note' }, 'x1'))).message).toContain('a tick names one piece of evidence');
    expect((await refusal(tick(t.ctx, p, 'ADA-1', { criterion: 1, commit: 'the cache commit' }, 'x2'))).message).toContain('is not a SHA');
    expect((await refusal(tick(t.ctx, p, 'ADA-1', { criterion: 9, note: 'done' }, 'x3'))).message).toContain('ADA-1 has no criterion 9; it has 3');
    await put(t.ctx, p, { kind: 'SW', title: 'No list', owner: 'me', body: 'Just words.' }, 'w2');
    expect((await refusal(tick(t.ctx, p, 'ADA-2', { criterion: 1, note: 'done' }, 'x4'))).status).toBe(409);
  });

  test('an agent ticks with an item action, and a person over HTTP', async () => {
    const { t, ada } = await seeded();
    const hub = await agent(t, ada.headers);
    expect(await hub.call('vantage_item', { actions: [{ item: 'ADA-1', tick: { criterion: 3, note: 'Watched a change land in 40 seconds.' } }] })).toContain('[ADA-1 (Cache the prices)](http://hub.test/w/ada/work/ADA-1) criterion 3 met (note: Watched a change land in 40 seconds.)');
    const r = await t.json('/api/v1/items/ADA-1/ticks', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': 'h1' }, body: JSON.stringify({ criterion: 1, check: 'deploy smoke' }) });
    expect(r.status).toBe(200);
    expect(r.body['line']).toContain('2 of 3 met');
  });
});

describe('a parts line', () => {
  test('is met by the hub when the last part closes and opens again when one reopens, and nobody ticks it by hand', async () => {
    const { t, p } = await seeded();
    await put(t.ctx, p, { kind: 'CP', title: 'Spring cleaning', owner: 'me', body: 'The house is clean.\n\n## Done when\n\n- (parts) Every part is done.\n' }, 'p1');
    await put(t.ctx, p, { kind: 'CH', title: 'Sweep', parent: 'ADA-2' }, 'p2');
    await put(t.ctx, p, { kind: 'CH', title: 'Dust', parent: 'ADA-2' }, 'p3');
    const list = async () => (await itemPart(t.ctx, p, 'ADA-2', 'criteria'))!.split('\n')[1];
    expect((await refusal(tick(t.ctx, p, 'ADA-2', { criterion: 1, note: 'all swept' }, 'x1'))).message).toContain('is a parts line: the hub meets it once every part is done');
    await move(t.ctx, p, 'ADA-3', { to: 'closed' }, 'm1');
    expect(await list()).toBe('1. [ ] (parts) Every part is done.');
    await move(t.ctx, p, 'ADA-4', { to: 'closed' }, 'm2');
    expect(await list()).toMatch(/^1\. \[x\] \(parts\) Every part is done\.; check every part is done: ADA-3, ADA-4, /);
    await move(t.ctx, p, 'ADA-4', { to: 'open' }, 'm3');
    expect(await list()).toBe('1. [ ] (parts) Every part is done.');
  });
});

describe('a pass', () => {
  test('with a criterion still open needs a note that says why, and keeps which were open', async () => {
    const { t, p } = await seeded();
    await move(t.ctx, p, 'ADA-1', { to: 'doing' }, 'm1');
    await hold(t.ctx, p, 'ADA-1', undefined, 'h1');
    await tick(t.ctx, p, 'ADA-1', { criterion: 1, commit: 'abc1234' }, 't1');
    const no = await refusal(move(t.ctx, p, 'ADA-1', { to: 'done' }, 'm2'));
    expect(no.status).toBe(409);
    expect(no.message).toContain('ADA-1 has 2 criteria of its Done when open (2. Pages load in under a second, measured on the slowest page.; 3. A price change shows within a minute.); finish with one open needs a note that says why');
    expect((await move(t.ctx, p, 'ADA-1', { to: 'done', note: 'The price feed is out of our hands; its own item tracks it.' }, 'm3')).line).toContain('ADA-1 moved doing → done');
    const [ev] = await t.ctx.db.query<{ data: { open?: string[] } }>("select data from item_events where type = 'moved' order by position desc limit 1");
    expect(ev!.data.open).toHaveLength(2);
    expect(await itemPart(t.ctx, p, 'ADA-1', 'history')).toContain('with 2 criteria open');
  });

  test('with every criterion met needs nothing more than its kind asks', async () => {
    const { t, p } = await seeded();
    await move(t.ctx, p, 'ADA-1', { to: 'doing' }, 'm1');
    await hold(t.ctx, p, 'ADA-1', undefined, 'h1');
    for (const n of [1, 2, 3]) await tick(t.ctx, p, 'ADA-1', { criterion: n, note: `met ${n}` }, `t${n}`);
    // Every line met, the hub makes the kind's finish, its ask for review (VAN-3128, VAN-3136), and the space checks by proof, so the review passes (VAN-3152).
    expect((await findItem(t.ctx, p, 'ADA-1')).item.state).toBe('done');
  });
});

describe("a run's end", () => {
  test('meets each criterion its evidence names with proof, and leaves a line with none open', async () => {
    const { t, p } = await seeded();
    const row = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'cache-builder', client: 'token' });
    const runtime: Principal = { ...p, agent: { id: row.id, label: 'cache-builder' }, surface: 'mcp' };
    await move(t.ctx, p, 'ADA-1', { to: 'doing' }, 'm1');
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'started', run: 'g-1', runtime: 'graft', trigger: 'person' }, 'r1');
    const ended = await reportRun(t.ctx, runtime, 'ADA-1', { event: 'ended', run: 'g-1', outcome: 'done', evidence: [{ line: 'The cache warms on deploy.', proof: ['https://ci.example.com/runs/91'] }, { line: 'A price change shows within a minute.', proof: [] }] }, 'r2');
    expect(ended.line).toBe('run g-1 on ADA-1 ended done; its evidence met a criterion (ADA-1#criteria)');
    expect((await itemPart(t.ctx, p, 'ADA-1', 'criteria'))!).toMatch(/1\. \[x\] The cache warms on deploy\.; check https:\/\/ci\.example\.com\/runs\/91/);
  });
  test("a later run's end rewrites the ticks runs made, and leaves a person's", async () => {
    const { t, p } = await seeded();
    const row = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'cache-builder', client: 'token' });
    const runtime: Principal = { ...p, agent: { id: row.id, label: 'cache-builder' }, surface: 'mcp' };
    await move(t.ctx, p, 'ADA-1', { to: 'doing' }, 'm1');
    await tick(t.ctx, p, 'ADA-1', { criterion: 3, note: 'seen on the shop' }, 't1');
    const lines = (proof: string[]) => [
      { line: 'The cache warms on deploy.', proof },
      { line: 'Pages load in under a second, measured on the slowest page.', proof: ['answer: 18'] },
      { line: 'A price change shows within a minute.', proof: [] },
    ];
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'started', run: 'g-1', runtime: 'graft', trigger: 'person' }, 'r1');
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'ended', run: 'g-1', outcome: 'done', evidence: lines(['answer: 5']) }, 'r2');
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'started', run: 'g-2', runtime: 'graft', trigger: 'person' }, 'r3');
    const ended = await reportRun(t.ctx, runtime, 'ADA-1', { event: 'ended', run: 'g-2', outcome: 'done', evidence: [
      { line: 'The cache warms on deploy.', proof: ['answer: 25'] },
      { line: 'Pages load in under a second, measured on the slowest page.', proof: [] },
      { line: 'A price change shows within a minute.', proof: [] },
    ] }, 'r4');
    expect(ended.line).toBe('run g-2 on ADA-1 ended done; its evidence met a criterion, and it opened a criterion again that it did not prove (ADA-1#criteria)');
    const criteria = (await itemPart(t.ctx, p, 'ADA-1', 'criteria'))!;
    expect(criteria).toMatch(/1\. \[x\] The cache warms on deploy\.; check answer: 25,/);
    expect(criteria).toMatch(/2\. \[ \] Pages load/);
    expect(criteria).toMatch(/3\. \[x\] A price change shows within a minute\.; note: seen on the shop/);
  });
});
