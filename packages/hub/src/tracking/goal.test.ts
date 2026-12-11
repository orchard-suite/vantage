/** Goals (VAN-3085, VAN-3108): a measure sets current with a note, parents cascade across workspaces and roll up by share alone, shares warn, work links toward a goal, a source measure follows its connector, a journal day notes the goals it names, and the goals view reads one year. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { HttpError } from '../http.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { outline } from '../text/outline.ts';
import { read as readText } from '../text/read.ts';
import { parseAddress } from '../text/address.ts';
import { writeDay } from '../journal/store.ts';
import { connectorIn } from '../sources/repo.ts';
import { ingestBatch } from '../sources/ingest.ts';
import { get } from './read.ts';
import { link, move, note, put } from './write.ts';
import { measure } from './measure.ts';
import { goalOf, measureShare, weightsText } from './goal.ts';
import { findItem } from './access.ts';
import { goalsView } from './goals-view.ts';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  const team = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Checkout Team' }) })).body as { slug: string };
  const kinds: [string, string][] = [
    [ws.slug, 'title: Department goals\nkind: { prefix: DEPT, name: Department goals, base: goal }\nviews: []\n'],
    [team.slug, 'title: Team goals\nkind: { prefix: TEAM, name: Team goals, base: goal }\nviews: []\n'],
    [ws.slug, 'title: Plan\nkind: { prefix: PLAN, name: Plan, base: roadmap-item }\nviews: []\n'],
  ];
  for (const [slug, yaml] of kinds) expect((await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  return { t, ada, ws, team };
}

const card = async (t: Awaited<ReturnType<typeof seeded>>['t'], p: Awaited<ReturnType<typeof seeded>>['ada']['principal'], key: string) => {
  const [c] = await get(t.ctx, p, [key]);
  if (!c || !('card' in c)) throw new Error(`no card for ${key}`);
  return c.card;
};

describe('goal math', () => {
  test('a measure is its share of the way from baseline to target, held between 0 and 1', () => {
    expect(measureShare({ baseline: 10, target: 30, current: 20 })).toBe(0.5);
    expect(measureShare({ baseline: 100, target: 50, current: 75 })).toBe(0.5);
    expect(measureShare({ target: 10, current: 40 })).toBe(1);
    expect(measureShare({ target: 10 })).toBeUndefined();
  });

  test('weights that miss 100 warn in words', () => {
    expect(weightsText([60, 40], 'siblings')).toBeUndefined();
    expect(weightsText([60, 30], 'siblings')).toBe('siblings sum to 90, not 100');
    expect(weightsText([60, undefined], 'siblings')).toBe('siblings sum to 60, not 100; 1 goal has no weight');
    expect(weightsText([undefined, undefined], 'siblings')).toBeUndefined();
  });

  test('weights that sum to 100 never warn, and goals with none are named once by count (VANW-907)', () => {
    expect(weightsText([60, 40, undefined, undefined], 'the review weights for 2026')).toBe('2 goals have no weight');
    expect(weightsText([100, undefined], 'the shares under ADA-1', ' under ADA-1')).toBe('1 goal under ADA-1 has no weight');
    expect(weightsText([50, undefined, undefined], 'the review weights for 2026')).toBe('the review weights for 2026 sum to 50, not 100; 2 goals have no weight');
  });
});

describe('goals', () => {
  test('only a measure sets current, with a note, and its history is the goal’s #measure', async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Cut cloud spend', labels: { year: 2027, weight: 100, baseline: 40, target: 20, unit: 'k USD' } }, 'g1');
    expect((await refusal(put(t.ctx, a, { item: 'ADA-1', labels: { current: 30 } }, 'g2'))).message).toContain('set by a measure');
    expect((await refusal(put(t.ctx, a, { kind: 'DEPT', title: 'Born measured', labels: { current: 3 } }, 'g3'))).message).toContain('set by a measure');
    expect((await measure(t.ctx, a, 'ADA-1', { value: 30, note: 'Reserved instances.' }, 'm1')).line).toBe('ADA-1 measured 30 k USD toward 20 k USD (50% of the way)');
    await measure(t.ctx, a, 'ADA-1', { value: 25, note: 'Idle disks gone.' }, 'm2');
    const c = await card(t, a, 'ADA-1');
    expect(c.labels['current']).toBe(25);
    expect(c.goal?.progress).toBe(0.75);
    expect(c.goal?.basis).toBe('measure');
    const text = (await readText(t.ctx, a, ['ADA-1#measure'])).text;
    expect(text).toContain('25 k USD');
    expect(text).toContain('Idle disks gone.');
    expect(text.indexOf('Idle disks gone.')).toBeLessThan(text.indexOf('Reserved instances.'));
    const notes = (await readText(t.ctx, a, ['ADA-1#notes'])).text;
    expect(notes).toContain('Measured 25: Idle disks gone.');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Work' }, 'p1');
    expect((await refusal(measure(t.ctx, a, 'ADA-2', { value: 1 }, 'm3'))).message).toContain('ADA-2 is not a goal');
  });

  test('a goal sits under a goal in another workspace, and children with no share count the same, whatever their weight (VAN-3108)', async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    // Owned by nobody, so its owner keeps no share of its own work (VAN-3105).
    await put(t.ctx, a, { kind: 'DEPT', title: 'Ship faster', owner: null, labels: { year: 2027, weight: 100 } }, 'd1');
    await put(t.ctx, a, { kind: 'TEAM', title: 'Deploy daily', parent: 'ADA-1', labels: { year: 2027, weight: 60, baseline: 0, target: 10 } }, 't1');
    await put(t.ctx, a, { kind: 'TEAM', title: 'Halve lead time', labels: { year: 2027, weight: 30, baseline: 0, target: 4 } }, 't2');
    expect((await link(t.ctx, a, 'TEAM-2', { rel: 'part-of', target: 'ADA-1' }, 'l1')).line).toBe('TEAM-2 part-of ADA-1');
    expect((await refusal(link(t.ctx, a, 'ADA-1', { rel: 'part-of', target: 'TEAM-1' }, 'l2'))).message).toContain('cannot be part of an item below it');
    await measure(t.ctx, a, 'TEAM-1', { value: 10 }, 'm1');
    await measure(t.ctx, a, 'TEAM-2', { value: 2 }, 'm2');
    const c = await card(t, a, 'ADA-1');
    expect(c.goal?.basis).toBe('children');
    // No link names a share, so each child counts the same: (1 + 0.5) / 2. Their weights, 60 and 30, are review weights and roll up nothing.
    expect(c.goal?.progress).toBeCloseTo(0.75, 6);
    expect(c.goal?.children.rows.map((r) => [r.key, r.share])).toEqual([['TEAM-1', undefined], ['TEAM-2', undefined]]);
    const text = (await readText(t.ctx, a, ['ADA-1'])).text;
    expect(text).toContain('goal: 75% (75% attributed by children, 0% attested)');
    expect(text).toContain('2 child goals, 75% rolled up by share');
    // With shares set, the shares decide: (60 * 1 + 30 * 0.5) / 90, and the shares under ADA-1 warn.
    await link(t.ctx, a, 'TEAM-1', { rel: 'part-of', target: 'ADA-1', share: 60 }, 'l3');
    await link(t.ctx, a, 'TEAM-2', { rel: 'part-of', target: 'ADA-1', share: 30 }, 'l4');
    expect((await card(t, a, 'ADA-1')).goal?.progress).toBeCloseTo(75 / 90, 6);
    expect((await card(t, a, 'TEAM-2')).goal?.weights).toContain('the shares under ADA-1 sum to 90, not 100');
  });

  test('a goal counts toward several goals, each link up with its share, and each parent rolls up by share (VAN-3104)', async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Grow our people', labels: { year: 2027, weight: 40 } }, 'd1');
    await put(t.ctx, a, { kind: 'DEPT', title: 'Run lean', labels: { year: 2027, weight: 60 } }, 'd2');
    await put(t.ctx, a, { kind: 'TEAM', title: 'AI for every team', labels: { year: 2027, weight: 70, baseline: 0, target: 10 } }, 't1');
    await put(t.ctx, a, { kind: 'TEAM', title: 'Mentor two', labels: { year: 2027, weight: 30, baseline: 0, target: 2 } }, 't2');
    expect((await link(t.ctx, a, 'TEAM-1', { rel: 'part-of', target: 'ADA-1', share: 50 }, 'l1')).line).toBe('TEAM-1 part-of ADA-1, a share of 50');
    expect((await link(t.ctx, a, 'TEAM-1', { rel: 'part-of', target: 'ADA-2', share: 100 }, 'l2')).line).toBe('TEAM-1 part-of ADA-2, a share of 100');
    await link(t.ctx, a, 'TEAM-2', { rel: 'part-of', target: 'ADA-1', share: 50 }, 'l3');
    await measure(t.ctx, a, 'TEAM-1', { value: 5 }, 'm1');
    await measure(t.ctx, a, 'TEAM-2', { value: 2 }, 'm2');
    // Under ADA-1: (50 * 0.5 + 50 * 1) / 100. Under ADA-2: TEAM-1 alone.
    expect((await card(t, a, 'ADA-1')).goal?.progress).toBeCloseTo(0.75, 6);
    expect((await card(t, a, 'ADA-2')).goal?.progress).toBeCloseTo(0.5, 6);
    expect((await card(t, a, 'ADA-1')).goal?.children.rows.map((r) => [r.key, r.share])).toEqual([['TEAM-1', 50], ['TEAM-2', 50]]);
    const team = await card(t, a, 'TEAM-1');
    expect(team.goal?.parents.map((x) => [x.key, x.share])).toEqual([['ADA-1', 50], ['ADA-2', 100]]);
    expect(team.goal?.weights ?? '').not.toContain('the shares under');
    expect(team.related.chain.map((x) => x.key)).toEqual(['ADA-1']);
    expect((await card(t, a, 'ADA-2')).related.parts.map((x) => x.key)).toEqual(['TEAM-1']);
    // Linking the same parent again changes the share; the change shows in the parent's warning.
    expect((await link(t.ctx, a, 'TEAM-1', { rel: 'part-of', target: 'ADA-1', share: 40 }, 'l4')).line).toBe('TEAM-1 part-of ADA-1, a share of 40');
    expect((await card(t, a, 'TEAM-2')).goal?.weights).toContain('the shares under ADA-1 sum to 90, not 100');
    expect((await readText(t.ctx, a, ['TEAM-1'])).text).toContain('part of ADA-1 (share 40), ADA-2 (share 100)');
  });

  test('a share belongs only on a goal linked up to a goal, and work keeps one parent', async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Ship faster', labels: { year: 2027 } }, 'd1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Cache prices' }, 'p1');
    expect((await refusal(link(t.ctx, a, 'ADA-2', { rel: 'toward', target: 'ADA-1', share: 10 }, 'l1'))).message).toContain('a share belongs only on a goal');
    await put(t.ctx, a, { kind: 'TEAM', title: 'Deploy daily', labels: { year: 2027 } }, 't1');
    expect((await refusal(link(t.ctx, a, 'TEAM-1', { rel: 'part-of', target: 'ADA-1', share: 120 }, 'l2'))).message).toContain('from 0 to 100');
  });

  test('work links toward a goal, and a goal with nothing else is as done as what works toward it', async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Faster checkout', labels: { year: 2027 } }, 'd1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Cache prices' }, 'p1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Lazy images' }, 'p2');
    expect((await link(t.ctx, a, 'ADA-2', { rel: 'toward', target: 'ADA-1' }, 'l1')).line).toBe('ADA-2 toward ADA-1');
    await link(t.ctx, a, 'ADA-3', { rel: 'toward', target: 'ADA-1' }, 'l2');
    await move(t.ctx, a, 'ADA-2', { to: 'reported', note: 'Done.' }, 'v1');
    const c = await card(t, a, 'ADA-1');
    expect(c.goal?.toward).toMatchObject({ total: 2, done: 1 });
    expect(c.goal?.basis).toBe('toward');
    expect(c.goal?.progress).toBe(0.5);
    const toward = (await readText(t.ctx, a, ['ADA-1#toward'])).text;
    expect(toward).toContain('2 items, 1 done');
    expect(toward).toContain('ADA-3  planned  Lazy images');
  });

  test('a quarter in a year is a due date', async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Old goal', labels: { year: 2020, quarter: 'Q2' } }, 'd1');
    await move(t.ctx, a, 'ADA-1', { to: 'active' }, 'v1');
    expect((await card(t, a, 'ADA-1')).due).toEqual({ date: '2020-06-30', overdue: true, soon: false });
    expect(await outline(t.ctx, a, parseAddress('DEPT#overdue'))).toContain('ADA-1');
  });

  test("a goal is judged against its own period's pace, and one with no period has none (VAN-3159)", async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Cut cloud spend', labels: { start: '2026-01-01', end: '2026-03-31', baseline: 0, target: 10 } }, 'g1');
    await measure(t.ctx, a, 'ADA-1', { value: 3, note: 'Three done.' }, 'm1');
    const { item } = await findItem(t.ctx, a, 'ADA-1');
    const mid = await goalOf(t.ctx, a, item, '2026-02-15');
    expect([mid.progress, mid.pace, mid.behind]).toEqual([0.3, 46 / 90, true]);
    const early = await goalOf(t.ctx, a, item, '2026-01-20');
    expect([Math.round(early.pace! * 100), early.behind]).toEqual([22, undefined]);
    const before = await goalOf(t.ctx, a, item, '2025-12-31');
    expect([before.pace, before.behind]).toEqual([0, undefined]);
    // Its card and its text read the same pace: the period is over, so all of it has passed.
    expect((await card(t, a, 'ADA-1')).goal).toMatchObject({ pace: 1, behind: true });
    expect((await readText(t.ctx, a, ['ADA-1'])).text).toContain('pace 100% of its period, behind');
    await put(t.ctx, a, { kind: 'DEPT', title: 'Find a second oven', labels: { baseline: 0, target: 10 } }, 'g2');
    const none = (await card(t, a, 'ADA-2')).goal!;
    expect([none.pace, none.behind]).toEqual([undefined, undefined]);
    expect((await readText(t.ctx, a, ['ADA-2'])).text).not.toContain('of its period');
  });

  test('a note names where it came from, and the goal shows the newest note from each place', async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Hire two', labels: { year: 2027 } }, 'd1');
    expect((await refusal(note(t.ctx, a, 'ADA-1', 'Interviewed.', 'n0', 'not a link'))).message).toContain('http or https');
    await note(t.ctx, a, 'ADA-1', 'One offer out.', 'n1', 'https://example.com/day/1');
    await note(t.ctx, a, 'ADA-1', 'Two offers out.', 'n2', 'https://example.com/day/1');
    await note(t.ctx, a, 'ADA-1', 'Said by hand.', 'n3');
    const notes = (await readText(t.ctx, a, ['ADA-1#notes'])).text;
    expect(notes).toContain('Two offers out.\n\nFrom https://example.com/day/1');
    expect(notes).not.toContain('One offer out.');
    expect(notes).toContain('Said by hand.');
    expect((await readText(t.ctx, a, ['ADA-1#history'])).text).toContain('One offer out.');
  });

  test('a journal day notes each goal it names with a link to the day, once for the same lines', async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Hire two', labels: { year: 2027 } }, 'd1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Not a goal' }, 'p1');
    const me = await workspaceAt(t.ctx, a, '~', 'author');
    const day = '2027-03-02';
    const one = await writeDay(t.ctx, a, me, day, '# Monday\n\n- Sent an offer for ADA-1.\n- Moved ADA-2 along.\n', { revision: undefined, surface: 'mcp' });
    const again = await writeDay(t.ctx, a, me, day, '# Monday\n\n- Sent an offer for ADA-1.\n- Moved ADA-2 along.\n\nLunch.\n', { revision: one.state.revision, surface: 'mcp' });
    let notes = (await readText(t.ctx, a, ['ADA-1#notes'])).text;
    expect(notes).toContain('From the journal, 2027-03-02:\n\n- Sent an offer for ADA-1.');
    expect(notes).toContain(`?tab=journal&day=${day}`);
    expect((await card(t, a, 'ADA-1')).counts.notes).toBe(1);
    expect((await card(t, a, 'ADA-2')).counts.notes).toBe(0);
    await writeDay(t.ctx, a, me, day, '# Monday\n\n- Sent two offers for ADA-1.\n', { revision: again.state.revision, surface: 'mcp' });
    notes = (await readText(t.ctx, a, ['ADA-1#notes'])).text;
    expect(notes).toContain('- Sent two offers for ADA-1.');
    expect(notes).not.toContain('- Sent an offer for ADA-1.');
    expect((await card(t, a, 'ADA-1')).counts.notes).toBe(2);
    // Another note from that day on the goal it names is answered unchanged, so the day's own lines stand; a goal it does not name takes one.
    const from = /(https?:\/\/\S+\?tab=journal&day=2027-03-02)/.exec(notes)![1]!;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Ship the catalog', labels: { year: 2027 } }, 'd2');
    expect(await note(t.ctx, a, 'ADA-1', 'The day served hiring.', 'j1', from)).toMatchObject({ status: 'unchanged', line: 'ADA-1: the day names it by key, so its own note stands; nothing noted' });
    expect((await readText(t.ctx, a, ['ADA-1#notes'])).text).toContain('- Sent two offers for ADA-1.');
    expect((await note(t.ctx, a, 'ADA-2', 'The offers need the catalog entry.', 'j2', from)).status).toBe('done');
  });

  test("a source measure follows its connector's counted fact", async () => {
    const { t, ada, ws } = await seeded();
    const a = ada.principal;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Catalog', slug: 'catalog', connector: 'push', clientId: 'client-catalog' }) })).status).toBe(201);
    expect((await refusal(put(t.ctx, a, { kind: 'DEPT', title: 'Fewer incidents', labels: { reads: 'nonsense' } }, 'd0'))).message).toContain('<connector>:<entity>#<fact>');
    await put(t.ctx, a, { kind: 'DEPT', title: 'Fewer incidents', labels: { year: 2027, baseline: 12, target: 2, measure: 'source', reads: 'catalog:svc-orders#open_incidents' } }, 'd1');
    expect((await refusal(measure(t.ctx, a, 'ADA-1', { value: 3 }, 'm1'))).message).toContain('reads its value from catalog:svc-orders#open_incidents');
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
    const source = (await connectorIn(t.ctx.db, wsId, 'catalog'))!;
    const push = async (n: number, at: string) => ingestBatch(t.ctx, { source, batch: { source: 'catalog', observed: at, entities: [{ id: 'svc-orders', type: 'service', name: 'Orders', facts: { open_incidents: n } }], relations: [] }, trigger: 'push', startedAt: new Date(), jobId: null, who: 'test' });
    await push(7, '2027-01-05T00:00:00Z');
    await push(7, '2027-01-06T00:00:00Z');
    await push(4, '2027-01-07T00:00:00Z');
    const c = await card(t, a, 'ADA-1');
    expect(c.labels['current']).toBe(4);
    expect(c.goal?.measure.readings).toBe(2);
    expect(c.goal?.progress).toBe(0.8);
    expect((await readText(t.ctx, a, ['ADA-1#measure'])).text).toContain('read from catalog:svc-orders#open_incidents');
  });

  test("the goals job's one read finds the day's year and next year's drafts, each once (guide#the-goals-job)", async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await t.bearer('ben');
    const goal = (title: string, year: number, owner = 'ada@example.com') => ({ kind: 'DEPT', title, owner, labels: { year } });
    await put(t.ctx, a, goal('This year, agreed', 2026), 'd1');
    await move(t.ctx, a, 'ADA-1', { to: 'active' }, 'v1');
    await put(t.ctx, a, goal('This year, a draft', 2026), 'd2');
    await put(t.ctx, a, goal('Next year, a draft', 2027), 'd3');
    await put(t.ctx, a, goal('Next year, agreed', 2027), 'd4');
    await move(t.ctx, a, 'ADA-4', { to: 'active' }, 'v4');
    await put(t.ctx, a, goal('Two years out', 2028), 'd5');
    await put(t.ctx, a, goal("Someone else's draft", 2027, 'ben@example.com'), 'd6');
    const read = async (q: string) => [...(await outline(t.ctx, a, parseAddress(`?${q}`))).matchAll(/\[(ADA-\d+) /g)].map((m) => m[1]!).sort();
    expect(await read('base: goal owner: me (label: year=2026 or label: year=2027 state: draft)')).toEqual(['ADA-1', 'ADA-2', 'ADA-3']);
    // A year with no drafts for the next one reads what the one-year read reads.
    expect(await read('base: goal owner: me (label: year=2027 or label: year=2028 state: draft)')).toEqual(['ADA-3', 'ADA-4', 'ADA-5']);
    expect(await read('base: goal owner: me (label: year=2028 or label: year=2029 state: draft)')).toEqual(await read('base: goal owner: me label: year=2028'));
  });

  test("the goals view reads a workspace's year, nested under parents", async () => {
    const { t, ada, ws } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Ship faster', labels: { year: 2027, weight: 70 } }, 'd1');
    await put(t.ctx, a, { kind: 'DEPT', title: 'Spend less', labels: { start: '2026-07-01', end: '2027-06-30', weight: 20 } }, 'd2');
    await put(t.ctx, a, { kind: 'DEPT', title: 'Deploy daily', parent: 'ADA-1', labels: { year: 2027, weight: 100 } }, 'd3');
    await put(t.ctx, a, { kind: 'DEPT', title: 'Last year', labels: { year: 2026 } }, 'd4');
    const v = await goalsView(t.ctx, a, ws.slug, 2027);
    expect(v.goals.map((g) => g.key)).toEqual(['ADA-1', 'ADA-2']);
    expect(v.goals[0]!.children.map((g) => g.key)).toEqual(['ADA-3']);
    expect(await outline(t.ctx, a, parseAddress('DEPT#2027'))).toContain('ADA-2');
    expect(await outline(t.ctx, a, parseAddress('DEPT#2027'))).not.toContain('ADA-4');
    const api = await t.json(`/api/v1/workspaces/${ws.slug}/goals?year=2027`, { headers: ada.headers });
    expect(api.status).toBe(200);
    expect((api.body['goals'] as unknown[]).length).toBe(2);
    // A measure over HTTP sent twice with one key lands once, and its readings answer newest first.
    const send = () => t.json('/api/v1/items/ADA-3/measure', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': 'h1' }, body: JSON.stringify({ value: 3, note: 'Three a week.' }) });
    expect((await send()).body['status']).toBe('done');
    expect((await send()).body['status']).toBe('repeat');
    const readings = await t.json('/api/v1/items/ADA-3/measure', { headers: ada.headers });
    expect((readings.body['rows'] as { value: number; note: string }[]).map((r) => [r.value, r.note])).toEqual([[3, 'Three a week.']]);
  });
});
