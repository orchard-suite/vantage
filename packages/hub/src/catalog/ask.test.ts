/** The Desk shows the approvals that wait on the reader in other systems, and decides them through their own row actions (VAN-5013). */
import { describe, expect, test } from 'bun:test';
import { settleModels, testApp, type FakeCall } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { PageModel } from '../web/app-page.ts';
import type { DeskModel } from '../web/desk-model.ts';

const ASK = { url: 'https://catalog.example.com/', token: 'catalog-ask' };
const RUN = {
  key: 'orrery/run/r1',
  title: 'Apply: shop network',
  fields: { source: 'orrery', kind: 'action run', decision: 'pending', reason: 'Puts the shop behind the gateway.\n\nThe plan:\n\n```\n  + resource "net" "shop" {\n      + name = "shop"\n    }\n```', url: 'https://catalog.example.com/actions/runs/r1', approvals_needed: 2, approved_by: ['bo@example.com'], round: 2, requested_by: 'cy@example.com' },
  requester: 'cy@example.com',
  updatedAt: '2026-11-30T17:48:00Z',
  actions: [
    { id: 'approve_in_inbox', title: 'Approve', description: 'Approve it as yourself', approval: false, inputs: {} },
    { id: 'decline_in_inbox', title: 'Decline', description: '', approval: false, inputs: { why: { type: 'text', title: 'Why', required: true } } },
    { id: 'pick_window', title: 'Pick a window', description: '', approval: false, inputs: { when: { type: 'datetime', title: 'When' } } },
  ],
};
const OWN = { key: 'vantage/acme/proposal/PLAN-7', title: 'PLAN-7', fields: { source: 'vantage' }, requester: null, updatedAt: '2026-11-30T17:00:00Z', actions: [] };

/** A catalog that answers what waits on a person and runs an action for them, as the given state. */
function catalog(opts: { down?: boolean; ran?: string } = {}) {
  const calls: FakeCall[] = [];
  const fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: typeof init?.body === 'string' ? init.body : undefined });
      if (opts.down) return new Response('{"error":"down for upkeep"}', { status: 503 });
      const json = url.includes('/v1/mine/approvals') ? { blueprint: 'it_approval', waiting: 2, rows: [RUN, OWN] } : { id: 'run-9', state: opts.ran ?? 'succeeded', summary: 'approved run r1', log: [{ message: 'This run is made as whoever approves it: approve it on the run page' }] };
      return new Response(JSON.stringify(json), { status: 200, headers: { 'content-type': 'application/json' } });
    },
    { preconnect: () => undefined },
  );
  return { fetch, calls };
}

async function seeded(opts: { ask?: boolean; down?: boolean; ran?: string } = {}) {
  const net = catalog(opts);
  const t = await testApp({ env: opts.ask === false ? {} : { CATALOG_ASK: JSON.stringify(ASK) }, fetch: net.fetch });
  const ada = await t.bearer('ada@example.com');
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
  const browser = { 'x-forwarded-user': 'ada@example.com', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };
  const page = async (path: string) => (await t.app.request(path, { headers: browser })).text();
  /** The Desk's model, as the app asks for it. */
  const desk = async (): Promise<DeskModel> => {
    const m = (await (await t.app.request('/', { headers: { ...browser, [PAGE_HEADER]: '1' } })).json()) as PageModel;
    if (m.view.kind !== 'desk') throw new Error(`the home page drew ${m.view.kind}`);
    return m.view;
  };
  return { t, net, ada, browser, page, desk };
}

describe('approvals from other systems', () => {
  test('wait on the reader on the Desk under Approve, read for them, beside nothing of Vantage twice', async () => {
    const s = await seeded();
    const home = await s.desk();
    expect(home.desk.rows).toMatchObject([{ id: 'approval:orrery/run/r1', lane: 'approve', title: 'Apply: shop network', where: '1 of 2 approvals', who: { name: 'cy@example.com' } }]);
    expect(JSON.stringify(home)).not.toContain('PLAN-7');
    expect(home.desk.counts.all).toBe(1);
    const asked = s.net.calls.find((c) => c.url.includes('/v1/mine/approvals'))!;
    expect(asked.url).toBe('https://catalog.example.com/v1/mine/approvals?for=ada%40example.com&rows=50');
    expect(asked.headers['authorization']).toBe('Bearer ask-123');
    const work = await s.t.app.request('/work', { headers: s.browser });
    expect(work.status).toBe(301);
    expect(work.headers.get('location')).toBe('/');
  });

  test('are asked once a page, and the rail counts them beside the Desk rows the hub keeps', async () => {
    const s = await seeded();
    const asks = (): number => s.net.calls.filter((c) => c.url.includes('/v1/mine/approvals')).length;
    // The rail's count: in the frame the app boots with, or the rail a page the server still draws.
    const badge = (html: string): number => Number((/"badges":\{"desk":(\d+)/.exec(html) ?? /<span class="rb-badge" aria-label="(\d+) wait on you">/.exec(html))?.[1] ?? '0');
    const home = await s.page('/');
    expect(asks()).toBe(1);
    expect(badge(home)).toBe(1);
    // Another page asks the catalog for the badge; the hub's own rows are one row a worker keeps (VAN-3123), so once it is built a page reads far less.
    let queries = 0;
    const db = s.t.ctx.db;
    const counted = { ...db, query: ((text: string, params?: readonly unknown[]) => (queries++, db.query(text, params))) as typeof db.query };
    Object.assign(s.t.ctx, { db: counted, dbRead: counted });
    const first = await s.page('/library');
    const unbuilt = queries;
    Object.assign(s.t.ctx, { db, dbRead: db });
    await settleModels(s.t.ctx);
    Object.assign(s.t.ctx, { db: counted, dbRead: counted });
    queries = 0;
    const again = await s.page('/library');
    expect(badge(first)).toBe(1);
    expect(badge(again)).toBe(1);
    expect(asks()).toBe(3);
    expect(queries).toBeLessThan(unbuilt);
    Object.assign(s.t.ctx, { db, dbRead: db });
    const ws = ((await s.t.json('/api/v1/workspaces', { headers: s.ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    await s.t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' }) });
    expect(badge(await s.page(`/w/${ws.slug}`))).toBe(1);
    expect(asks()).toBe(4);
  });

  test('are decided on the Desk stage with the acts it can draw; the rest open in the owning system', async () => {
    const s = await seeded();
    const m = (await (await s.t.app.request(`/?open=${encodeURIComponent('approval:orrery/run/r1')}`, { headers: { ...s.browser, [PAGE_HEADER]: '1' } })).json()) as PageModel;
    const at = m.view.kind === 'desk' ? m.view.stage : undefined;
    const stage = at && 'stage' in at ? at.stage : undefined;
    if (stage?.form !== 'approval') throw new Error('no approval on the stage');
    expect(stage.acts.map((a) => [a.api, a.body['action'], a.note ?? null, a.needsNote ?? false])).toEqual([
      ['/api/v1/approvals/act', 'approve_in_inbox', null, false],
      ['/api/v1/approvals/act', 'decline_in_inbox', 'inputs.why', true],
    ]);
    expect(JSON.stringify(stage)).not.toContain('pick_window');
    expect(stage.elsewhere?.source).toBe('orrery');
  });

  test('open in the pane with why, the round, and the acts the reader may draw, and the rest in the owning system', async () => {
    const s = await seeded();
    const pane = await s.page('/approval?key=orrery%2Frun%2Fr1&pane=1');
    expect(pane.startsWith('<div class="pane">')).toBe(true);
    expect(pane).toContain('Puts the shop behind the gateway.');
    expect(pane).toContain('1 of 2: bo@example.com');
    expect(pane).toContain('data-action="approve_in_inbox"');
    expect(pane).toContain('name="why"');
    expect(pane).not.toContain('data-action="pick_window"');
    expect(pane).toContain('Pick a window in orrery');
    // The acts come before the reason, which may be as long as a whole plan.
    expect(pane.indexOf('data-action="approve_in_inbox"')).toBeLessThan(pane.indexOf('Puts the shop behind the gateway.'));
    expect(await s.page('/approval?key=nope&pane=1')).toContain('This no longer waits on you');
  });

  test('show a plan in the reason as a record body shows code: as written, in a box of its own', async () => {
    const s = await seeded();
    const why = (await s.page('/approval?key=orrery%2Frun%2Fr1&pane=1')).split('<section class="ap-why"')[1]!;
    expect(why).toMatch(/^[^>]*><h2>Why it was asked<\/h2><div class="dec-body">/);
    expect(why).toMatch(/<pre[^>]*><code[^>]*>  \+ resource &quot;net&quot; &quot;shop&quot; \{\n/);
    expect(why).not.toContain('<li>');
  });

  test('are decided by running the record\'s own action for the reader', async () => {
    const s = await seeded();
    const res = await s.t.json('/api/v1/approvals/act', { method: 'POST', headers: s.browser, body: JSON.stringify({ key: 'orrery/run/r1', action: 'decline_in_inbox', inputs: { why: 'Not this week' } }) });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ state: 'succeeded', message: 'approved run r1' });
    const ran = s.net.calls.find((c) => c.method === 'POST')!;
    expect(ran.url).toBe('https://catalog.example.com/v1/actions/decline_in_inbox/run');
    expect(JSON.parse(ran.body!)).toEqual({ entity: { blueprint: 'it_approval', key: 'orrery/run/r1' }, inputs: { why: 'Not this week' }, for: 'ada@example.com' });
  });

  test('say why an act did not go through, in the owning system\'s words, with its page', async () => {
    const s = await seeded({ ran: 'failed' });
    const res = await s.t.json('/api/v1/approvals/act', { method: 'POST', headers: s.browser, body: JSON.stringify({ key: 'orrery/run/r1', action: 'approve_in_inbox' }) });
    expect(res.body).toMatchObject({ state: 'failed', message: 'This run is made as whoever approves it: approve it on the run page', link: RUN.fields.url });
  });

  test('run only an act the catalog opened to the reader, and never for an agent', async () => {
    const s = await seeded();
    const other = await s.t.json('/api/v1/approvals/act', { method: 'POST', headers: s.browser, body: JSON.stringify({ key: 'orrery/run/r1', action: 'delete_everything' }) });
    expect(other.status).toBe(403);
    const agent = await s.t.json('/api/v1/approvals/act', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ key: 'orrery/run/r1', action: 'approve_in_inbox' }) });
    expect(agent.status).toBe(403);
    expect(s.net.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  test('leave the Desk whole when the catalog does not answer, and say so', async () => {
    const s = await seeded({ down: true });
    expect((await s.desk()).elsewhere).toBe('down for upkeep');
  });

  test('reach an agent in @me as lines it names to its person', async () => {
    const s = await seeded();
    const mine = await s.t.json('/api/v1/items?list=mine', { headers: s.ada.headers });
    expect(mine.body['elsewhere']).toMatchObject({ blueprint: 'it_approval', total: 1, rows: [{ key: 'orrery/run/r1', source: 'orrery' }] });
  });

  test('are not asked for when the hub names no catalog', async () => {
    const s = await seeded({ ask: false });
    await s.page('/');
    expect(s.net.calls).toHaveLength(0);
  });
});
