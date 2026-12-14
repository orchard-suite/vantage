import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { FindingRow } from '../../../hub/src/web/records-room.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminRecords } from './admin-records.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => (e.textContent ?? '').trim());
const button = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;

const row = (o: Partial<FindingRow> = {}): FindingRow => ({ key: 'PIN-1', title: 'PW-1 looks stuck', href: '/w/pay/work/PIN-1', severity: 'high', detector: 'quiet-item', space: 'Pay', raised: '2026-12-01', days: 9, owner: 'tess@example.com', mine: false, move: '/api/v1/items/PIN-1/move', ...o });

const view = (o: Partial<ViewOf<'admin-records'>>): ViewOf<'admin-records'> => ({ kind: 'admin-records', tab: 'findings', tabs: [{ label: 'Findings', href: '/admin/records?tab=findings', current: true }], narrowed: null, admin: true, ...o });

describe('the Records and standards room', () => {
  test('a finding is assigned from its row, and only its owner is offered Dismiss', async () => {
    const sent = wire();
    const c = drawIn(<AdminRecords view={view({ findings: { sum: '1 open finding, 1 high.', rows: [row()], more: 0, assign: '/api/v1/items' } })} />).container;
    expect(texts(c, '.rr-meta')).toEqual(['PIN-1 · quiet-item · Pay · raised 2026-12-01, 9 days ago']);
    expect(button(c, 'Dismiss')).toBeUndefined();
    fireEvent.click(button(c, 'Assign'));
    fireEvent.change(c.querySelector('[aria-label="Who owns it"]')!, { target: { value: 'bob@example.com' } });
    fireEvent.submit(c.querySelector('[aria-label="Assign PIN-1"]')!);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/items', method: 'PUT', body: { item: 'PIN-1', owner: 'bob@example.com' } });
  });

  test("its owner dismisses it with a note", async () => {
    const sent = wire();
    const c = drawIn(<AdminRecords view={view({ findings: { sum: '', rows: [row({ mine: true, owner: null })], more: 0, assign: '/api/v1/items' } })} />).container;
    expect(texts(c, '.rr-owner')).toEqual(['Nobody owns it']);
    fireEvent.click(button(c, 'Dismiss'));
    fireEvent.change(c.querySelector('[aria-label="Why nothing is done"]')!, { target: { value: 'Paused on purpose.' } });
    fireEvent.submit(c.querySelector('[aria-label="Dismiss PIN-1"]')!);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/items/PIN-1/move', method: 'POST', body: { to: 'dismissed', note: 'Paused on purpose.' } });
  });

  test('a steward reads what it is narrowed to, and a kind that differs says how', () => {
    const c = drawIn(
      <AdminRecords
        view={view({
          tab: 'kinds',
          narrowed: 'Narrowed to what you lead: Payments.',
          kinds: { sum: '1 kind of work across 1 workspace.', groups: [{ base: 'work-item', line: '1 kind, 1 differing from what it builds on', kinds: [{ address: 'pay/work', name: 'Pay work', href: '/w/pay/flow/pay%2Fwork', stages: 'Open → Done', summary: '', nobody: false, gates: [], space: 'Pay', differs: 'Against the shipped work-item: adds Legal check', same: false, moved: 1 }] }] },
        })}
      />,
    ).container;
    expect(c.textContent).toContain('Narrowed to what you lead: Payments.');
    expect(texts(c, '.rr-differs')).toEqual(['Against the shipped work-item: adds Legal check']);
  });
});
