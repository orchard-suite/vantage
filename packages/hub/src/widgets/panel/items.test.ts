/**
 * An items panel reads the hub's own items by an item query, as the person
 * who opens the dashboard: a count of everything that matches, counted by
 * the hub; a chart along a person with every member of a team, the idle
 * ones at zero; quiet in words; and rows that each open their item.
 */
import { describe, expect, test } from 'bun:test';
import { world } from '../../testing.ts';
import { hold, put } from '../../tracking/write.ts';
import { memo, type WidgetEnv } from '../read.ts';
import { readPanel } from './read.ts';
import type { PanelData } from './frame.ts';
import type { PanelSpec } from './spec.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item, stale_days: 5 }
views: []
`;

const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const quinn = await t.bearer('quinn');
  const bo = await t.bearer('bo');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const keys: string[] = [];
  for (const i of [1, 2, 3]) keys.push((await put(t.ctx, ada.principal, { kind: 'SW', title: `Fix the till ${i}` }, `p${i}`)).key!);
  await hold(t.ctx, ada.principal, keys[0]!, undefined, 'h1');
  await hold(t.ctx, ada.principal, keys[1]!, undefined, 'h2');
  // The third has seen nothing for ten days, past its kind's five.
  await t.ctx.db.query("update item_rows set active_at = now() - interval '10 days' where key = $1", [keys[2]]);
  const org = ada.principal.orgId;
  await t.ctx.db.query("insert into teams (id, org_id, name, slug) values ('team-qa', $1, 'QA', 'qa')", [org]);
  await t.ctx.db.query("insert into team_members (org_id, team_id, user_id) values ($3, 'team-qa', $1), ($3, 'team-qa', $2)", [ada.principal.userId, quinn.principal.userId, org]);
  return { ada, bo, keys, ws };
});

const env = (t: Awaited<ReturnType<typeof shop>>, who: { readonly principal: WidgetEnv['p'] }): WidgetEnv => ({ ctx: t.ctx, p: who.principal, inbox: () => Promise.reject(new Error('no inbox here')), day: '2026-12-17', once: memo() });
const read = async (e: WidgetEnv, spec: PanelSpec): Promise<PanelData> => {
  const got = await readPanel(e, spec);
  if ('missing' in got) throw new Error(got.missing);
  return got;
};

describe('an items panel', () => {
  test('counts what matches as each reader may see it, and lists every member of a team along a person, the idle at zero', async () => {
    const t = await shop();
    const { ada, bo, keys } = t.made;
    const open = { items: { query: 'kind: SW -class: done' } };
    expect((await read(env(t, ada), { source: open, view: { show: 'stat', total: 'count' } })).stat?.value).toBe(3);
    // A reader who may open none of them counts none.
    expect((await read(env(t, bo), { source: open, view: { show: 'stat', total: 'count' } })).stat?.value).toBe(0);

    const bars = await read(env(t, ada), { source: open, view: { show: 'hbars', x: 'holder', team: 'qa', values: { Nobody: 'Nobody holds it' } } });
    expect(bars.chart?.labels).toEqual(['ada', 'quinn', 'Nobody holds it']);
    expect(bars.chart?.series[0]?.values).toEqual([2, 0, 1]);

    const quiet = await read(env(t, ada), { source: open, view: { show: 'stacked-bars', x: 'holder', split: 'quiet', values: { Yes: 'Quiet', No: 'Moving' } } });
    expect(quiet.chart?.series.map((s) => [s.name, s.values])).toEqual(expect.arrayContaining([['Moving', [2, null]], ['Quiet', [null, 1]]]));

    const table = await read(env(t, ada), { source: { items: { query: 'kind: SW', fields: ['key', 'title', 'quiet', 'holder'], sort: [{ field: 'key' }] } }, view: { show: 'table', values: { Yes: 'Quiet', No: 'Moving' } } });
    expect(table.frame?.kept).toBe(3);
    expect(table.frame?.rows.map((r) => r.values)).toEqual([
      [{ title: keys[0], href: `/w/${t.made.ws}/work/${keys[0]}` }, 'Fix the till 1', 'Moving', ['ada']],
      [{ title: keys[1], href: `/w/${t.made.ws}/work/${keys[1]}` }, 'Fix the till 2', 'Moving', ['ada']],
      [{ title: keys[2], href: `/w/${t.made.ws}/work/${keys[2]}` }, 'Fix the till 3', 'Quiet', 'Nobody'],
    ]);

    // A light column the rows do not show is read for its dots, and a caption read from the first row is no column.
    const lit = await read(env(t, ada), { source: { items: { query: 'kind: SW', fields: ['key'], sort: [{ field: 'key' }] } }, view: { show: 'table', light: 'quiet', caption: 'title', tones: { Yes: 'warn' } } });
    expect(lit.caption).toBe('Fix the till 1');
    expect(lit.frame?.columns.map((c) => [c.id, c.tones])).toEqual([['key', undefined], ['quiet', { Yes: 'look' }]]);
    // A target on a chart the hub counts is each group's most of a number label.
    const goal = await read(env(t, ada), { source: open, view: { show: 'bars', x: 'holder', target: 'labels.goal' } });
    expect(goal.chart?.series.map((s) => s.name)).toEqual(['Items']);
    expect(goal.chart?.limits?.map((l) => l.name)).toEqual(['goal']);
  });

  test('says in place what it cannot read: a query that changes things, or a column it does not have', async () => {
    const t = await shop();
    expect(await readPanel(env(t, t.made.ada), { source: { items: { query: 'kind: SW | label: area=till' } }, view: { show: 'table' } })).toEqual({ missing: expect.stringContaining('a panel only reads') });
    expect(await readPanel(env(t, t.made.ada), { source: { items: { query: 'kind: SW', fields: ['colour'] } }, view: { show: 'table' } })).toEqual({ missing: expect.stringContaining('no column "colour"') });
    // A word read from a row is refused where the hub adds every item up.
    expect(await readPanel(env(t, t.made.ada), { source: { items: { query: 'kind: SW' } }, view: { show: 'stat', total: 'count', caption: 'title' } })).toEqual({ missing: expect.stringContaining('caption: title is read from a row, and this panel adds its rows up') });
  });
});
