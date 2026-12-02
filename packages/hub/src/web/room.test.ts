import { describe, expect, test } from 'bun:test';
import { groupRoom } from './room.ts';
import type { Row } from '../tracking/read.ts';

const row = (key: string, over: Partial<Row> = {}): Row => ({ key, title: `Work ${key}`, state: 'building', class: 'in-progress', workspace: 'shop', holders: [], labels: {}, updated: '2026-11-30', ...over });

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
