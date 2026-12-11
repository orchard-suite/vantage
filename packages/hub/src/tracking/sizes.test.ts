/** Sizes against runs (VAN-0007): what each size took, read from the run records, in a kind's read, the insights, and the program read. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { replaceScopes } from '../scopes/repo.ts';
import type { Principal } from '../auth/principal.ts';
import { gatherFacts } from '../insights/facts.ts';
import { sizeOverrun } from '../insights/detectors/size-overrun.ts';
import { estimateHigh } from '../insights/detectors/estimate-high.ts';
import { read } from '../text/read.ts';
import { outline } from '../text/outline.ts';
import { parseAddress } from '../text/address.ts';
import { move, put } from './write.ts';
import { claim, finish } from './work.ts';
import { createAgent } from '../auth/agents.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

async function world() {
  const t = await testApp();
  opened.push(t);
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'payments', name: 'Payments', kind: 'program', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
  return { t, p: ada.principal };
}

let n = 0;
/** One sitting on an item: a claim and a run record, and the move it ends with. */
async function sitting(t: TestApp, p: Principal, key: string, to?: string, seconds?: number, estimate?: number): Promise<void> {
  await claim(t.ctx, p, key, undefined, `c${n++}`, undefined, estimate);
  await finish(t.ctx, p, key, { ...(to ? { move: to } : {}), run: { summary: 'Worked it.', proof: [], ...(seconds === undefined ? {} : { seconds }) } }, `f${n++}`);
}

/** An item of a size worked over `runs` sittings, done when `done`. */
async function worked(t: TestApp, p: Principal, size: string, runs: number, done = true, seconds?: number, estimate?: number): Promise<string> {
  const key = (await put(t.ctx, p, { kind: 'SW', title: `A ${size} change, ${runs} runs`, labels: { size }, scope: 'payments' }, `p${n++}`)).key;
  await move(t.ctx, p, key, { to: 'doing' }, `m${n++}`);
  for (let i = 1; i <= runs; i++) await sitting(t, p, key, done && i === runs ? 'done' : undefined, seconds, estimate);
  return key;
}

describe('sizes against runs', () => {
  test('a kind reads what each size took, flags one most of whose items took more than one run, and names open items past one', async () => {
    const { t, p } = await world();
    for (const runs of [1, 2, 2, 3, 3]) await worked(t, p, 'small', runs);
    for (const runs of [1, 1, 1, 1, 2]) await worked(t, p, 'medium', runs);
    const open = await worked(t, p, 'large', 2, false);
    const sizes = await outline(t.ctx, p, parseAddress('SW#sizes'));
    expect(sizes).toContain('small: 5 finished, 4 took more than one run, median 2; most take more than one');
    expect(sizes).toContain('medium: 5 finished, 1 took more than one run, median 1\n');
    // Its last run let go and nobody holds it, so it went back to Open (VAN-3136).
    expect(sizes).toContain(`large: 0 finished, 0 took more than one run\n  ${open}  open  2 runs`);
    expect(await outline(t.ctx, p, parseAddress('SW'))).toContain('sizes: ada/work/shop-work#sizes');

    const found = sizeOverrun.detect(await gatherFacts(t.ctx.db, p.orgId));
    expect(found.map((f) => [f.subject, f.title])).toEqual([['payments:ada/shop-work:small', '4 of 5 ada/work/shop-work items sized small took more than one run']]);
    expect(found[0]!.evidence.slice(1).map((e) => e.line)).toEqual(['ADA-4 took 3 runs', 'ADA-5 took 3 runs', 'ADA-2 took 2 runs', 'ADA-3 took 2 runs']);

    const program = (await read(t.ctx, p, ['program/payments#overruns'])).text;
    expect(program).toContain('1 item still open after more than one run');
    expect(program).toContain(`${open}](http://hub.test/w/ada/work/${open}) A large change, 2 runs (open): 2 runs, sized large`);
  });

  test('a size reads the agent time its items took, summed over their runs: the seconds a record gives, else claim to finish', async () => {
    const { t, p } = await world();
    // Timed by their records: 10 m, 20 m (two runs of 10 m), and 60 m.
    await worked(t, p, 'small', 1, true, 600);
    await worked(t, p, 'small', 2, true, 600);
    await worked(t, p, 'small', 1, true, 3600);
    // Its record gives no seconds; its claim came 40 m before it.
    const untimed = await worked(t, p, 'small', 1);
    await t.ctx.db.query("update item_events set at = at - interval '40 minutes' where type = 'claimed' and item_id = (select id from items where key = $1)", [untimed]);
    // A run that took no claim says nothing of its time.
    const unclaimed = await worked(t, p, 'medium', 1);
    await t.ctx.db.query("update item_events set type = 'noted' where type = 'claimed' and item_id = (select id from items where key = $1)", [unclaimed]);
    const sizes = await outline(t.ctx, p, parseAddress('SW#sizes'));
    expect(sizes).toContain('(a run\'s seconds, else claim to finish)');
    expect(sizes).toContain('small: 4 finished, 1 took more than one run, median 1\n  agent time: median 30 m, 85% within 51 m (4 timed)');
    expect(sizes).toContain('medium: 1 finished, 0 took more than one run, median 1\n  agent time: not measured yet, no run on it gave seconds or took a claim');
  });

  test('a kind whose sized items have no run record yet says so', async () => {
    const { t, p } = await world();
    await put(t.ctx, p, { kind: 'SW', title: 'Not run yet', labels: { size: 'small' } }, 'x1');
    expect(await outline(t.ctx, p, parseAddress('SW#sizes'))).toContain('none yet: no sized item has a run record');
  });

  test('an estimate sent with a claim is kept on it and scored against the time the sitting took', async () => {
    const { t, p } = await world();
    // Estimated at 60 m each: one took 20 m (3 times), one 30 m (2 times), and one two runs of 15 m (2 times).
    await worked(t, p, 'small', 1, true, 1200, 60);
    await worked(t, p, 'small', 1, true, 1800, 60);
    const twice = await worked(t, p, 'small', 2, true, 900, 30);
    // No estimate on its claim: timed, never scored.
    await worked(t, p, 'small', 1, true, 600);
    const sizes = await outline(t.ctx, p, parseAddress('SW#sizes'));
    expect(sizes).toContain('how far estimates sent with a claim were off');
    expect(sizes).toContain('  estimates: 3 scored, median 2.0 times the real time');
    expect((await read(t.ctx, p, [`${twice}#history`])).text).toContain('estimated 30 m');
  });

  test('five scored items a median past twice their real time say so in the size and raise an insight', async () => {
    const { t, p } = await world();
    for (const s of [600, 600, 900, 1200, 1800]) await worked(t, p, 'medium', 1, true, s, 60);
    expect(await outline(t.ctx, p, parseAddress('SW#sizes'))).toContain('  estimates: 5 scored, median 4.0 times the real time; they run high, so quote the agent time above');
    const found = estimateHigh.detect(await gatherFacts(t.ctx.db, p.orgId));
    expect(found.map((f) => [f.subject, f.title])).toEqual([['payments:ada/shop-work', 'ada/work/shop-work estimates ran 4.0 times the real time']]);
  });

  test('a run that shipped several items is a sitting, read per item, apart from the time per size', async () => {
    const { t, p } = await world();
    const laptop = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const session = (run: string): Principal => ({ ...p, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run });
    // Run a ships three items over 90 m, run b two over 120 m, and run c only one, so it is no sitting.
    for (const [run, items, minutes] of [['run-a', 3, 90], ['run-b', 2, 120], ['run-c', 1, 30]] as const) {
      for (let i = 0; i < items; i++) {
        const key = (await put(t.ctx, p, { kind: 'SW', title: `Work of ${run}, ${i}`, labels: { size: 'small' }, scope: 'payments' }, `p${n++}`)).key;
        await move(t.ctx, p, key, { to: 'doing' }, `m${n++}`);
        await claim(t.ctx, session(run), key, undefined, `c${n++}`);
        await finish(t.ctx, session(run), key, { move: 'done', run: { summary: 'Worked it.', proof: [] } }, `f${n++}`);
      }
      await t.ctx.db.query(`update item_events set at = now() - make_interval(mins => $2) where run = $1 and type = 'claimed'`, [run, minutes]);
    }
    const sizes = await outline(t.ctx, p, parseAddress('SW#sizes'));
    expect(sizes).toContain('sittings: 2 runs shipped 2 or more items; per item, median 45 m, 85% within');
    expect(sizes).toContain('the largest shipped 3 in 1 h 30 m. A plan of several items is its count times the median per item here, never the agent time per size added up');
  });
});
