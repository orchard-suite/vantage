/** The Desk shows the approvals that wait on the reader in other systems, as last read, and decides them through their own row actions (VAN-5013). */
import { describe, expect, test } from 'bun:test';
import { pageModel, world, TEST_MODULE_ROLE, type FakeCall } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { readWaits, waitsNet, NOT_READ, WAITS_EVENT } from './waits.ts';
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

/** A catalog that answers what waits on a person and runs an action for them, as the given state; `rows` is what waits now. */
function catalog(opts: { down?: boolean; ran?: string; own?: boolean } = {}) {
  const calls: FakeCall[] = [];
  // `own`: approving the run needs the person's own sign-in, which a read for them never carries.
  const run = opts.own ? { ...RUN, actions: RUN.actions.map((a) => (a.id === 'approve_in_inbox' ? { ...a, ownSignIn: true } : a)) } : RUN;
  const waiting = { rows: [run, OWN] as unknown[] };
  const fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: typeof init?.body === 'string' ? init.body : undefined });
      if (opts.down) return new Response('{"error":"down for upkeep"}', { status: 503 });
      const json = url.includes('/v1/mine/approvals') ? { blueprint: 'it_approval', waiting: waiting.rows.length, rows: waiting.rows } : { id: 'run-9', state: opts.ran ?? 'succeeded', summary: 'approved run r1', log: [{ message: 'This run is made as whoever approves it: approve it on the run page' }] };
      return new Response(JSON.stringify(json), { status: 200, headers: { 'content-type': 'application/json' } });
    },
    { preconnect: () => undefined },
  );
  return { fetch, calls, waiting };
}

const approver = world(async (t) => {
  const ada = await t.bearer('ada@example.com');
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
  return { ada };
});

async function seeded(opts: { ask?: boolean; down?: boolean; ran?: string; kept?: boolean; own?: boolean } = {}) {
  const net = catalog(opts);
  const t = await approver({ env: opts.ask === false ? {} : { CATALOG_ASK: JSON.stringify(ASK) }, fetch: net.fetch });
  const { ada } = t.made;
  const browser = { 'x-forwarded-user': 'ada@example.com', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };
  const page = async (path: string) => (await t.app.request(path, { headers: browser })).text();
  /** The Desk's model, as the app asks for it. */
  const desk = async (): Promise<DeskModel> => {
    const m = (await (await t.app.request('/inbox', { headers: { ...browser, [PAGE_HEADER]: '1' } })).json()) as PageModel;
    if (m.view.kind !== 'desk') throw new Error(`the Inbox drew ${m.view.kind}`);
    return m.view;
  };
  const asks = (): number => net.calls.filter((c) => c.url.includes('/v1/mine/approvals')).length;
  /** Runs the reads a page or an event queued, as a worker runs them. */
  const work = async () => {
    const queued = await t.ctx.db.query<{ id: string; payload: { user: string; cause: 'first' | 'event' } }>("delete from jobs where kind = 'catalog-read' returning id, payload");
    return Promise.all(queued.map((j) => readWaits(t.ctx, ada.principal.orgId, j.payload.user, j.payload.cause)));
  };
  // The person who signs in through the front door, whose first page has their approvals read and kept.
  if (opts.kept !== false) {
    await page('/');
    await work();
  }
  const reader = async () => (await t.ctx.db.query<{ id: string }>("select id from users where email = 'ada@example.com'"))[0]!.id;
  return { t, net, ada, browser, page, desk, asks, work, reader };
}

describe('approvals from other systems', () => {
  test("wait on the reader in the Inbox, read for them with the hub's secret, never asked for by a page, and never Vantage's own twice", async () => {
    const s = await seeded();
    const home = await s.desk();
    expect(home.desk.rows).toMatchObject([{ id: 'approval:orrery/run/r1', lane: 'approve', title: 'Apply: shop network', where: '1 of 2 approvals', who: { name: 'cy@example.com' } }]);
    expect(JSON.stringify(home)).not.toContain('PLAN-7');
    const asked = s.net.calls.find((c) => c.url.includes('/v1/mine/approvals'))!;
    expect(asked.url).toBe('https://catalog.example.com/v1/mine/approvals?for=ada%40example.com&rows=50');
    expect(asked.headers['authorization']).toBe('Bearer ask-123');
    // The rail counts them on every page, and no page asks the catalog again.
    const badge = (html: string): number => Number((/"badges":\{"inbox":(\d+)/.exec(html) ?? /<span class="rb-badge" aria-label="(\d+) wait on you">/.exec(html))?.[1] ?? '0');
    expect(badge(await s.page('/library'))).toBe(1);
    expect(badge(await s.page('/'))).toBe(1);
    expect(s.asks()).toBe(1);
    // An agent reads them in @me, as lines it names to its person.
    const mine = await s.t.json('/api/v1/items?list=mine', { headers: s.ada.headers });
    expect(mine.body['elsewhere']).toMatchObject({ blueprint: 'it_approval', total: 1, rows: [{ key: 'orrery/run/r1', source: 'orrery' }] });
  });

  test('are read the first time a page finds none kept, never when the hub names no catalog, and leave the Inbox whole when it is down', async () => {
    const s = await seeded({ kept: false });
    expect((await s.desk()).elsewhere).toBe(NOT_READ);
    expect(s.asks()).toBe(0);
    const queued = await s.t.ctx.db.query<{ payload: { user: string; cause: string } }>("select payload from jobs where kind = 'catalog-read'");
    expect(queued.map((j) => j.payload)).toEqual([{ user: await s.reader(), cause: 'first' }]);
    expect(await s.work()).toEqual([{ moved: true, missed: 0 }]);
    expect((await s.desk()).desk.rows.map((r) => r.title)).toEqual(['Apply: shop network']);

    const none = await seeded({ ask: false });
    await none.page('/');
    expect(none.net.calls).toHaveLength(0);

    expect((await (await seeded({ down: true })).desk()).elsewhere).toBe('down for upkeep');
  });

  test("are read again when the catalog's event names the reader, from a registered app", async () => {
    const s = await seeded();
    const admin = await s.t.bearer('admin', { admin: true });
    const ws = ((await s.t.json('/api/v1/workspaces', { headers: admin.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await s.t.json('/api/v1/apps', { method: 'POST', headers: admin.headers, body: JSON.stringify({ clientId: 'catalog-client', name: 'Catalog', workspace: ws.slug, kinds: [] }) })).status).toBe(200);
    const app = await s.t.connector('catalog-client', { roles: [TEST_MODULE_ROLE] });
    const send = (source: string, data: unknown) => s.t.json('/api/v1/events', { method: 'POST', headers: { ...app, 'content-type': 'application/cloudevents+json' }, body: JSON.stringify({ specversion: '1.0', id: 'w-1', source, type: WAITS_EVENT, data }) });
    expect((await send('app:someone-else', { people: ['ada@example.com'] })).status).toBe(403);
    expect((await send('app:catalog-client', { people: [] })).status).toBe(400);
    const heard = await send('app:catalog-client', { people: ['ADA@example.com', 'nobody@example.com'] });
    expect(heard.status).toBe(202);
    expect(heard.body).toEqual({ event: 'heard', people: 1 });
    const queued = await s.t.ctx.db.query<{ payload: { user: string; cause: string } }>("select payload from jobs where kind = 'catalog-read'");
    expect(queued.map((j) => j.payload)).toEqual([{ user: await s.reader(), cause: 'event' }]);
    // The event says when to read; what the catalog answers then is what is kept.
    s.net.waiting.rows = [OWN];
    expect(await s.work()).toEqual([{ moved: true, missed: 0 }]);
    expect(await s.t.ctx.db.query('select total, rows from catalog_waits')).toEqual([{ total: 0, rows: [] }]);
  });

  test('are read again by the net, which reports each row no event named', async () => {
    const s = await seeded();
    const age = () => s.t.ctx.db.query("update catalog_waits set read_at = now() - interval '10 minutes'");
    await age();
    expect(await waitsNet(s.t.ctx, s.ada.principal.orgId)).toEqual({ read: 1, missed: 0 });
    // Read lately, a copy waits for the next net.
    expect(await waitsNet(s.t.ctx, s.ada.principal.orgId)).toEqual({ read: 0, missed: 0 });
    s.net.waiting.rows = [OWN, { ...RUN, key: 'orrery/run/r2', title: 'Apply: shop gateway' }];
    await age();
    expect(await waitsNet(s.t.ctx, s.ada.principal.orgId)).toEqual({ read: 1, missed: 2 });
    expect((await s.desk()).desk.rows.map((r) => r.title)).toEqual(['Apply: shop gateway']);
  });

  test("lead to the record's page for an act only the reader's own sign-in there makes, on the stage and its page", async () => {
    const s = await seeded({ own: true });
    const m = (await (await s.t.app.request(`/inbox?open=${encodeURIComponent('approval:orrery/run/r1')}`, { headers: { ...s.browser, [PAGE_HEADER]: '1' } })).json()) as PageModel;
    const at = m.view.kind === 'desk' ? m.view.stage : undefined;
    const stage = at && 'stage' in at ? at.stage : undefined;
    if (stage?.form !== 'approval') throw new Error('no approval on the stage');
    expect(stage.acts.map((a) => [a.label, a.href ?? null])).toEqual([
      ['Approve in orrery', 'https://catalog.example.com/actions/runs/r1'],
      ['Decline', null],
    ]);
    const page = (await pageModel(s.t, '/approval?key=orrery%2Frun%2Fr1', s.browser, 'approval')).view.approval;
    if (!page.found) throw new Error('the approval was not found');
    expect(page.acts.find((a) => a.id === 'approve_in_inbox')).toEqual({ id: 'approve_in_inbox', title: 'Approve', out: 'https://catalog.example.com/actions/runs/r1' });
  });

  test('open on a page with why, the round, and the acts the reader may draw, and the rest in the owning system', async () => {
    const s = await seeded();
    const m = (await pageModel(s.t, '/approval?key=orrery%2Frun%2Fr1', s.browser, 'approval')).view.approval;
    if (!m.found) throw new Error('the approval was not found');
    expect(m.reason?.html).toContain('Puts the shop behind the gateway.');
    expect(m.facts).toContainEqual(['Approvals', '1 of 2: bo@example.com']);
    // An act that asks for what the page does not draw opens in the owning system.
    expect(m.acts.map((a) => ('out' in a ? [a.id, 'out'] : [a.id, a.fields.map((f) => f.name).join(',')]))).toEqual([
      ['approve_in_inbox', ''],
      ['decline_in_inbox', 'why'],
      ['pick_window', 'out'],
    ]);
    expect((await pageModel(s.t, '/approval?key=nope', s.browser, 'approval')).view.approval).toEqual({ found: false });
  });

  test('are decided by running the record\'s own action for the reader, read live, and leave the Inbox though the catalog still lists them', async () => {
    const s = await seeded();
    const res = await s.t.json('/api/v1/approvals/act', { method: 'POST', headers: s.browser, body: JSON.stringify({ key: 'orrery/run/r1', action: 'decline_in_inbox', inputs: { why: 'Not this week' } }) });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ state: 'succeeded', message: 'approved run r1' });
    const ran = s.net.calls.find((c) => c.method === 'POST')!;
    expect(ran.url).toBe('https://catalog.example.com/v1/actions/decline_in_inbox/run');
    expect(JSON.parse(ran.body!)).toEqual({ entity: { blueprint: 'it_approval', key: 'orrery/run/r1' }, inputs: { why: 'Not this week' }, for: 'ada@example.com' });
    // One read to check the act is open; none after it, where the catalog still lists the record until it judged the write.
    expect(s.asks()).toBe(2);
    expect((await s.desk()).desk.rows).toEqual([]);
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

});
