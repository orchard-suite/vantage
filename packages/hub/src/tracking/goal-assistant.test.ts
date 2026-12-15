/**
 * A person's assistant keeps their goals through MCP alone, with the calls
 * guide#goals gives (VAN-3085): find them by base, read the goals above
 * them and the workspace's year, measure, note with where it came from,
 * attach evidence, review, move at year end, and start next year's draft.
 */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';

const goals = world(async (t) => {
  const ada = await t.bearer('ada');
  const hub = await agent(t, ada.headers);
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const team = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Checkout Team' }) })).body as { slug: string }).slug;
  // A space keeps one goal kind (VAN-3103): the team's goals live in a space of their own, and the person's build on them here.
  const teamGoals = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Team goals space' }) })).body as { slug: string }).slug;
  await hub.call('vantage_write', { writes: [{ address: `${ws}/department-goals`, text: 'title: Department goals\nkind: { prefix: DEPT, name: Department goals, base: goal }\nviews: []\n' }] });
  await hub.call('vantage_write', { writes: [{ address: `${teamGoals}/team-goals`, text: 'title: Team goals\nkind: { prefix: TEAM, name: Team goals, base: goal }\nviews: []\n' }] });
  // A kind built on a kind built on goal: base: goal still finds it.
  await hub.call('vantage_write', { writes: [{ address: `${team}/my-goals`, text: 'title: My goals\nkind: { prefix: MY, name: My goals, base: TEAM }\nviews: []\n' }] });
  await hub.call('vantage_write', { writes: [{ address: `${team}/work`, text: 'title: Work\nkind: { prefix: SW, name: Shop work, base: work-item, labels: [{ name: year, type: number }] }\nviews: []\n' }] });
  const goal = (title: string, year: number, more = ''): string => `---\ntitle: ${title}\nowner: ada@example.com\nlabels:\n  year: ${year}\n${more}---\n\n${title}.\n`;
  await hub.call('vantage_write', { writes: [{ address: 'DEPT', text: goal('Ship faster', 2026, '  weight: 100\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'DEPT', text: goal('Ship safely', 2027, '  weight: 100\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'MY', text: goal('Deploy daily', 2026, '  baseline: 0\n  target: 10\n  unit: deploys a week\nparent: ADA-1\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: Cut the build time\n---\n\nBody.\n' }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: Not a goal\nowner: ada@example.com\nlabels:\n  year: 2026\n---\n\nBody.\n' }] });
  return { ada, team };
});

async function seeded() {
  const t = await goals();
  const { ada, team } = t.made;
  const hub = await agent(t, ada.headers);
  const item = (actions: object[]) => hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions } });
  return { hub, team, item };
}

describe("an assistant keeps a person's goals", () => {
  test('finds them by base at any depth, and reads the space year with progress', async () => {
    const { hub, team } = await seeded();
    const mine = await hub.call('vantage_outline', { address: '?base: goal owner: me label: year=2026' });
    expect(mine).toContain('MY-1');
    expect(mine).toContain('ADA-1');
    expect(mine).not.toContain('MY-3');
    expect(mine).not.toContain('ADA-2');
    const there = await hub.call('vantage_outline', { address: `?base: goal workspace: ${team} label: year=2026` });
    expect(there).toContain('MY-1');
    expect(there).not.toContain('ADA-1');
    expect(await hub.call('vantage_outline', { address: '?base: milestone' })).toContain('0 items');
    const refused = await hub.attempt('vantage_outline', { address: '?base: DEPT' });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('kind: DEPT');
    const year = await hub.call('vantage_outline', { address: `${team}#goals:2026` });
    expect(year).toContain(`${team} goals for 2026: 1 in`);
    expect(year).toMatch(/MY-1 {2}draft {2}Deploy daily .*part of ADA-1/);
    expect(await hub.call('vantage_read', { addresses: [`${team}#goals:2026`] })).toContain('MY-1');
    expect(await hub.call('vantage_outline', { address: team })).toContain(`${team}#goals:`);
    const wrong = await hub.attempt('vantage_outline', { address: `${team}#nowhere` });
    expect(wrong.isError).toBe(true);
    expect(wrong.text).toContain(`${team}#goals:`);
  });

  test('measures, notes from a place, attaches evidence, reviews, moves at year end, and drafts next year under its parent', async () => {
    const { hub, team, item } = await seeded();
    expect(await hub.call('vantage_read', { addresses: ['MY-1'] })).toContain('ADA-1');
    await item([{ item: 'MY-1', move: 'active' }]);
    await item([{ item: 'MY-2', link: { rel: 'toward', target: 'MY-1' } }]);
    await item([{ item: 'MY-1', measure: 6, note: 'Six a week since the new pipeline.' }]);
    await item([{ item: 'MY-1', note: 'Talked it through at the one to one.', from: 'https://notes.example.com/one-to-one' }]);
    expect(await item([{ item: 'MY-1', attach: { name: 'deploys.csv', data: Buffer.from('week,deploys\n1,6\n').toString('base64'), contentType: 'text/csv' } }])).toContain('MY-1');
    const review = await hub.call('vantage_read', { addresses: ['MY-1#measure', 'MY-1#notes', 'MY-1#toward', 'MY-1#files'] });
    expect(review).toContain('Six a week since the new pipeline.');
    expect(review).toContain('https://notes.example.com/one-to-one');
    expect(review).toContain('MY-2');
    expect(review).toContain('deploys.csv');
    expect(await hub.call('vantage_outline', { address: `${team}#goals:2026` })).toContain('60% (60% attributed by measure, 0% attested)');
    const refused = await hub.attempt('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'MY-1', move: 'missed' }] } });
    expect(refused.text).toContain('note');
    await item([{ item: 'MY-1', move: 'missed', note: 'Six of ten: the pipeline came late in the year.' }]);
    await hub.call('vantage_write', { writes: [{ address: 'MY', text: '---\ntitle: Deploy on demand\nowner: ada@example.com\nlabels:\n  year: 2027\n  target: 10\nparent: ADA-2\n---\n\nNext year.\n' }] });
    const next = await hub.call('vantage_outline', { address: `${team}#goals:2027` });
    expect(next).toMatch(/MY-4 {2}draft {2}Deploy on demand .*part of ADA-2/);
  });
});
