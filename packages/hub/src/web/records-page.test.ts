import { describe, expect, test } from 'bun:test';
import { approver, recordOrder, recordSteps, ruledByText } from './records-page.ts';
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

describe('the person on a record row', () => {
  const names = new Map([['avery@example.com', 'Avery Writer'], ['blake@example.com', 'Blake Owner']]);
  const row = (d: Partial<Decision>) => withNames(names, () => approver({ deciders: ['avery@example.com'], authors: ['avery@example.com'], owner: 'blake@example.com', accepted: null, waitsOn: null, ...d } as unknown as Decision));

  test('an accepted record shows who approved it, never who wrote or decided it', () => {
    expect(row({ status: 'accepted', accepted: { by: 'Blake Owner', userId: 'u-blake', via: null, at: '2026-12-01T00:00:00Z' } })).toEqual({ title: 'Approved by Blake Owner', faces: [{ id: 'u-blake', name: 'Blake Owner' }], text: 'Blake' });
  });

  test('one the hub never saw accepted shows its owner, and a proposed one who it waits on', () => {
    expect(row({ status: 'accepted' })?.title).toBe('Owned by Blake Owner');
    expect(row({ status: 'proposed', waitsOn: { rulers: ['blake@example.com'] } as unknown as Decision['waitsOn'] })?.title).toBe('Waits on Blake Owner');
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
