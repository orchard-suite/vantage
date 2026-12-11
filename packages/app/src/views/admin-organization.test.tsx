import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { OrgCore } from '../../../hub/src/web/organization.ts';
import { drawIn } from '../testing/frame.tsx';
import { withWire } from '../testing/wire.ts';
import { AdminOrganization } from './admin-organization.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => (e.textContent ?? '').trim());

const core = (o: Partial<OrgCore> = {}): OrgCore => ({
  tab: 'scope',
  tabs: [
    { id: 'scope', label: 'This area', href: '/admin/organization?scope=finance', current: true },
    { id: 'rules', label: 'Who sets the rules', href: '/admin/organization?scope=finance&tab=rules', current: false },
    { id: 'move', label: 'Move things', href: '/admin/organization?scope=finance&tab=move', current: false },
  ],
  show: 'all',
  filters: [
    { id: 'all', label: 'All', href: '/admin/organization?scope=finance', on: true },
    { id: 'nospace', label: 'Programs with no space', n: 1, href: '/admin/organization?scope=finance&show=nospace', on: false },
  ],
  tree: [
    { id: 'harbor', name: 'Harbor', kind: 'organization', depth: 0, spaces: 2, spend: '$12', tone: 'ok', href: '/admin/organization?scope=harbor', current: false },
    { id: 'finance', name: 'Finance', kind: 'department', depth: 1, steward: 'fay@example.com', spaces: 2, spend: '$12', tone: 'warn', href: '/admin/organization?scope=finance', current: true },
  ],
  treeNone: 'No area here matches.',
  node: {
    id: 'finance',
    name: 'Finance',
    kind: 'department',
    crumbs: [{ name: 'Harbor', href: '/admin/organization?scope=harbor' }],
    steward: 'Steward fay@example.com',
    counts: '2 spaces · 2 programs',
    looks: 1,
    say: '1 person or team authors its 2 spaces, and 1 more only read.',
    grid: {
      spaces: [
        { slug: 'fin', name: 'Fin' },
        { slug: 'pay', name: 'Pay' },
      ],
      rows: [
        { who: 'ada@example.com', what: 'person, Platform admin', roles: ['author', 'author'] },
        { who: 'bob@example.com', what: 'person', viewAs: { id: 'u2', name: 'Bob' }, roles: ['', 'viewer'] },
      ],
      more: '',
    },
    spend: { total: '$12.00', lines: [{ name: 'Nightly triage · pay', amount: '$12.00', pct: 100, line: '30 runs, none failed' }] },
    findings: [{ title: '1 program has no space', detail: 'Ledger', href: '/admin/organization?scope=finance&show=nospace', tone: 'warn' }],
  },
  ...o,
});

describe('the Organization room', () => {
  test('draws the tree beside the scope it opens, with its access grid, spend, and looks', () => {
    const c = drawIn(<AdminOrganization view={{ kind: 'admin-organization', org: core() }} />).container;
    expect(texts(c, '.org-rows a[aria-current=page] .org-name b')).toEqual(['Finance']);
    expect(c.querySelector('.org-rows li:nth-child(2) .org-dot.warn')?.getAttribute('aria-label')).toBe('Needs a look');
    expect(texts(c, '.org-node > h2')).toEqual(['Finance']);
    expect(texts(c, '.org-grid thead th')).toEqual(['Who', 'Fin', 'Pay']);
    expect(texts(c, '.org-grid tbody tr:nth-child(2) td')).toEqual(['·', 'V']);
    expect(c.querySelectorAll('.org-grid .va-start')).toHaveLength(1);
    expect(texts(c, '.org-spend b')).toEqual(['Nightly triage · pay']);
    expect(texts(c, '.org-looks li.warn b')).toEqual(['1 program has no space']);
  });

  test('a steward sees the narrowed line, and a move tab lists recent moves with Undo', () => {
    const v: ViewOf<'admin-organization'> = {
      kind: 'admin-organization',
      org: core({ tab: 'move', narrowed: 'You read the 1 area you lead.' }),
      move: { spaces: [{ slug: 'pay', name: 'Pay' }], recent: [{ id: 'r1', message: 'Payments took over checkout', by: 'ada@example.com', at: '2026-12-10T15:00:00Z', undone: false, moves: '1 thing' }] },
    };
    const c = drawIn(<AdminOrganization view={v} />).container;
    expect(c.textContent).toContain('You read the 1 area you lead.');
    expect(c.querySelector('.org-split')).toBeNull();
    expect(texts(c, '.org-moved b')).toEqual(['Payments took over checkout']);
    expect(texts(c, '.org-moved button')).toEqual(['Undo']);
  });
});
