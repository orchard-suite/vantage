import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { KeysModel } from '../../../hub/src/web/keys-room.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminKeys } from './admin-keys.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => (e.textContent ?? '').trim());
const tabs = (on: KeysModel['tab']): KeysModel['tabs'] => (['tokens', 'secrets', 'links', 'rekey'] as const).map((id) => ({ id, label: id, href: `/admin/keys?tab=${id}`, current: id === on }));
const view = (m: Omit<KeysModel, 'tabs' | 'sum'>): ViewOf<'admin-keys'> => ({ kind: 'admin-keys', tabs: tabs(m.tab), sum: '2 tokens can call the hub, 1 with no end date.', ...m });

describe('the Keys and secrets room', () => {
  test('a token with no end says so; Preview shows what a default end dates and who is told, then Save sends it', async () => {
    const plan = { dryRun: true, days: 90, keepJobs: false, ends: '2027-03-10', tokens: [{ id: 't1', name: 'deploy script', maker: 'bob@example.com', job: false }], makers: [{ id: 'u2', label: 'bob@example.com', n: 1 }], kept: [] };
    const sent = wire(() => plan);
    const v = view({
      tab: 'tokens',
      tokens: {
        days: null,
        keepJobs: false,
        policy: 'A new token never ends unless its maker picks a date.',
        forever: 1,
        rows: [
          { id: 't1', name: 'deploy script', what: 'Acts as its maker', maker: 'bob@example.com', reach: 'All its maker may do', tone: 'warn' },
          { id: 't2', name: 'release key', what: 'Signs in Release helper', maker: 'ada@example.com', reach: 'Every workspace, viewer', ends: '2027-01-09', seen: '2026-12-09T15:00:00Z', tone: '' },
        ],
      },
    });
    const c = drawIn(<AdminKeys view={v} />).container;
    expect(texts(c, '.ky-token .pill.warn')).toEqual(['No end date']);
    fireEvent.change(c.querySelector('#ky-days')!, { target: { value: '90' } });
    fireEvent.submit(c.querySelector('#ky-days')!.closest('form')!);
    await settle();
    expect(sent.at(-1)).toMatchObject({ method: 'POST', url: '/api/v1/admin/token-ends', body: { days: 90, keepJobs: false, dryRun: true } });
    expect(c.querySelector('.ky-plan')?.textContent).toContain('Its maker is told today: bob@example.com.');
    fireEvent.click([...c.querySelectorAll('.ky-plan button')].find((b) => b.textContent === 'Save, and tell 1 maker')!);
    await settle();
    expect(sent.at(-1)).toMatchObject({ body: { days: 90, dryRun: false } });
  });

  test('secrets say what names them, beside the model key', () => {
    const v = view({ tab: 'secrets', secrets: { rows: [{ name: 'forge-token', changed: '2026-12-01', usedBy: ['connector Forge in harbor'] }, { name: 'unused-key', changed: '2026-12-01', usedBy: [] }], model: { text: 'No model key', tone: 'warn', detail: 'Set AI_API_KEY.' }, apps: [] } });
    const c = drawIn(<AdminKeys view={v} />).container;
    expect(texts(c, '.ky-secret .ky-facts small')).toEqual(['Used by connector Forge in harbor', 'Nothing names it']);
    expect(texts(c, '.ky-model .pill.warn')).toEqual(['No model key']);
  });
});
