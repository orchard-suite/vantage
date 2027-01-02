import { describe, expect, test } from 'bun:test';
import { filterOf, listed, NO_RECORD_FACTS, recordOrder, recordSteps, recordsView, ruledByText, signedBy } from './records-page.ts';
import { withNames } from './people.ts';
import { compareEditions } from './standard-data.ts';
import type { Decision } from '../decisions/types.ts';
import type { EditionBody, StandardLine } from '../standards/model.ts';

const rec = (ref: string, category: number, status: Decision['status'] = 'accepted'): Decision => ({ id: ref, ref, workspace: 'shop', category, status }) as unknown as Decision;

describe('stepping through records (J and K)', () => {
  const all = [rec('SHOP-3001', 3), rec('SHOP-1001', 1), rec('SHOP-3002', 3, 'proposed'), rec('SHOP-1002', 1)];
  const cats = [{ digit: 1 }, { digit: 3 }];

  test('the order is the list: what waits on the reader, then each category in the registry order', () => {
    expect(recordOrder(all, new Set(['SHOP-3002']), cats).map((d) => d.ref)).toEqual(['SHOP-3002', 'SHOP-1001', 'SHOP-1002', 'SHOP-3001']);
  });

  test('a record knows where it sits and the pages before and after it', () => {
    const order = recordOrder(all, new Set(), cats);
    expect(recordSteps(order, 'SHOP-1002')).toEqual({ at: 2, total: 4, prev: '/w/shop/decisions/SHOP-1001', next: '/w/shop/decisions/SHOP-3001' });
    expect(recordSteps(order, 'SHOP-1001')).toEqual({ at: 1, total: 4, next: '/w/shop/decisions/SHOP-1002' });
    expect(recordSteps([rec('SHOP-1001', 1)], 'SHOP-1001')).toBeUndefined();
  });
});

describe('finding a record', () => {
  const written = (ref: string, over: Partial<Decision> = {}): Decision =>
    ({ id: ref, ref, workspace: 'shop', category: 1, status: 'accepted', title: ref, decision: 'A store keeps its stock count.', context: '', consequences: '', design: '', alternatives: [], aliases: [], words: [], authors: [], deciders: [], updatedOn: '2026-12-01', decidedOn: '2026-12-01', owner: null, accepted: null, waitsOn: null, position: null, supersededBy: null, ...over }) as unknown as Decision;
  const all = [
    written('SHOP-1001', { title: 'Backups are snapshots' }),
    written('SHOP-1002', { decision: '1. Stock is counted at close.\n2. Keep a snapshot of each count.' }),
    written('SHOP-1003', { design: 'The nightly job takes the snapshot.' }),
    written('SHOP-1004', { alternatives: [{ option: 'A weekly snapshot', rejected: 'Too old by Friday.' }], status: 'deprecated' }),
    written('SHOP-1005'),
  ];
  const find = (q: Record<string, string>) => listed({ all, ruleable: new Set(), facts: NO_RECORD_FACTS, filter: filterOf(q) }, [{ digit: 1 }]);

  test('a word in any part of a record finds it, the title first, and says the part', () => {
    expect(find({ q: 'snapshots' }).map((h) => [h.record.ref, h.passages[0]?.where])).toEqual([['SHOP-1001', undefined], ['SHOP-1002', 'Decision, point 2'], ['SHOP-1003', 'Design'], ['SHOP-1004', 'Alternatives']]);
  });

  test('the page draws every record the search found, and its counts are of what each choice leaves', () => {
    const view = recordsView({ ws: { slug: 'shop' } as never, registries: [], current: { prefix: 'SHOP', name: 'Shop decisions', categories: [{ digit: 1, name: 'Stock' }] } as never, all, ruleable: new Set(), clashes: new Map(), facts: NO_RECORD_FACTS, filter: filterOf({ q: 'snapshot' }) });
    expect(view.list!.groups.flatMap((g) => g.rows.map((r) => r.ref))).toHaveLength(4);
    const status = view.list!.facets.find((f) => f.label === 'Status')!.links;
    expect(status.map((l) => [l.label, l.count])).toEqual([['All', 4], ['Accepted', 3], ['Deprecated', 1]]);
  });
});

describe('who signed a record', () => {
  const names = new Map([['avery@example.com', 'Avery Writer'], ['blake@example.com', 'Blake Owner']]);
  const row = (d: Partial<Decision>) => withNames(names, () => signedBy({ deciders: ['avery@example.com'], authors: ['avery@example.com'], owner: 'blake@example.com', accepted: null, waitsOn: null, ...d } as unknown as Decision));

  test('says who approved it, owns it, or has it waiting, never who wrote it', () => {
    expect(row({ status: 'accepted', accepted: { by: 'Blake Owner', userId: 'u-blake', via: null, at: '2026-12-01T00:00:00Z' } })).toBe('Approved by Blake Owner');
    expect(row({ status: 'accepted' })).toBe('Owned by Blake Owner');
    expect(row({ status: 'proposed', waitsOn: { rulers: ['blake@example.com'] } as unknown as Decision['waitsOn'] })).toBe('Waits on Blake Owner');
    expect(row({ status: 'proposed', owner: null })).toBeUndefined();
  });
});

describe('who rules a space, as its records header says it', () => {
  test('names up to two rulers, then how many more, and says when no policy names one', () => {
    expect(ruledByText({ people: ['avery@example.com'], by: 'the default' })).toBe('Approved by avery');
    expect(ruledByText({ people: ['avery@example.com', 'blake@example.com', 'casey@example.com'], by: 'the default' })).toBe('Approved by avery, blake, and 1 more');
    expect(ruledByText({ people: [], by: 'the default' })).toBe('Approved by: admins');
  });
});

describe('comparing two editions of a standard', () => {
  const line = (record: string, binding: string, words: string): StandardLine => ({ record, ref: record, title: words, area: 'Data', workspace: 'shop', from: 'shop', path: [], position: { line: words, binding, binds: ['people'], locked: false, reach: { below: true, facets: [], paths: [] }, enforced_by: [], checked_by: [] } });
  const body = (lines: StandardLine[]): EditionBody => ({ lines, packs: [], exceptions: [], pages: [] });

  test('says each line added, removed, or changed in its words or binding word, old to new', () => {
    const older = body([line('SHOP-1', 'must', 'Releases are signed'), line('SHOP-2', 'should', 'Runs log their cost'), line('SHOP-3', 'may', 'Owners accept their own records')]);
    const newer = body([line('SHOP-1', 'must', 'Releases are signed'), line('SHOP-2', 'must', 'Runs log their cost'), line('SHOP-4', 'should', 'Tests run where code lands')]);
    expect(compareEditions(older, newer)).toEqual([
      { change: 'changed', ref: 'SHOP-2', workspace: 'shop', before: { binding: 'should', line: 'Runs log their cost' }, after: { binding: 'must', line: 'Runs log their cost' } },
      { change: 'added', ref: 'SHOP-4', workspace: 'shop', after: { binding: 'should', line: 'Tests run where code lands' } },
      { change: 'removed', ref: 'SHOP-3', workspace: 'shop', before: { binding: 'may', line: 'Owners accept their own records' } },
    ]);
  });
});
