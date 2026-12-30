/** The Desk's queue groups what waits on the reader by what they must do, once each, the heaviest first in each lane (VAN-5017, VAN-5024). */
import { describe, expect, test } from 'bun:test';
import { upkeepBatches } from './upkeep.ts';
import type { Mine, MineList } from '../tracking/mine.ts';
import type { Row } from '../tracking/read.ts';
import type { MentionItem } from '../mentions.ts';
import { ageOf, asksSomething, deskQueue, firstWords } from './queue.ts';
import { heldJson, partsOf } from './held.ts';
import type { WaitingRecord } from '../decisions/rule.ts';
import { NO_WEIGHT, weighReached, type Weight } from './weight.ts';
import type { Load } from '../people/load.ts';

const none: MineList = { rows: [], total: 0 };
const load: Load = { userId: 'u', name: 'ada', email: null, open: 0, mirrored: 0, finished: 0, perWeek: 0, weeks: null, over: false, window: 1 };

const row = (key: string, updated: string, extra: Partial<Row> = {}): Row => ({ key, title: `Title of ${key}`, state: 'doing', class: 'in-progress', kind: 'shop/work', kindName: 'Work', workspace: 'shop', holders: [], labels: {}, tags: [], updated, created: updated, ...extra });

function mine(over: Partial<Mine> & { readonly waitRows?: readonly Row[]; readonly why?: Record<string, string[]>; readonly approvals?: string[] } = {}): Mine {
  const { waitRows = [], why = {}, approvals = [], ...rest } = over;
  return {
    owned: none,
    running: none,
    stopped: none,
    machine: none,
    start: none,
    waits: { ...none, holders: {} },
    watched: none,
    due: none,
    load,
    waiting: { rows: waitRows, total: waitRows.length, why, approvals, records: { rows: [], total: 0 }, conflicts: { rows: [], total: 0 }, insights: [] },
    ...rest,
  };
}

const mention = (id: string, text: string, at: string): MentionItem => ({ commentId: id, text, author: 'u2', authorLabel: 'Bob', workspace: 'shop', document: 'map', documentName: 'Shop map', record: null, view: null, targets: [], resolved: false, link: `/w/shop/map?c=${id}`, createdAt: new Date(at) });

describe('the Inbox queue', () => {
  test('a row for an item someone else filed names them, never the hub, and the reader\'s own names nobody (VAN-5039)', () => {
    const rows = [row('SW-1', '2026-11-30T10:00:00Z', { asker: 'bob@example.com' }), row('SW-2', '2026-11-30T11:00:00Z', { asker: 'ada@example.com' }), row('SW-3', '2026-11-30T12:00:00Z', { asker: 'bob@example.com', holders: ['cy@example.com'] })];
    const d = deskQueue({ mine: mine({ waitRows: rows, why: {}, approvals: [] }), me: 'ada@example.com', proposals: new Set(), insights: new Set(), mentions: [], orphan: [], freed: [], names: (s) => s });
    expect(Object.fromEntries(d.rows.map((r) => [r.key, [r.who, r.from]]))).toEqual({
      'SW-1': [{ kind: 'person', name: 'bob@example.com' }, 'bob@example.com'],
      'SW-2': [{ kind: 'hub' }, undefined],
      'SW-3': [{ kind: 'person', name: 'cy@example.com' }, 'bob@example.com'],
    });
  });

  test('sorts each thing into the lane of what the reader must do, lanes in order, the longest wait first among equals', () => {
    const m = mine({
      waitRows: [row('SW-1', '2026-11-30T10:00:00Z'), row('SW-2', '2026-11-30T12:00:00Z'), row('PROP-1', '2026-11-30T09:00:00Z', { state: 'proposed', class: 'not-started' }), row('SW-3', '2026-11-30T11:00:00Z')],
      why: { 'SW-1': ['answer its question'], 'SW-2': ['approve'], 'PROP-1': ['accept'], 'SW-3': ['answer its question'] },
      approvals: ['SW-2'],
      stopped: { rows: [row('SW-9', '2026-11-29T08:00:00Z', { agent: 'vantage on laptop-1', resume: 'held for vantage on laptop-1 to resume until 9:00' })], total: 1 },
      due: { rows: [row('SW-7', '2026-11-28T08:00:00Z', { due: { date: '2026-12-02', overdue: false, soon: true } }), row('SW-2', '2026-11-30T12:00:00Z')], total: 2 },
    });
    const withRecords: Mine = { ...m, waiting: { ...m.waiting, records: { rows: [{ id: 'adr:1', ref: 'SHOP-2001', title: 'Cache prices', workspace: 'shop', url: '/w/shop/decisions/SHOP-2001', updated: '2026-11-29', supersedes: null, promotion: null, revision: null, lead: 'Prices are cached for a day.', by: 'bob@example.com', registry: 'SHOP', batch: null, deciders: [] }], total: 1 }, conflicts: { rows: [{ number: 3, records: ['SHOP-2001', 'SHOP-2002'], way: 'amend', confidence: 'sure', declined: false, filed: '2026-11-30', url: '/conflicts/3', finder: { agent: 'vantage on laptop-1' } }], total: 1 } } };
    const d = deskQueue({ mine: withRecords, proposals: new Set(['PROP-1']), insights: new Set(), mentions: [mention('c1', 'Should the cache live a week?', '2026-11-30T13:00:00Z'), mention('c2', 'Nice picture, <@ada>.', '2026-11-30T14:00:00Z')], orphan: [row('SW-5', '2026-11-27T08:00:00Z')], freed: [], me: undefined, names: (s) => (s === 'shop' ? 'Shop' : s) });
    expect(d.rows.map((r) => [r.lane, r.form, r.id])).toEqual([
      // SW-2 is under way, so its approval comes before a plan change that starts nothing yet.
      ['approve', 'move', 'item:SW-2'],
      ['approve', 'proposal', 'item:PROP-1'],
      ['answer', 'question', 'item:SW-1'],
      ['answer', 'question', 'item:SW-3'],
      ['answer', 'mention', 'mention:c1'],
      ['decide', 'record', 'record:SHOP-2001'],
      ['decide', 'conflict', 'conflict:3'],
      ['check', 'orphan', 'check:SW-5'],
      ['check', 'due', 'check:SW-7'],
      ['check', 'stopped', 'check:SW-9'],
    ]);
    // A thing that waits twice shows once: SW-2 waits for approval and is due.
    expect(d.rows.filter((r) => r.key === 'SW-2')).toHaveLength(1);
    expect(d.counts).toEqual({ all: 7, decide: 2, approve: 2, answer: 3, do: 0, start: 0, check: 3 });
    // A mention that asks nothing waits under the Mentioned filter, not in the queue.
    expect(d.mentioned.map((r) => r.id)).toEqual(['mention:c2']);
    const rec = d.rows.find((r) => r.form === 'record')!;
    expect(rec).toMatchObject({ title: 'Prices are cached for a day.', who: { kind: 'person', name: 'bob@example.com' }, where: 'Shop', what: 'proposed record' });
    // The agent that filed a clash is its finder, never the hub.
    expect(d.rows.find((r) => r.form === 'conflict')).toMatchObject({ key: 'SHOP-2001', also: { key: 'SHOP-2002' }, who: { kind: 'agent', name: 'vantage on laptop-1', live: false } });
    expect(d.rows.find((r) => r.id === 'check:SW-9')).toMatchObject({ who: { kind: 'agent', name: 'vantage on laptop-1', live: false }, where: 'Shop, held for vantage on laptop-1 to resume until 9:00' });
    expect(d.rows.find((r) => r.id === 'item:SW-2')!.where).toBe('Shop, your turn: approve');
  });

  test('counts what it did not read past each page, and approvals from other systems wait under Approve', () => {
    const m = mine({ stopped: { rows: [], total: 4 } });
    const away: Mine = { ...m, elsewhere: { blueprint: 'it_approval', total: 3, rows: [{ key: 'orrery/run/r1', title: 'Apply: shop network', source: 'orrery', kind: 'action run', reason: undefined, url: undefined, round: undefined, needed: 2, approvedBy: ['bo@example.com'], requester: 'cy@example.com', requestedAt: '2026-11-30T17:48:00Z', actions: [] }] } };
    const args = { mine: away, proposals: new Set<string>(), insights: new Set<string>(), mentions: [], orphan: [], freed: [], me: undefined, names: (s: string) => s };
    const d = deskQueue(args);
    expect(d.rows.map((r) => [r.lane, r.form, r.key, r.where])).toEqual([['approve', 'approval', 'orrery', '1 of 2 approvals']]);
    expect(d.rows[0]!.keyHref).toBe('/approval?key=orrery%2Frun%2Fr1');
    const linked = deskQueue({ ...args, mine: { ...away, elsewhere: { ...away.elsewhere!, rows: [{ ...away.elsewhere!.rows[0]!, url: 'https://orrery.example.com/runs/r1' }] } } });
    expect(linked.rows[0]!.keyHref).toBe('https://orrery.example.com/runs/r1');
    expect(d.more).toBe(2 + 4);
    // The badge counts an ask it did not read, never a run that stopped.
    expect(d.counts.all).toBe(3);
  });

  test('puts the row that moves the most work first, an approval another system waits on before all', () => {
    const heavy: Weight = { score: 9, frees: 3, freed: [], urgency: 'now', milestone: { key: 'SW-50', title: 'Launch', url: '/w/shop/work/SW-50', date: '2026-12-12' } };
    const light: Weight = { score: 2, frees: 0, freed: [], urgency: null, milestone: null };
    const m = mine({ waitRows: [row('SW-1', '2026-11-20T10:00:00Z'), row('SW-2', '2026-11-30T10:00:00Z'), row('SW-4', '2026-11-30T10:00:00Z')], why: { 'SW-1': ['answer its question'], 'SW-2': ['answer its question'], 'SW-4': ['approve'] }, approvals: ['SW-4'] });
    const away: Mine = { ...m, elsewhere: { blueprint: 'it_approval', total: 1, rows: [{ key: 'orrery/run/r1', title: 'Apply: shop network', source: 'orrery', kind: 'action run', reason: undefined, url: undefined, round: undefined, needed: 1, approvedBy: [], requester: null, requestedAt: '2026-12-01T10:00:00Z', actions: [] }] } };
    const questions = new Map([['SW-2', { text: 'The mail tools failed, so I could not save the draft. Should I try again?', by: { kind: 'agent' as const, name: 'vantage on laptop-1', live: false }, working: false }], ['SW-1', { text: 'Which region?', by: { kind: 'agent' as const, name: 'vantage on laptop-1', live: true }, working: true }]]);
    const d = deskQueue({ mine: away, proposals: new Set(), insights: new Set(), mentions: [], orphan: [], freed: [], me: undefined, names: (s) => s, weights: new Map([['SW-2', heavy], ['SW-1', light], ['SW-4', heavy]]), questions });
    expect(d.rows.map((r) => r.id)).toEqual(['approval:orrery/run/r1', 'item:SW-4', 'item:SW-2', 'item:SW-1']);
    // The one who asked is who wants the answer; an agent that let go reads as stopped.
    expect(d.rows.find((r) => r.id === 'item:SW-2')).toMatchObject({ agent: 'stopped', who: { kind: 'agent', name: 'vantage on laptop-1' }, asks: 'The mail tools failed, so I could not save the draft.', weight: heavy });
    expect(d.rows.find((r) => r.id === 'item:SW-1')).toMatchObject({ agent: 'working', asks: 'Which region?' });
    expect(d.rows.find((r) => r.form === 'approval')!.weight).toBe(NO_WEIGHT);
  });

  test('a ruling that holds work leads the approvals, and still does from the stored row (VAN-0025)', () => {
    const record: WaitingRecord = { id: 'r1', ref: 'SHOP-2002', title: 'Orders go through a queue', workspace: 'shop', url: '/w/shop/decisions/SHOP-2002', updated: '2026-12-01T10:00:00Z', supersedes: null, promotion: null, revision: null, lead: 'Orders go through a queue.', by: null, registry: 'SHOP', batch: null, deciders: [] };
    const base = mine({ waitRows: [row('SW-4', '2026-11-30T10:00:00Z', { class: 'not-started' })], why: { 'SW-4': ['approve'] }, approvals: ['SW-4'] });
    const m: Mine = { ...base, waiting: { ...base.waiting, records: { rows: [record], total: 1 } } };
    const parts = { proposals: new Set<string>(), insights: new Set<string>(), mentions: [], orphan: [], freed: [], holds: new Map([['SHOP-2002', ['SW-9']]]) };
    for (const p of [parts, partsOf(heldJson(parts))]) {
      const d = deskQueue({ ...p, mine: m, me: undefined, names: (s) => s });
      expect(d.rows.slice(0, 2).map((r) => [r.lane, r.id, r.holds])).toEqual([['approve', 'record:SHOP-2002', ['SW-9']], ['approve', 'item:SW-4', undefined]]);
    }
  });

  test('an ask is as old as its wait, never as the last change to its item, and still is from the stored row', () => {
    const m = mine({ waitRows: [row('SW-1', '2026-12-01'), row('SW-2', '2026-12-01')], why: { 'SW-1': ['answer its question'], 'SW-2': ['approve'] }, approvals: ['SW-2'] });
    const parts = { proposals: new Set<string>(), insights: new Set<string>(), mentions: [], orphan: [], freed: [], since: new Map([['SW-1', '2026-11-29T15:04:00.000Z'], ['SW-2', '2026-12-01T18:30:00.000Z']]) };
    for (const p of [parts, partsOf(heldJson(parts))]) expect(new Map(deskQueue({ ...p, mine: m, me: undefined, names: (s) => s }).rows.map((r) => [r.key, r.at]))).toEqual(parts.since);
  });

  test('a proposal that says what it holds up leads the approvals, above an older one that holds nothing (VANW-6609)', () => {
    const m = mine({ waitRows: [row('SW-5', '2026-11-20T10:00:00Z', { class: 'not-started' }), row('SW-6', '2026-12-01T10:00:00Z', { class: 'not-started' })], why: { 'SW-5': ['approve'], 'SW-6': ['approve'] } });
    const proposalAsks = new Map([['SW-5', { changes: 2, adds: 2 }], ['SW-6', { changes: 1, adds: 1, holds: 'every agent stays on an older plugin' }]]);
    const d = deskQueue({ proposals: new Set(['SW-5', 'SW-6']), proposalAsks, insights: new Set<string>(), mentions: [], orphan: [], freed: [], mine: m, me: undefined, names: (s) => s });
    expect(d.rows.map((r) => [r.key, r.effort?.detail, r.holdsUp])).toEqual([['SW-6', 'adds 1 item', 'every agent stays on an older plugin'], ['SW-5', 'adds 2 items', undefined]]);
  });

  test('weighs an item by what it frees at any depth, each by how urgent it is, with the nearest milestone', () => {
    const at = (seed: string, id: string, depth: number, urgency: string | null) => ({ seed, id, depth, key: id, title: `Title of ${id}`, workspace: 'shop', urgency });
    const milestones = new Map([['B', { key: 'M-1', title: 'Launch', url: '/m1', date: '2026-12-20' }], ['C', { key: 'M-2', title: 'Beta', url: '/m2', date: '2026-12-10' }]]);
    const w = weighReached(['A', 'adr:1', 'Z'], [at('A', 'A', 0, 'later'), at('A', 'C', 2, null), at('A', 'B', 1, 'now'), at('adr:1', 'X', 1, 'High')], milestones, (ws, k) => `/w/${ws}/work/${k}`);
    expect(w.get('A')).toMatchObject({ score: 1 + 3 + 2, frees: 2, urgency: 'now', milestone: { key: 'M-2' } });
    expect(w.get('A')!.freed.map((f) => [f.key, f.depth, f.url])).toEqual([['B', 1, '/w/shop/work/B'], ['C', 2, '/w/shop/work/C']]);
    // A record has no row of its own: it weighs the items that name it.
    expect(w.get('adr:1')).toMatchObject({ score: 3, frees: 1, urgency: 'High' });
    // A seed the reader cannot see weighs nothing.
    expect(w.get('Z')).toMatchObject({ score: 0, frees: 0, milestone: null });
  });

  test('reads an ask and an age as a person says them', () => {
    expect(firstWords('The run is not finished: what is left is in its `last note`. Write what to do.')).toBe('The run is not finished: what is left is in its last note.');
    expect(firstWords('x'.repeat(120))).toHaveLength(90);
    // A shaped question leads with its ask: the first paragraph, its link by name, never its address (VAN-0010).
    expect(firstWords('**Approve the cache change:**\n[Run 12](https://ci.example.com/runs/12)\n\nIt moves the cache to Redis.')).toBe('Approve the cache change: Run 12');
    expect(asksSomething('Is a week right?')).toBe(true);
    expect(asksSomething('See the new box.')).toBe(false);
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect([ageOf('2026-12-01T11:48:00Z', now), ageOf('2026-12-01T09:00:00Z', now), ageOf('2026-11-27T12:00:00Z', now), ageOf('2026-12-01T12:00:00Z', now)]).toEqual(['12m', '3h', '4d', '1m']);
  });

  test('inside a lane, work in flight comes before the rest, and a move that starts new work comes last, however much each frees', () => {
    const heavy: Weight = { score: 9, frees: 3, freed: [], urgency: 'now', milestone: null };
    const m = mine({
      waitRows: [row('SW-5', '2026-11-30T10:00:00Z', { state: 'ready', class: 'not-started' }), row('SW-6', '2026-11-30T10:00:00Z')],
      why: { 'SW-5': ['start it'], 'SW-6': ['decide'] },
    });
    const withRecord: Mine = { ...m, waiting: { ...m.waiting, records: { rows: [{ id: 'adr:1', ref: 'SHOP-2001', title: 'Cache prices', workspace: 'shop', url: '/w/shop/decisions/SHOP-2001', updated: '2026-11-29', supersedes: null, promotion: null, revision: null, lead: 'Prices are cached for a day.', by: 'bob@example.com', registry: 'SHOP', batch: null, deciders: [] }], total: 1 } } };
    const d = deskQueue({ mine: withRecord, proposals: new Set(), insights: new Set(), mentions: [], orphan: [], freed: [], me: undefined, names: (s) => s, weights: new Map([['SW-5', heavy]]) });
    expect(d.rows.filter((r) => r.lane === 'decide').map((r) => r.id)).toEqual(['item:SW-6', 'record:SHOP-2001', 'item:SW-5']);
  });

  test('a move that is not an approval, such as a triage, waits under Decide, never under Approve (VANR-392)', () => {
    const m = mine({ waitRows: [row('REQ-1', '2026-11-30T10:00:00Z', { state: 'new', class: 'not-started' }), row('SW-4', '2026-11-30T09:00:00Z')], why: { 'REQ-1': ['triage'], 'SW-4': ['approve'] }, approvals: ['SW-4'] });
    const d = deskQueue({ mine: m, proposals: new Set(), insights: new Set(), mentions: [], orphan: [], freed: [], me: undefined, names: (s) => s });
    expect(d.rows.map((r) => [r.id, r.lane])).toEqual([['item:SW-4', 'approve'], ['item:REQ-1', 'decide']]);
  });

  test("a detector's cards fold into one row per space, so its first run never buries the other waits", () => {
    const card = (key: string, title: string): Row => row(key, '2026-12-08T10:00:00Z', { title, state: 'open', class: 'not-started' });
    const base = mine({ waitRows: [row('SW-4', '2026-11-30T09:00:00Z')], why: { 'SW-4': ['approve'] }, approvals: ['SW-4'] });
    const m: Mine = { ...base, waiting: { ...base.waiting, insights: [
      { workspace: 'shop', detector: 'no-outcome', total: 3, first: card('SWI-3', 'SW-9 serves no initiative'), keys: ['SWI-3', 'SWI-4', 'SWI-5'] },
      { workspace: 'shop', detector: 'now-unready', total: 1, first: card('SWI-7', 'SW-2 is planned for now but has no size'), keys: ['SWI-7'] },
    ] } };
    const d = deskQueue({ mine: m, proposals: new Set(), insights: new Set(), mentions: [], orphan: [], freed: [], me: undefined, names: (s) => s });
    expect(d.rows.filter((r) => r.lane === 'check').map((r) => [r.id, r.form, r.title])).toEqual([
      ['check:SWI-3', 'insight', 'SW-9 serves no initiative, and 2 more like it'],
      ['check:SWI-7', 'insight', 'SW-2 is planned for now but has no size'],
    ]);
    expect(d.rows.map((r) => r.id)).toContain('item:SW-4');
    // A batch act counts and reaches every finding a row stands for, not only the first of each group.
    expect(upkeepBatches(d.rows).map((b) => [b.form, b.n, b.act, b.keys])).toEqual([
      ['insight', 4, 'Dismiss all 4', ['SWI-3', 'SWI-4', 'SWI-5', 'SWI-7']],
    ]);
  });
});

