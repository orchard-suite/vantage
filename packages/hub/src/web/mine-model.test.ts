import { describe, expect, test } from 'bun:test';
import { NO_WEIGHT } from '../desk/weight.ts';
import type { DeskRow } from '../desk/queue.ts';
import type { Row } from '../tracking/read.ts';
import { layOut, type MineInput } from './mine-model.ts';
import type { MineSprint } from './sprint-lines.ts';
import { mineList } from './mine-list.ts';

const item = (key: string, cls: Row['class'], extra: Partial<Row> = {}): Row => ({ key, kind: 'shop/sw', kindName: 'Shop work', title: `Item ${key}`, state: cls === 'in-progress' ? 'Building' : 'Ready', class: cls, workspace: 'shop', holders: [], labels: {}, tags: [], updated: '2026-12-01', created: '2026-12-01', ...extra });
const ask = (key: string): DeskRow => ({ id: `a-${key}`, lane: 'answer', form: 'question', key, keyHref: '/', title: `Ask ${key}`, what: 'question', who: { kind: 'hub' }, where: 'Shop', at: '2026-12-01', href: '/', weight: NO_WEIGHT });
const freed = (key: string): DeskRow => ({ ...ask(key), id: `f-${key}`, lane: 'check', form: 'freed', weight: { ...NO_WEIGHT, frees: 2 } });

const input = (over: Partial<MineInput> = {}): MineInput => ({
  asks: [ask('SW-1')],
  freed: [freed('SW-2')],
  running: [item('SW-3', 'in-progress', { agent: 'Builder' })],
  stopped: [item('SW-4', 'in-progress', { agent: 'Builder' })],
  due: [],
  open: [
    item('SW-1', 'in-progress'),
    item('SW-3', 'in-progress'),
    item('SW-5', 'in-progress', { state: 'In review' }),
    item('SW-6', 'in-progress', { state: 'Verifying', holders: ['bob@example.com'] }),
    item('SW-7', 'in-progress', { holders: ['ada@example.com'] }),
    item('SW-8', 'not-started', { labels: { horizon: 'now', size: 'M' } }),
    item('SW-9', 'not-started', { labels: { horizon: 'next' } }),
    item('SW-10', 'not-started', { workspace: 'beacon' }),
  ],
  me: ['ada@example.com'],
  sprints: [],
  orchestrate: '/orchestrate',
  programOf: (w) => (w === 'beacon' ? 'Beacon' : 'Shop'),
  pile: { total: 40, sample: 1, lacks: { size: 1, area: 0, horizon: 1 }, by: [{ name: 'Beacon', n: 1 }], perWeek: 4 },
  ...over,
});

const keys = (c: ReturnType<typeof layOut>[number]): string[] => c.groups.flatMap((g) => g.rows.map((r) => r.key));

describe('My work', () => {
  test('lays out Now, This week, Next, and Later from state and the horizon, each item once', () => {
    const [now, week, next, later] = layOut(input(), 'when');
    expect([now?.title, week?.title, next?.title, later?.title]).toEqual(['Now', 'This week', 'Next', 'Later']);
    expect(now?.groups.map((g) => g.title)).toEqual(['Your move', 'Started outside a sprint']);
    expect(keys(now!)).toEqual(['SW-1', 'SW-5', 'SW-6', 'SW-3', 'SW-7']);
    expect(keys(week!)).toEqual(['SW-2', 'SW-4', 'SW-8']);
    expect(week?.groups.find((g) => g.title === 'Ready now')?.rows[0]?.size).toBe('M');
    expect(keys(next!)).toEqual(['SW-9']);
    expect(later?.hint).toBe('the backlog, by priority');
    expect(later?.n).toBe(40);
    expect(later?.pile?.lacks).toEqual({ size: 1, area: 0, horizon: 1 });
    expect(later?.pile?.ask).toContain('40 items');
  });

  test('raises two or more items in review as one cluster with one act, and lists a single one in place', () => {
    const now = layOut(input(), 'when')[0]!;
    const started = now.groups.find((g) => g.id === 'now:started');
    expect(started?.cluster?.keys).toEqual(['SW-5', 'SW-6']);
    expect(started?.cluster?.ask).toContain('SW-5, SW-6');
    expect(now.n).toBe(5);
    const one = layOut(input({ open: [item('SW-5', 'in-progress', { state: 'In review' })] }), 'when')[0]!;
    expect(one.groups.some((g) => g.cluster)).toBe(false);
    expect(keys(one)).toContain('SW-5');
  });

  test('puts a sprint\'s work in its sprint, asks of the reader first with their act, so no item shows twice', () => {
    const sprint = (key: string, state: MineSprint['state'], rows: MineSprint['rows']): MineSprint => ({ key, title: `Sprint ${key}`, href: `/w/shop/work/${key}`, state, facts: 'Shop · Day 2 of 7', held: rows.length, you: rows.filter((r) => r.group === 'you').length, rows });
    const row = (key: string, group: MineSprint['rows'][number]['group'], extra: Partial<MineSprint['rows'][number]> = {}) => ({ key, title: `Item ${key}`, href: `/w/shop/work/${key}`, group, ...extra });
    const sprints = [sprint('SW-50', 'running', [row('SW-3', 'building'), row('SW-1', 'you', { act: 'answer' as const }), row('SW-60', 'you', { note: 'Waits on your approval' })]), sprint('SW-51', 'draft', [row('SW-9', 'ready'), row('SW-8', 'ready')])];
    const [now, week, next] = layOut(input({ sprints }), 'when');
    const run = now!.groups[0]!;
    expect(run.rows.map((r) => [r.key, r.act?.text])).toEqual([['SW-1', 'Answer'], ['SW-60', 'Approve'], ['SW-3', undefined]]);
    expect(now!.groups.map((g) => g.id)).toEqual(['now:SW-50', 'now:started']);
    expect(keys(week!)).not.toContain('SW-8');
    expect(next!.groups.map((g) => [g.id, g.rows.map((r) => r.key)])).toEqual([['next:SW-51', ['SW-9', 'SW-8']]]);
    const all = [now, week, next].flatMap((c) => keys(c!));
    expect(new Set(all).size).toBe(all.length);
  });

  test("lays out by whose move: the reader's, their agents', someone else's, and nobody's", () => {
    const [yours, agents, others, nobody] = layOut(input(), 'move');
    expect(keys(yours!)).toEqual(['SW-1', 'SW-2', 'SW-7']);
    expect(keys(agents!)).toEqual(['SW-3', 'SW-4']);
    expect(others?.cluster?.keys).toEqual(['SW-5', 'SW-6']);
    expect(keys(others!)).toEqual([]);
    expect(keys(nobody!)).toEqual(['SW-8', 'SW-9', 'SW-10']);
  });

  test('lays out a column for each program, the busiest first', () => {
    const cols = layOut(input(), 'program');
    expect(cols.map((c) => c.title)).toEqual(['Shop', 'Beacon']);
    expect(cols[0]?.groups.map((g) => g.title)).toEqual(['In flight', 'Ready']);
    expect(cols[1]?.groups.map((g) => g.title)).toEqual(['Not started']);
  });
});

describe('My work as one list', () => {
  test('puts every row in a group under every lens, so a lens switch drops none into None', () => {
    const l = mineList(input(), 'when');
    const ids = (lens: string) => new Set(l.source.groupings.find((g) => g.id === lens)!.groups.map((g) => g.id));
    for (const lens of ['when', 'move', 'program']) for (const r of l.source.rows) expect(ids(lens).has(r.groups[lens] ?? '')).toBe(true);
    expect(l.source.rows.find((r) => r.key === 'SW-10')?.groups['when']).toBe('later');
    expect(l.cards).toEqual({ move: 3, coming: 2, all: 10 });
  });
});
