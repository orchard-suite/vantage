/** A message as proof (VAN-3207): only the person an item is owed by names one, a draft never proves, and a read message closes or raises the item to proven. */
import { tell } from '../templates/fixture.ts';
import { describe, expect, test } from 'bun:test';
import { RUNNER, jobsWorld } from '../jobs/fixture.ts';
import { agent } from '../mcp/testing.ts';

const GATE = 'https://runtime-gate.example.com';
const LIVE = 'https://runtime-events.example.com/v1/live';
const GRAPH = 'graph.microsoft.com';
const template = { name: 'mail', title: 'mail', version: 3, owner: 'lead@example.com', runs: 'live', covers: 'personal', tested: 'passed' };
const ERRANDS = 'title: Errands\nkind: { prefix: ERR, name: Errands, base: task }\nviews: []\n';

const world = jobsWorld(async (t, floor) => {
  const hub = await agent(t, floor.ada.headers);
  expect(await hub.call('vantage_write', { writes: [{ address: 'shop-floor/errands', text: ERRANDS }] })).toContain('saved');
  const put = async (title: string) => {
    const made = await t.json('/api/v1/items', { method: 'PUT', headers: { ...floor.ada.headers, 'idempotency-key': title }, body: JSON.stringify({ kind: 'ERR', title, owner: 'me' }) });
    expect(made.status).toBe(201);
    return made.body['key'] as string;
  };
  return { open: await put('Tell the bakery the oven is fixed'), done: await put('Send the supplier the new order') };
});

/** A gate whose mail read reaches the person's own mailbox: one sent mail and one draft. */
async function gated() {
  const s = await world({ JOB_RUNNER: JSON.stringify({ ...RUNNER, gate: `${GATE}/` }) });
  await tell(s.t.ctx, s.ada.principal.orgId, template);
  const me = { id: 'u-ada', mail: 'ada@example.com' };
  const sent = { id: 'm-sent', subject: 'The oven is fixed', isDraft: false, sentDateTime: '2026-12-18T18:35:28Z', from: { emailAddress: { name: 'Ada', address: me.mail } }, toRecipients: [{ emailAddress: { name: 'Sam Sample', address: 'sam@example.com' } }], webLink: 'https://outlook.example.com/m-sent' };
  // The newest mail is all notices got since: the sent mail is only in Sent Items.
  const notices = Array.from({ length: 3 }, (_, i) => ({ id: `n-${i}`, subject: `The oven service notice ${i} is fixed`, isDraft: false, sentDateTime: '2026-12-18T20:00:00Z', from: { emailAddress: { name: 'Bakery Notices', address: 'notices@example.com' } }, toRecipients: [{ emailAddress: { address: me.mail } }] }));
  const graph: Record<string, unknown> = {
    '/v1.0/me': me,
    '/v1.0/me/messages/m-sent': sent,
    '/v1.0/me/messages': { value: notices },
    '/v1.0/me/mailFolders/sentitems/messages': { value: [sent] },
    '/v1.0/me/messages/m-draft': { id: 'm-draft', subject: 'Draft to the supplier', isDraft: true, from: { emailAddress: { address: me.mail } } },
  };
  s.net.also = (c) => {
    if (c.url === LIVE && c.method === 'POST') {
      const { session } = JSON.parse(c.body ?? '{}') as { session: string };
      return Response.json({ session, secret: `s-${session}`, until: '2026-12-31T00:00:00Z', grant: true, tools: [{ id: 'mail.read', tier: 'person', product: GRAPH }], skipped: [], all_risks: false, hub_waits: [] }, { status: 201 });
    }
    if (/\/v1\/live\/[^/]+$/.test(c.url) && c.method === 'DELETE') return Response.json({ ended: true });
    if (!c.url.startsWith(`${GATE}/tools/`)) return undefined;
    const { path } = (JSON.parse(c.body ?? '{}') as { inputs: { path: string } }).inputs;
    const body = graph[decodeURIComponent(path)];
    return Response.json({ state: 'succeeded', text: body ? `200 OK\n${JSON.stringify(body)}` : '404 Not Found\n{}' });
  };
  expect((await s.t.json('/api/v1/switches/mail', { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ on: true, version: 3 }) })).status).toBe(200);
  let n = 0;
  const write = (path: string, body: unknown, headers = s.ada.headers) => s.t.json(path, { method: 'POST', headers: { ...headers, 'idempotency-key': `k${++n}` }, body: JSON.stringify(body) });
  const link = (key: string, target: string, headers = s.ada.headers) => write(`/api/v1/items/${key}/links`, { rel: 'proof', target }, headers);
  const card = async (key: string) => (await s.t.json(`/api/v1/items/${key}`, { headers: s.ada.headers })).body['card'] as { state: string; grade?: string };
  return { ...s, write, link, card };
}

describe('a message as proof', () => {
  test('only the person an item is owed by names their own sent mail; a draft or a mail not in their mailbox is refused and keeps nothing', async () => {
    const { t, bob, made, link, card } = await gated();
    expect((await link(made.open, 'mail:m-sent', bob.headers)).body['error']).toContain('only the person');
    expect((await link(made.open, 'mail:m-draft')).body['error']).toContain('draft');
    expect((await link(made.open, 'mail:m-gone')).body['error']).toContain('not in your mailbox');
    expect(await card(made.open)).toMatchObject({ state: 'todo' });
    expect((await t.ctx.db.query('select target from message_proofs')).length).toBe(0);
  });

  test('Find proof puts the mail the person sent first, even when the newest mail is notices they got that share more of its words', async () => {
    const { t, ada, made } = await gated();
    const found = (await t.json(`/api/v1/day/proof?item=${made.open}`, { headers: ada.headers })).body['candidates'] as { target: string }[];
    expect(found[0]?.target).toBe('mail:m-sent');
  });

  test('a sent mail closes an open task proven, and raises one marked done on a word to proven, each as an event in its history', async () => {
    const { t, ada, made, write, link, card } = await gated();
    expect((await link(made.open, 'mail:m-sent')).status).toBe(200);
    expect(await card(made.open)).toMatchObject({ state: 'done', grade: 'proven' });
    const moved = await write(`/api/v1/items/${made.done}/move`, { to: 'done' });
    expect(moved.status).toBe(200);
    expect(await card(made.done)).toMatchObject({ state: 'done', grade: 'attested' });
    expect((await link(made.done, 'mail:m-sent')).status).toBe(200);
    expect(await card(made.done)).toMatchObject({ state: 'done', grade: 'proven' });
    const history = (await t.json(`/api/v1/items/${made.done}/history`, { headers: ada.headers })).body['lines'] as string[];
    expect(history[0]).toContain('the hub: confirmed it is done');
  });
});
