import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminData } from './admin-lifecycle.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => (e.textContent ?? '').trim());

const view: ViewOf<'admin-data'> = {
  kind: 'admin-data',
  sum: '1 archived workspace keeps 2.0 MB; the archived one has no purge date.',
  keeps: [{ what: 'Deleted workspaces', keep: '7 days, then purged with everything in them.', by: 'The nightly purge' }],
  spaces: {
    total: '2.0 MB',
    rows: [
      {
        slug: 'harbor',
        name: 'Harbor',
        href: '/admin/workspaces/harbor',
        state: 'archived',
        since: '2026-12-01T09:00:00Z',
        size: '2.0 MB',
        holds: '4 items, 1 document',
        purge: 'None: kept until someone deletes it',
        tone: 'warn',
        acts: [
          { label: 'Restore', url: '/api/v1/admin/workspaces/harbor/restore', tone: 'primary' },
          { label: 'Delete', url: '/api/v1/admin/workspaces/harbor/disable', tone: 'danger', confirm: 'Delete Harbor?' },
        ],
      },
    ],
  },
  sweeps: [
    { id: 'cleanup', title: 'Cleanup', when: 'Each night, on its own.', frees: ['3 finished jobs'], label: 'Clean up now', body: { what: 'cleanup' }, confirm: 'Clean up now?' },
    { id: 'purge', title: 'Purge', when: 'Each night, on its own.', frees: ['No deleted workspace is past its purge date.'], label: 'Purge now', body: { what: 'purge' }, confirm: 'Purge now?' },
  ],
  url: '/api/v1/admin/retention/run',
  restores: [],
};

describe('the Data lifecycle room', () => {
  test('shows each space with its size and purge date, and each sweep with what it frees before its button', async () => {
    const sent = wire();
    window.confirm = () => true;
    const c = drawIn(<AdminData view={view} />).container;
    expect(texts(c, '.lc-keeps dt')).toEqual(['Deleted workspaces']);
    expect(texts(c, '.lc-size b')).toEqual(['2.0 MB']);
    expect(texts(c, '.lc-purge span')).toEqual(['None: kept until someone deletes it']);
    expect(texts(c, '.lc-sweep li')).toEqual(['3 finished jobs', 'No deleted workspace is past its purge date.']);
    expect(c.querySelector('.lc-restores')).toBeNull();
    fireEvent.click([...c.querySelectorAll('.lc-sweep button')].find((b) => b.textContent === 'Clean up now')!);
    await settle();
    expect(sent.at(-1)).toMatchObject({ method: 'POST', url: '/api/v1/admin/retention/run', body: { what: 'cleanup' } });
    fireEvent.click([...c.querySelectorAll('.lc-space button')].find((b) => b.textContent === 'Restore')!);
    await settle();
    expect(sent.at(-1)).toMatchObject({ method: 'POST', url: '/api/v1/admin/workspaces/harbor/restore' });
  });
});
