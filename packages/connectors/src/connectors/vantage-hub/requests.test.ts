import { expect, test } from 'bun:test';
import type { FetchLike } from '../../connector.ts';
import { runConnector } from '../../run.ts';
import { fixtureContext } from '../../testing.ts';
import { vantageHubConnector, VantageHubConfigSchema } from './vantage-hub.ts';

const row = (key: string, title: string, state: string, cls: string, columns: Record<string, string>) => ({ key, title, state, class: cls, workspace: 'ops', columns });

/** A hub with four open requests for the shop, one of which was DESK-3 before it moved, and two items that came from requests on the other hub. */
function hub() {
  const asked: string[] = [];
  const fetch: FetchLike = async (input, init) => {
    const u = new URL(String(input));
    if ((init?.headers as Record<string, string>)['authorization'] !== 'Bearer hub-token') return Response.json({ error: 'sign in' }, { status: 401 });
    if (u.pathname === '/api/v1/text/read') return Response.json({ address: u.searchParams.get('address'), version: '1', text: `---\nitem: ${u.searchParams.get('address')}\n---\n\nShow the sale price.\n` });
    if (u.searchParams.has('keys')) return Response.json({ items: u.searchParams.get('keys')!.split(',').map((key) => (key === 'SW-7' ? { card: { key, kind: 'shop/work', title: 'Sale prices', stateText: 'Building', class: 'in-progress' } } : key === 'DESK-3' ? { card: { key: 'OPS-4', kind: 'ops/requests', title: 'A price tag', stateText: 'New', class: 'not-started' } } : { key, error: 'no such item' })) });
    const q = u.searchParams.get('query') ?? '';
    if (q) asked.push(q);
    if (q.startsWith('kind: ops/requests')) {
      if (!q.includes('page: 2')) return Response.json({ rows: [row('OPS-1', 'Show the sale price', 'triaged', 'not-started', { asker: 'lead@example.com' }), row('OPS-2', 'Cache the price list', 'accepted', 'in-progress', { asker: 'lead@example.com' })], next: `${q} page: 2` });
      return Response.json({ rows: [row('OPS-3', 'A price feed', 'new', 'not-started', { asker: 'nobody' }), row('OPS-4', 'A price tag', 'new', 'not-started', { asker: 'nobody' })] });
    }
    if (q.startsWith('space: shop')) return Response.json({ rows: [row('SW-7', 'Sale prices', 'building', 'in-progress', { ref: 'OPS-2', 'came-from': 'ops-hub#OPS-2, ops-hub#OPS-9' }), row('SW-8', 'Not from a request', 'building', 'in-progress', { ref: 'none', 'came-from': 'none' })] });
    return Response.json({ error: 'no such item' }, { status: 404 });
  };
  return { fetch, asked };
}

test('intake brings each open request meant for this space that no item here names, with its text, and answers name the requests each item came from', async () => {
  const h = hub();
  const config = vantageHubConnector.readTickets!(VantageHubConfigSchema.parse({ url: 'https://ops.example.com/', token: 'HUB_TOKEN', intake: 'kind: ops/requests label: offering=shop', answers: 'space: shop' }), ['OPS-2', 'DESK-3']);
  const { batch } = await runConnector(vantageHubConnector, fixtureContext(config, h.fetch, { HUB_TOKEN: 'hub-token' }), 'vantage-hub');
  expect(h.asked).toContain('kind: ops/requests label: offering=shop state: open columns: asker limit: 100');
  expect(batch.intake).toEqual([
    { key: 'OPS-1', title: 'Show the sale price', url: 'https://ops.example.com/w/ops/work/OPS-1', state: 'triaged', asker: 'lead@example.com', text: '---\nitem: OPS-1\n---\n\nShow the sale price.\n' },
    { key: 'OPS-3', title: 'A price feed', url: 'https://ops.example.com/w/ops/work/OPS-3', state: 'new', text: '---\nitem: OPS-3\n---\n\nShow the sale price.\n' },
  ]);
  expect(batch.answers).toEqual([{ key: 'SW-7', title: 'Sale prices', url: 'https://ops.example.com/w/ops/work/SW-7', class: 'in-progress', requests: ['OPS-2', 'OPS-9'] }]);
  // An answer becomes a request's proof at this ingest, so the same read reports it as a ticket, open there.
  expect(batch.items?.filter((i) => i.id === 'SW-7').map((i) => [i.title, i.status])).toEqual([['SW-7 Sale prices', 'Building']]);
});

test('a connector with neither reads only its tickets', async () => {
  const h = hub();
  const config = VantageHubConfigSchema.parse({ url: 'https://ops.example.com/', token: 'HUB_TOKEN' });
  const { batch } = await runConnector(vantageHubConnector, fixtureContext(config, h.fetch, { HUB_TOKEN: 'hub-token' }), 'vantage-hub');
  expect(h.asked).toEqual([]);
  expect(batch.intake).toBeUndefined();
  expect(batch.answers).toBeUndefined();
});
