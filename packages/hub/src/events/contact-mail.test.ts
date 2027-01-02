/** Mail from customers on a list in the catalog, and mail nobody knows the sender of (VAN-3163 points 1 and 2), through the event door. */
import { describe, expect, test } from 'bun:test';
import { TEST_MODULE_ROLE, world } from '../testing.ts';
import { laneOf } from '../filers.ts';
import { findItem } from '../tracking/access.ts';
import { note } from '../tracking/write.ts';
import { createWorker } from '../worker/loop.ts';
import { queueHeld } from './held-store.ts';

const ASKS = `title: Shop requests
kind: { prefix: ASK, name: Shop requests, base: request, types: [{ name: question, nature: question, hint: You want an answer. }] }
views: []
`;
process.env['CONTACT_MAIL_CATALOG'] = 'tok';
const ADDRESS = 'desk+shop@example.com';
const LIST = { kind: 'account', filter: [{ field: 'stage', op: 'eq', value: 'live' }], contacts: 'contacts', address: 'email', add: 'add-contact' };
const LANES = [
  { name: 'Team', holders: ['writers'], gate: { weigh: false } },
  { name: 'Customers', holders: [], catalog: LIST, gate: { weigh: false }, targets: { answer: 4 } },
  { name: 'Everyone', holders: ['org'], gate: { weigh: true } },
];

const shop = world(async (t) => {
  const admin = await t.bearer('admin', { admin: true });
  await t.bearer('bob');
  const call = (path: string, body: unknown) => t.json(path, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...admin.headers }, body: JSON.stringify(body) });
  expect((await call('/api/v1/workspaces', { name: 'Shop' })).status).toBe(201);
  expect((await call('/api/v1/workspaces/shop/documents', { yaml: ASKS })).status).toBe(201);
  expect((await call('/api/v1/apps', { clientId: 'dispatch-client', name: 'Dispatch', workspace: 'shop', kinds: [] })).status).toBe(200);
  return {};
});

interface Account {
  readonly title: string;
  readonly stage: string;
  readonly contacts: string[];
}
interface Clause {
  readonly field: string;
  readonly op: string;
  readonly value: string;
  readonly where?: readonly Clause[];
}

/** The Shop takes mail at its address, and its Customers lane is held by the live accounts of a catalog this can take down, whose action adds a contact at once or waits for a yes. */
async function desk() {
  const accounts: Record<string, Account> = { juniper: { title: 'Juniper Books', stage: 'live', contacts: ['Pat@Juniper.example'] }, ember: { title: 'Ember Toys', stage: 'live', contacts: ['dee@ember.example'] }, old: { title: 'Old Mill', stage: 'closed', contacts: ['sam@oldmill.example'] } };
  const at = { down: false, run: 'succeeded' };
  const told: string[] = [];
  const replies = new Map<string, string>();
  const runs: { for: string; entity: { key: string }; inputs: Record<string, string>; event: string }[] = [];
  const meets = (key: string, a: Account, c: Clause): boolean => {
    if (c.field === 'r:contacts') return a.contacts.some((email) => c.where!.every((w) => w.field === 'email' && email.toLowerCase().includes(w.value)));
    if (c.field === '$title') return a.title.toLowerCase().includes(c.value.toLowerCase());
    return (c.field === '$key' ? key : c.field === 'stage' ? a.stage : undefined) === c.value;
  };
  const catalog = (path: string, body: unknown): Response => {
    if (at.down) return Response.json({ error: 'it is starting' }, { status: 503 });
    if (path === '/v1/blueprints/account') return Response.json({ title: 'Account', fields: { stage: {} }, relations: { contacts: { target: 'contact' } } });
    if (path === '/v1/blueprints/contact') return Response.json({ title: 'Contact', fields: { email: {} } });
    if (path === '/v1/actions/add-contact') return Response.json({ id: 'add-contact', title: 'Add a contact', blueprint: 'account', inputs: { email: { type: 'string' } } });
    if (path === '/v1/actions/add-contact/run') {
      const run = body as (typeof runs)[number];
      runs.push(run);
      if (at.run === 'succeeded') accounts[run.entity.key]!.contacts.push(run.inputs['email']!);
      return Response.json({ id: 'run-1', state: at.run, link: 'https://orrery.example.com/runs/run-1', log: [] });
    }
    if (path === '/v1/action-runs/run-1') return Response.json({ id: 'run-1', state: at.run });
    const q = body as { sources: [{ clauses: Clause[] }]; columns: string[] };
    const rows = Object.entries(accounts).filter(([key, a]) => q.sources[0].clauses.every((c) => meets(key, a, c)));
    return Response.json({ columns: q.columns.map((id) => ({ id })), rows: rows.map(([key, a]) => ({ key, values: q.columns.map((c) => (c === '$key' ? key : c === 'title' ? a.title : a.contacts)) })) });
  };
  const t = await shop({
    env: { DISPATCH_URL: 'https://dispatch.example.com', DISPATCH_TOKEN: 'tok', DISPATCH_CLIENT_ID: 'dispatch-client', CATALOG_ASK: JSON.stringify({ url: 'https://catalog.example.com', token: 'env:CONTACT_MAIL_CATALOG' }) },
    fetch: (async (url: string | URL | Request, init?: RequestInit) => {
      const { host, pathname } = new URL(String(url));
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (host === 'catalog.example.com') return catalog(pathname, body);
      for (const p of body.to ?? []) {
        told.push(p.person);
        if (body.reply) replies.set(p.person, body.reply.token);
      }
      return Response.json({ messages: 1, addresses: 1 });
    }) as typeof fetch,
  });
  const counted: string[] = [];
  t.ctx.metrics.answers.add = (_n, a) => void (a?.['kind'] === 'mail' && counted.push(`${a['outcome']} ${a['reason']}`));
  const admin = await t.bearer('admin', { admin: true });
  const bob = await t.bearer('bob');
  const as = (who: typeof admin, method: string, path: string, body?: unknown) => t.json(`/api/v1${path}`, { method, headers: who.headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const lanes = (list: unknown) => as(admin, 'PATCH', '/workspaces/shop', { settings: { lanes: list } });
  expect(await lanes(LANES)).toMatchObject({ status: 200 });
  expect((await as(admin, 'PATCH', '/workspaces/shop', { settings: { mail: ADDRESS } })).status).toBe(200);
  const dispatch = await t.connector('dispatch-client', { roles: [TEST_MODULE_ROLE] });
  let n = 0;
  const event = async (type: 'mail' | 'reply', data: Record<string, unknown>, id = `e${n++}`) =>
    (await t.json('/api/v1/events', { method: 'POST', headers: { ...dispatch, 'content-type': 'application/cloudevents+json' }, body: JSON.stringify({ specversion: '1.0', id, source: 'app:dispatch-client', type: `dispatch.${type}.received`, time: '2026-12-01T10:00:00Z', data: { medium: 'email', vouched: true, files: [], text: 'It shows a red light.', ...data } }) })).body;
  const mail = (from: string, data: Record<string, unknown> = {}, id?: string) => event('mail', { from, address: ADDRESS, subject: 'The till is stuck', ...data }, id);
  const work = () => createWorker(t.ctx).drain();
  const about = async (key: string) => (await findItem(t.ctx, admin.principal, key)).item.links.filter((l) => l.rel === 'about').map((l) => l.target);
  const waiting = async (who = admin) => ((await as(who, 'GET', '/held-mail?space=shop')).body['mail'] as { id: string; from: string; why: string; subject: string; words: string; tied?: unknown; failed?: string }[]) ?? [];
  return { t, admin, bob, as, at, accounts, runs, lanes, mail, event, work, about, waiting, told, replies, counted };
}

describe('mail from outside the organization', () => {
  test('a contact on the list is filed nowhere, in another lane, or about nothing, or their answer by mail is lost', async () => {
    const { t, admin, as, mail, event, about, work, replies, accounts, lanes } = await desk();
    expect(await mail('PAT@juniper.example', {}, 'm1')).toEqual({ event: 'taken', key: 'ASK-1' });
    expect(await mail('PAT@juniper.example', {}, 'm1')).toEqual({ event: 'taken', key: 'ASK-1' });
    const { item } = await findItem(t.ctx, admin.principal, 'ASK-1');
    expect(await about('ASK-1')).toEqual(['catalog:account:juniper']);
    expect(await laneOf(t.ctx.db, item.workspaceId, item.askerId!)).toMatchObject({ name: 'Customers', targets: { answer: 4 } });

    // The team answers, they hear it by mail, and what they send back is on the request.
    await note(t.ctx, { ...admin.principal, via: 'session', surface: 'browser' }, 'ASK-1', 'Turn it off and on.', 'n1', { audience: 'public' });
    await work();
    for (let i = 0; i < 5_000 && !replies.has('pat@juniper.example'); i++) await new Promise((r) => setImmediate(r));
    expect(await event('reply', { from: 'pat@juniper.example', token: replies.get('pat@juniper.example'), text: 'It is green now.' })).toEqual({ event: 'taken', key: 'ASK-1' });
    expect((await t.ctx.db.query<{ text: string }>("select data ->> 'text' as text from item_events where type = 'noted' order by position desc limit 1"))[0]!.text).toBe('It is green now.');

    // A lane renamed still holds them; off the list, they still go on where they asked before, as anyone else outside.
    await lanes(LANES.map((l) => (l.catalog ? { ...l, name: 'Accounts' } : l)));
    expect((await laneOf(t.ctx.db, item.workspaceId, item.askerId!))!.name).toBe('Accounts');
    accounts['juniper'] = { ...accounts['juniper']!, stage: 'closed' };
    expect(await mail('pat@juniper.example')).toEqual({ event: 'taken', key: 'ASK-2' });
    expect(await about('ASK-2')).toEqual([]);
    expect((await laneOf(t.ctx.db, item.workspaceId, item.askerId!))!.name).toBe('Everyone');
  });

  test('a sender nobody knows is answered or filed, a tie adds no contact or loses what they wrote, or a dropped mail stays', async () => {
    const { t, admin, bob, as, mail, waiting, work, told, runs, about, counted } = await desk();
    const from = 'kim@juniper.example';
    expect(await mail(from, { vouched: false })).toEqual({ event: 'dropped', reason: 'unvouched' });
    for (const _ of [1, 2]) expect(await mail(from, { thread: { id: '<1@x>', answers: [] }, text: `Our key is AKIA${'Q3EGRIZP7LK2MNBV'}.` }, 'k1')).toEqual({ event: 'held', reason: 'unknown' });
    expect(await mail(from, { subject: 'Re: The till is stuck', text: 'Any news?', thread: { id: '<2@x>', answers: ['<1@x>'], text: 'Any news?' } })).toEqual({ event: 'held', reason: 'unknown' });
    expect(await mail('sam@oldmill.example', { subject: 'Buy our lamps' })).toEqual({ event: 'held', reason: 'unknown' });
    await work();
    expect(told).toEqual([]);
    expect((await t.ctx.db.query('select 1 from item_rows')).length).toBe(0);
    expect((await as(bob, 'GET', '/held-mail?space=shop')).status).toBe(404);
    const [first, , lamps] = await waiting();
    expect(first).toMatchObject({ from, why: 'unknown', subject: 'The till is stuck' });
    expect(JSON.stringify(await t.ctx.db.query('select data from held_mails'))).not.toContain('Q3EGRIZP7LK2MNBV');

    expect((await as(bob, 'POST', `/held-mail/${first!.id}/tie`, { key: 'juniper' })).status).toBe(404);
    expect((await as(admin, 'POST', `/held-mail/${first!.id}/tie`, { key: 'old' })).status).toBe(404);
    expect((await as(admin, 'GET', `/held-mail/${first!.id}/things?q=juni`)).body).toEqual({ things: [{ lane: 'Customers', kind: 'account', key: 'juniper', title: 'Juniper Books' }] });
    expect((await as(admin, 'POST', `/held-mail/${first!.id}/tie`, { key: 'juniper' })).body).toMatchObject({ key: 'ASK-1' });
    expect(runs).toMatchObject([{ for: 'admin@example.com', entity: { blueprint: 'account', key: 'juniper' }, inputs: { email: from } }]);
    expect(await about('ASK-1')).toEqual(['catalog:account:juniper']);
    // Their second mail is on the thread of the first, and what was cut out of the first is said on it.
    expect(await t.ctx.db.query("select type, data ->> 'text' as text from item_events where type in ('noted', 'masked') order by position")).toEqual([{ type: 'masked', text: null }, { type: 'noted', text: 'Any news?' }]);

    expect((await as(bob, 'POST', `/held-mail/${lamps!.id}/drop`)).status).toBe(404);
    expect((await as(admin, 'POST', `/held-mail/${lamps!.id}/drop`)).status).toBe(204);
    expect(await t.ctx.db.query('select 1 from held_mails')).toEqual([]);
    await work();
    expect(told).not.toContain('sam@oldmill.example');
    expect(counted).toEqual(['dropped unvouched', 'held unknown', 'held unknown', 'held unknown', 'held unknown', 'taken tied', 'taken tied', 'dropped team']);
    expect(await mail(from, { subject: 'The lamp is out' })).toEqual({ event: 'taken', key: 'ASK-2' });
  });

  test('a catalog that is down or slow to add a contact loses a mail, or files one for somebody it does not list', async () => {
    const { t, admin, as, at, mail, waiting, work, accounts, about, runs } = await desk();
    at.down = true;
    for (const from of ['dee@ember.example', 'kim@juniper.example']) expect(await mail(from)).toEqual({ event: 'held', reason: 'unanswered' });
    const again = async () => {
      await queueHeld(t.ctx.db, admin.principal.orgId);
      await work();
      return (await waiting()).map((m) => [m.from, m.why]);
    };
    expect(await again()).toEqual([['dee@ember.example', 'unanswered'], ['kim@juniper.example', 'unanswered']]);
    const kim = (await waiting())[1]!.id;
    expect((await as(admin, 'POST', `/held-mail/${kim}/tie`, { key: 'juniper' })).status).toBe(502);
    at.down = false;
    expect(await again()).toEqual([['kim@juniper.example', 'unknown']]);
    expect(await about('ASK-1')).toEqual(['catalog:account:ember']);

    // The action ends badly, then waits for a yes: the mail stays, and is filed once the yes came.
    at.run = 'failed';
    expect((await as(admin, 'POST', `/held-mail/${kim}/tie`, { key: 'juniper' })).status).toBe(409);
    at.run = 'awaiting';
    expect((await as(admin, 'POST', `/held-mail/${kim}/tie`, { key: 'juniper' })).body).toMatchObject({ waits: expect.any(String), link: 'https://orrery.example.com/runs/run-1' });
    expect(new Set(runs.map((r) => r.event)).size).toBe(2);
    await again();
    expect((await waiting())[0]).toMatchObject({ tied: { href: '/catalog/account/juniper' } });
    at.run = 'succeeded';
    accounts['juniper']!.contacts.push('kim@juniper.example');
    expect(await again()).toEqual([]);
    expect(await about('ASK-2')).toEqual(['catalog:account:juniper']);
  });

  test('a list the catalog cannot read is saved, and every customer waits', async () => {
    const { lanes, at } = await desk();
    const with_ = (list: Record<string, unknown>) => lanes(LANES.map((l) => (l.catalog ? { ...l, catalog: { ...LIST, ...list } } : l)));
    for (const [list, why] of [[{ contacts: 'people' }, 'no relation people'], [{ address: 'mail' }, 'no field mail'], [{ filter: [{ field: 'tier', op: 'exists' }] }, 'no field tier']] as const) expect(await with_(list)).toMatchObject({ status: 400, body: { error: expect.stringContaining(why) } });
    expect((await lanes([LANES[0], LANES[1]])).status).toBe(400);
    at.down = true;
    expect((await with_({ contacts: 'people' })).status).toBe(502);
    expect((await lanes(LANES.toReversed().toSorted((a) => (a.name === 'Everyone' ? 1 : -1)))).status).toBe(200);
  });
});
