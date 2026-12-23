/** Sizes against runs (VAN-0007): what each size took, read from the run records, in a kind's read, the insights, and the program read. */
import { describe, expect, test } from 'bun:test';
import { world, type TestApp } from '../testing.ts';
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

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

/** A kind of shop work in the Payments program, with nothing in it yet. */
const payments = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'payments', name: 'Payments', kind: 'program', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
  return { p: ada.principal };
});

async function seeded() {
  const t = await payments();
  return { t, p: t.made.p };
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
    const { t, p } = await seeded();
    for (const runs of [1, 2, 2, 3, 3]) await worked(t, p, 'S', runs);
    for (const runs of [1, 1, 1, 1, 2]) await worked(t, p, 'M', runs);
    const open = await worked(t, p, 'L', 2, false);
    const sizes = await outline(t.ctx, p, parseAddress('SW#sizes'));
    expect(sizes).toContain('S, 5 to 15 minutes: 5 finished, 4 took more than one run, median 2; most take more than one');
    expect(sizes).toContain('M, 15 to 45 minutes: 5 finished, 1 took more than one run, median 1\n');
    expect(sizes).toContain(`${open}  open  2 runs`);

    const found = sizeOverrun.detect(await gatherFacts(t.ctx.db, p.orgId));
    expect(found.map((f) => f.subject)).toEqual(['payments:ada/shop-work:S']);
    expect((await read(t.ctx, p, ['program/payments#overruns'])).text).toContain(`${open}](http://hub.test/w/ada/work/${open})`);
  });

  test('a size reads the agent time its records gave, summed over their runs, apart from the clock time of items timed from their claim', async () => {
    const { t, p } = await seeded();
    // Timed by their records: 10 m, 20 m (two runs of 10 m), and 60 m.
    await worked(t, p, 'S', 1, true, 600);
    await worked(t, p, 'S', 2, true, 600);
    await worked(t, p, 'S', 1, true, 3600);
    // Its record gives no seconds; its claim came 40 m before it.
    const untimed = await worked(t, p, 'S', 1);
    await t.ctx.db.query("update item_events set at = at - interval '40 minutes' where type = 'claimed' and item_id = (select id from items where key = $1)", [untimed]);
    // A run that took no claim says nothing of its time.
    const unclaimed = await worked(t, p, 'M', 1);
    await t.ctx.db.query("update item_events set type = 'noted' where type = 'claimed' and item_id = (select id from items where key = $1)", [unclaimed]);
    // A size with only clock time says it bounds the agent time and is never added up.
    const clocked = await worked(t, p, 'L', 1);
    await t.ctx.db.query("update item_events set at = at - interval '2 hours' where type = 'claimed' and item_id = (select id from items where key = $1)", [clocked]);
    const sizes = await outline(t.ctx, p, parseAddress('SW#sizes'));
    // Agent time from the three records that gave seconds, summed over each item's runs; the one timed from its claim reads apart, waits and all.
    expect(sizes).toContain('S, 5 to 15 minutes: 4 finished, 1 took more than one run, median 1\n  agent time: median 20 m, 85% within 48 m (3 measured)\n  clock time: median 40 m, 85% within 40 m (1 timed');
    expect(sizes).toContain('L, 45 minutes to 2 hours: 1 finished, 0 took more than one run, median 1\n  agent time: not measured yet');
    expect(sizes).toContain('clock time: median 2 h');
    expect(sizes).toContain('M, 15 to 45 minutes: 1 finished, 0 took more than one run, median 1\n  agent time: not measured yet');
  });

  test('an estimate sent with a claim is kept, scored against the time its sitting took, and five that run past twice the real time raise an insight', async () => {
    const { t, p } = await seeded();
    // Estimated at 12 m each: one took 4 m (3 times), one 6 m (2 times), and one two runs of 5 m at 10 m each (2 times).
    await worked(t, p, 'S', 1, true, 240, 12);
    await worked(t, p, 'S', 1, true, 360, 12);
    const twice = await worked(t, p, 'S', 2, true, 300, 10);
    // No estimate on its claim: timed, never scored.
    await worked(t, p, 'S', 1, true, 600);
    for (const s of [300, 300, 600, 900, 1200]) await worked(t, p, 'M', 1, true, s, 40);
    const sizes = await outline(t.ctx, p, parseAddress('SW#sizes'));
    expect(sizes).toContain('  estimates: 3 scored, median 2.0 times the real time\n');
    expect(sizes).toContain('  estimates: 5 scored, median 4.0 times the real time;');
    expect((await read(t.ctx, p, [`${twice}#history`])).text).toContain('estimated 10 m');
    expect(estimateHigh.detect(await gatherFacts(t.ctx.db, p.orgId)).map((f) => f.subject)).toEqual(['payments:ada/shop-work']);
  });
});
