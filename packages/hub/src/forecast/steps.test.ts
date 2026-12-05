/** Repeat work gets better each time by itself (VAN-0007): step two of the fourth close forecasts from step two of the first three. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { move, put } from '../tracking/write.ts';
import { stamp } from '../tracking/stamp.ts';
import { read } from '../text/read.ts';
import { computeForecast } from './plan.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const KINDS = [
  'title: Closes\nkind: { prefix: CLOSE, name: Month closes, base: roadmap-item, parts: [STEP] }\nviews: []\n',
  'title: Close steps\nkind: { prefix: STEP, name: Close steps, base: work-item }\nviews: []\n',
];
const DAY = 86_400_000;

async function world() {
  const t = await testApp();
  opened.push(t);
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const p = ada.principal;
  await put(t.ctx, p, { kind: 'CLOSE', title: 'Close the month', owner: 'me' }, 'c1');
  await put(t.ctx, p, { kind: 'STEP', title: 'Reconcile the bank', owner: 'me', parent: 'CLOSE-1' }, 's1');
  await put(t.ctx, p, { kind: 'STEP', title: 'Send the statements', owner: 'me', parent: 'CLOSE-1' }, 's2');
  /** Works a step from start to finish, taking `days`, ending `ago` days back. */
  const work = async (key: string, days: number, ago: number) => {
    await move(t.ctx, p, key, { to: 'doing' }, `${key}-doing`);
    await move(t.ctx, p, key, { to: 'done', note: 'Done for this close.' }, `${key}-done`);
    const end = Date.now() - ago * DAY;
    await t.ctx.db.query("update item_events set at = $2 where item_id = (select id from items where key = $1) and type = 'moved' and data ->> 'to' = 'doing'", [key, new Date(end - days * DAY)]);
    await t.ctx.db.query("update item_events set at = $2 where item_id = (select id from items where key = $1) and type = 'moved' and data ->> 'to' = 'done'", [key, new Date(end)]);
  };
  const basis = async (key: string) => {
    const id = (await t.ctx.db.query<{ id: string }>('select id from items where key = $1', [key]))[0]!.id;
    return (await computeForecast(t.ctx.db, p.orgId)).items[id]?.basis;
  };
  return { t, p, work, basis, copy: (n: number) => stamp(t.ctx, p, 'CLOSE-1', {}, `copy-${n}`) };
}

describe('a stamped plan forecasts each step from its own past', () => {
  test('with three finished runs of a step, a new copy of it draws from them; with fewer, it forecasts as it does today', async () => {
    const { t, p, work, basis, copy } = await world();
    // Two closes ran: reconciling took 2 and 3 days, the statements 10 and 11.
    expect((await copy(1)).key).toBe('CLOSE-2');
    await work('STEP-3', 2, 60);
    await work('STEP-4', 10, 58);
    expect((await copy(2)).key).toBe('CLOSE-3');
    await work('STEP-5', 3, 30);
    await work('STEP-6', 11, 28);
    expect((await copy(3)).key).toBe('CLOSE-4');
    // Two runs are too few: the third copy forecasts from its owner, kind, or all work.
    expect((await basis('STEP-8'))?.group).not.toBe('step');
    await work('STEP-7', 4, 5);
    await work('STEP-8', 12, 3);
    expect((await copy(4)).key).toBe('CLOSE-5');
    expect(await basis('STEP-9')).toEqual({ group: 'step', name: 'STEP-1', n: 3 });
    expect(await basis('STEP-10')).toEqual({ group: 'step', name: 'STEP-2', n: 3 });
    const fc = (await read(t.ctx, p, ['STEP-10#forecast'])).text;
    expect(fc).toContain('3 earlier runs of this step, from STEP-2');
  });

  test("the starter's page and its #steps read show how long each step took across its copies", async () => {
    const { t, p, work, copy } = await world();
    for (let n = 1; n <= 2; n++) await copy(n);
    await work('STEP-3', 2, 20);
    await work('STEP-5', 4, 10);
    const text = (await read(t.ctx, p, ['CLOSE-1#steps'])).text;
    expect(text).toContain('CLOSE-1 steps, across 2 copies of this plan');
    expect(text).toContain('STEP-1 Reconcile the bank: 2 runs, 50% 2, 85% 4');
    expect(text).toContain('STEP-2 Send the statements: 0 runs');
    const ws = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' limit 1"))[0]!.slug;
    const page = await (await t.app.request(`/w/${ws}/work/CLOSE-1`, { headers: (await t.bearer('ada')).headers })).text();
    expect(page).toContain('Each step across 2 copies');
    expect(page).toContain('2 runs, half within 2 days, most within 4 days');
    // An item on no line has no steps.
    await put(t.ctx, p, { kind: 'CLOSE', title: 'A one-off', owner: 'me' }, 'one');
    expect((await read(t.ctx, p, ['CLOSE-4#steps'])).text).toContain('on no line of copies');
  });
});
