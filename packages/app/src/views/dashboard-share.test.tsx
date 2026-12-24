/** Share on a space's dashboard (VAN-5079): its owner sees who reads it from outside the space, names more, and takes one off; a reader it is shared with keeps it off their home. */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { DashboardShare } from '../../../hub/src/dashboards/share.ts';
import type { DashboardBoard } from '../../../hub/src/web/dashboard-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { DashboardView } from './dashboard.tsx';

withDom();

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

const acts = (): Acts => ({ act: () => undefined, create: () => undefined, say: () => undefined, refresh: async () => undefined });
const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));
const board = (o: Partial<DashboardBoard>): DashboardBoard => ({ ref: 'ledger/leaders', workspace: 'ledger', slug: 'leaders', name: 'For leaders', space: 'Ledger', canEdit: true, version: '1', widgets: [], ...o });

describe("sharing a space's dashboard", () => {
  test('its owner names a reader and takes one off, each from the same menu', async () => {
    const sent: { url: string; method: string; body: unknown }[] = [];
    let share: DashboardShare = { readers: [] };
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      const body = init.body ? (JSON.parse(String(init.body)) as { add?: string[]; remove?: string[] }) : undefined;
      sent.push({ url, method: init.method ?? 'GET', body });
      if (body?.add) share = { bundle: { slug: 'b', name: 'For leaders, Ledger', href: '/bundles/b' }, readers: [...share.readers, ...body.add.map((n) => ({ key: `user:${n}`, name: n }))] };
      if (body?.remove) share = { ...share, readers: share.readers.filter((r) => !body.remove!.includes(r.key)) };
      return new Response(JSON.stringify(share), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const v = drawIn(
      <ActsContext.Provider value={acts()}>
        <DashboardView board={board({})} bar={null} gone="/" hidden={[]} head={({ actions }) => <div>{actions}</div>} />
      </ActsContext.Provider>,
    );
    const menu = v.container.querySelector<HTMLDetailsElement>('details.hb-new')!;
    menu.open = true;
    fireEvent(menu, new Event('toggle'));
    await settle();
    expect(v.getByText('Only members of Ledger see it now.')).toBeTruthy();
    fireEvent.change(v.getByPlaceholderText('An email, team:slug, or org'), { target: { value: 'pat@example.com, team:leads' } });
    fireEvent.submit(v.getByPlaceholderText('An email, team:slug, or org').closest('form')!);
    await settle();
    expect(sent.at(-1)).toMatchObject({ url: '/api/v1/dashboards/ledger/leaders/share', method: 'POST', body: { add: ['pat@example.com', 'team:leads'] } });
    fireEvent.click(v.getByLabelText('Stop sharing with pat@example.com'));
    await settle();
    expect(sent.at(-1)!.body).toEqual({ remove: ['user:pat@example.com'] });
    expect(v.queryByLabelText('Stop sharing with pat@example.com')).toBeNull();
    expect(v.getByLabelText('Stop sharing with team:leads')).toBeTruthy();
  });

  test('a reader it is shared with keeps it off their home; neither the reader nor its owner outside the space page sees Share', async () => {
    const sent: unknown[] = [];
    globalThis.fetch = (async (_url: string, init: RequestInit = {}) => (sent.push(JSON.parse(String(init.body))), new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))) as typeof fetch;
    const v = drawIn(
      <ActsContext.Provider value={acts()}>
        <DashboardView board={board({ canEdit: false })} bar={null} gone="/" hidden={['other/one']} />
      </ActsContext.Provider>,
    );
    expect(v.queryByLabelText('Share outside the space')).toBeNull();
    fireEvent.click(v.getByRole('button', { name: 'Keep off my home' }));
    await settle();
    expect(sent).toEqual([{ 'dashboards.hidden': ['other/one', 'ledger/leaders'] }]);
  });
});
