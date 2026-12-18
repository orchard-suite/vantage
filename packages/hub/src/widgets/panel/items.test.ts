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
import { ITEM_FIELDS } from './items.ts';
import { replaceScopes } from '../../scopes/repo.ts';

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
  test('sorts its rows by every column it has, either way', async () => {
    const t = await shop();
    const { ada, keys } = t.made;
    // The first entered its state long ago, so it is the oldest by since.
    await t.ctx.db.query("update item_rows set state_since = now() - interval '30 days', labels = labels || '{\"points\": \"5\"}' where key = $1", [keys[0]]);
    for (const field of [...ITEM_FIELDS, 'labels.points']) {
      for (const desc of [false, true]) {
        const got = await readPanel(env(t, ada), { source: { items: { query: 'kind: SW', sort: [{ field, desc }] } }, view: { show: 'table', rows: 3 } });
        if ('missing' in got) throw new Error(`${field} ${desc ? 'desc' : 'asc'}: ${got.missing}`);
        expect(got.frame?.kept).toBe(3);
        expect(got.frame?.rows.length).toBe(3);
      }
    }
    const keyOf = (d: PanelData): unknown[] => d.frame!.rows.map((r) => r.key);
    expect(keyOf(await read(env(t, ada), { source: { items: { query: 'kind: SW', sort: [{ field: 'since' }] } }, view: { show: 'table', rows: 3 } }))[0]).toBe(keys[0]);
    expect(keyOf(await read(env(t, ada), { source: { items: { query: 'kind: SW', sort: [{ field: 'since', desc: true }] } }, view: { show: 'table', rows: 3 } }))[2]).toBe(keys[0]);
    expect(keyOf(await read(env(t, ada), { source: { items: { query: 'kind: SW', sort: [{ field: 'key', desc: true }] } }, view: { show: 'table', rows: 3 } }))).toEqual([...keys].reverse());
    // A person column sorts by the name it shows: the held two come before nobody.
    expect(keyOf(await read(env(t, ada), { source: { items: { query: 'kind: SW', sort: [{ field: 'holder' }] } }, view: { show: 'table', rows: 3 } }))[2]).toBe(keys[2]);
  });

  test('a team the catalog tree names lists the members of the hub teams its identity groups make', async () => {
    const t = await shop();
    const { ada } = t.made;
    const org = ada.principal.orgId;
    const pat = await t.bearer('pat');
    await t.ctx.db.query("insert into teams (id, org_id, name, slug, external_group) values ('team-quality', $1, 'Quality (Shop)', 'quality-shop', 'Quality (Shop)')", [org]);
    await t.ctx.db.query("insert into team_members (org_id, team_id, user_id) values ($2, 'team-quality', $1)", [pat.principal.userId, org]);
    await replaceScopes(t.ctx.db, org, 'catalog', [
      { id: 'department:shop', name: 'Shop', kind: 'department', facets: [], profile: {}, topics: {} },
      { id: 'team:quality', name: 'Quality', kind: 'team', parent: 'department:shop', facets: [], profile: {}, topics: {}, groups: ['Quality (Shop)'] },
    ]);
    const open = { items: { query: 'kind: SW -class: done' } };
    for (const team of ['quality', 'team:quality']) {
      const bars = await read(env(t, ada), { source: open, view: { show: 'hbars', x: 'holder', team } });
      expect(bars.chart?.labels).toEqual(['pat', 'ada', 'Nobody']);
      expect(bars.chart?.series[0]?.values).toEqual([0, 2, 1]);
    }
    // An owner named the same way is that team, in a write and in the query a panel reads.
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Check the till', owner: 'team:quality' }, 'p4');
    expect((await read(env(t, ada), { source: { items: { query: 'owner: team:quality' } }, view: { show: 'stat', total: 'count' } })).stat?.value).toBe(1);
    // The hub's own team by its slug still reads as before.
    expect((await read(env(t, ada), { source: open, view: { show: 'hbars', x: 'holder', team: 'quality-shop' } })).chart?.labels).toEqual(['pat', 'ada', 'Nobody']);
    // A name neither the hub's teams nor the tree's has is refused, saying where teams are read.
    expect(await readPanel(env(t, ada), { source: open, view: { show: 'hbars', x: 'holder', team: 'nobody-here' } })).toEqual({ missing: expect.stringContaining('no team "nobody-here"') });
  });
});
