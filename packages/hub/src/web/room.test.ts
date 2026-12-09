import { describe, expect, test } from 'bun:test';
import { awayAgents, groupRoom } from './room.ts';
import type { FloorRun } from '../floor/read.ts';
import type { Row } from '../tracking/read.ts';

const row = (key: string, over: Partial<Row> = {}): Row => ({ key, title: `Work ${key}`, state: 'building', class: 'in-progress', kind: 'shop/work', kindName: 'Work', workspace: 'shop', holders: [], labels: {}, updated: '2026-11-30', ...over });

describe("the Room's rows (VAN-5017)", () => {
  test('groups held items by who holds them, an agent run under its agent, the reader first', () => {
    const rows = [
      row('SHOP-1', { holders: ['avery@example.com'] }),
      row('SHOP-2', { holders: ['blake@example.com'] }),
      row('SHOP-3', { holders: ['blake@example.com'] }),
      row('SHOP-4', { holders: ['avery@example.com'], agent: 'shop on a laptop', agentFor: 'avery@example.com', run: 'shop on a laptop for avery@example.com working now', beats: true }),
      row('SHOP-5', { holders: ['avery@example.com', 'blake@example.com'] }),
    ];
    const members = groupRoom(rows, ['avery@example.com']);
    expect(members.map((m) => [m.kind, m.who, m.held.map((r) => r.key)])).toEqual([
      ['person', 'avery@example.com', ['SHOP-1', 'SHOP-5']],
      ['person', 'blake@example.com', ['SHOP-2', 'SHOP-3', 'SHOP-5']],
      ['agent', 'shop on a laptop', ['SHOP-4']],
    ]);
    expect(members[2]).toMatchObject({ for: 'avery@example.com', live: true });
  });

  test('without the reader among them, people and agents order by how much they hold, then by name', () => {
    const members = groupRoom([row('SHOP-1', { holders: ['casey@example.com'] }), row('SHOP-2', { holders: ['blake@example.com'] }), row('SHOP-3', { holders: ['blake@example.com'] })]);
    expect(members.map((m) => m.who)).toEqual(['blake@example.com', 'casey@example.com']);
  });

  test('a run whose claim no longer works it leaves the item with the people who hold it', () => {
    const members = groupRoom([row('SHOP-1', { holders: ['casey@example.com'], agent: 'shop on a laptop', resume: 'held for shop on a laptop to resume' })]);
    expect(members.map((m) => [m.kind, m.who])).toEqual([['person', 'casey@example.com']]);
  });
});

describe('agents that work elsewhere (VAN-5017)', () => {
  const run = (id: string, agent: string, over: Partial<FloorRun> = {}): FloorRun => ({ id, name: id, agent: { id: agent, name: agent, host: 'laptop', client: 'claude-code' }, person: { id: 'u1', name: 'Avery Example' }, state: 'working', live: true, item: { key: 'SHOP-1', workspace: 'shop', title: 'Ship it', state: 'building', class: 'in-progress' }, claimed: true, items: 1, last: { what: 'moved it', key: 'SW-1', workspace: 'w', at: '2026-12-01T10:00:00Z' }, started: '2026-12-01T09:00:00Z', heard: '2026-12-01T10:00:00Z', ended: null, stop: null, spend: null, asks: null, summary: null, resumed: false, ...over });

  test('an agent that worked here and holds nothing here shows the run it works in another space', () => {
    const here = [run('r1', 'shop', { state: 'finished', claimed: false })];
    const elsewhere = run('r2', 'shop', { item: { key: 'OPS-7', workspace: 'ops', title: 'Run the kit', state: 'building', class: 'in-progress' } });
    const away = awayAgents(here, [elsewhere], [], 'shop');
    expect(away.map((a) => [a.agent, a.for, a.run.item?.key])).toEqual([['shop on laptop', 'Avery Example', 'OPS-7']]);
  });

  test('an agent that holds something here, or works nowhere now, is not one of them', () => {
    const here = [run('r1', 'shop', { state: 'finished', claimed: false }), run('r3', 'ops', { state: 'finished', claimed: false })];
    const holder = { kind: 'agent' as const, who: 'shop on laptop', held: [] };
    expect(awayAgents(here, [run('r2', 'shop', { item: { key: 'OPS-7', workspace: 'ops', title: 'x', state: 'building', class: 'in-progress' } })], [holder], 'shop')).toEqual([]);
    expect(awayAgents(here, [run('r4', 'ops', { state: 'finished' })], [], 'shop')).toEqual([]);
  });
});
