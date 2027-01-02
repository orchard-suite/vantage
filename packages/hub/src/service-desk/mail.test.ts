/** Customer mail on a desk (VAN-3224): who sees what of it, what ends its wait, and what becomes a ticket: never another's words, never twice, and never a mail that was answered. */
import { describe, expect, test } from 'bun:test';
import { RUNNER, jobsWorld } from '../jobs/fixture.ts';
import { tell } from '../templates/fixture.ts';
import { pageModel } from '../testing.ts';
import { bringOwn, mailWords } from './mail-bring.ts';

const GATE = 'https://runtime-gate.example.com';
const LIVE = 'https://runtime-events.example.com/v1/live';
const REQUEST = 'title: Requests\nkind: { prefix: ASK, name: Requests, base: request }\nviews: []\n';
const DESK_MAIL = JSON.stringify({ mail: 'customer_mail', customer: { kind: 'store', relation: 'store' }, contact: 'contact', unnamed: { field: 'guess', op: 'eq', value: 'store' } });
const SENDER = 'dee@umbrella.example';

const floor = jobsWorld(async (t, { ada }) => {
  const [gus, fay] = [await t.bearer('gus'), await t.bearer('fay')];
  const made = await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: REQUEST }) });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  expect((await t.json('/api/v1/workspaces/shop-floor/desk', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ agents: ['gus@example.com', 'fay@example.com'] }) })).status).toBeLessThan(300);
  return { gus, fay };
});

interface Mail {
  readonly id: string;
  readonly ago: number;
  readonly out?: true;
  readonly to?: string;
  readonly subject?: string;
  /** Written from an address the catalog ties to no customer, and guesses is one. */
  readonly from?: string;
  readonly answers?: string;
  readonly html?: string;
}
const HOUR = 3_600_000;

/** A desk whose catalog holds these mails, each readable in its own mailbox alone. */
async function desk(...mails: Mail[]) {
  const s = await floor({ JOB_RUNNER: JSON.stringify({ ...RUNNER, gate: `${GATE}/` }), DESK_MAIL });
  await tell(s.t.ctx, s.ada.principal.orgId, { name: 'mail', title: 'mail', version: 3, runs: 'live', covers: 'personal' });
  expect((await s.t.json('/api/v1/switches/mail', { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ on: true, version: 3 }) })).status).toBe(200);
  const people = new Map<string, string>();
  s.net.also = (c) => {
    const url = new URL(c.url);
    if (url.pathname === '/v1/entities') {
      if (url.searchParams.get('blueprint') !== 'customer_mail') return undefined;
      const filter = url.searchParams.get('filter')!;
      const out = filter.includes('"outbound"');
      const asked = (m: Mail) => (filter.includes('"sender"') ? filter.includes(m.from ?? SENDER) : true) && (out ? !filter.includes('"outside"') || filter.includes(m.from ?? SENDER) : !m.from || filter.includes('"guess"'));
      const entities = mails.filter((m) => (m.out === true) === out && asked(m)).map((m) => ({
        blueprint: 'customer_mail',
        key: m.id,
        title: m.subject ?? 'Order screen is blank',
        fields: { message_id: `<${m.id}@umbrella.example>`, received_at: new Date(Date.now() - m.ago).toISOString(), direction: out ? 'outbound' : 'inbound', sender: out ? (m.to ?? 'gus@example.com') : (m.from ?? SENDER), outside: [m.from ?? SENDER], mailboxes: [m.to ?? 'gus@example.com'], subject: m.subject ?? 'Order screen is blank' },
        relations: m.from ? {} : { store: [{ blueprint: 'store', key: 'umbrella', title: 'Umbrella' }], contact: [{ blueprint: 'store_contact', key: 'dee', title: 'Dee Sample' }] },
      }));
      return Response.json({ entities, total: entities.length });
    }
    if (c.url === LIVE && c.method === 'POST') {
      const { session, person } = JSON.parse(c.body ?? '{}') as { session: string; person: string };
      people.set(`s-${session}`, person);
      return Response.json({ session, secret: `s-${session}`, until: '2099-12-31T00:00:00Z', grant: true, tools: [{ id: 'mail.read', tier: 'person', product: 'graph.microsoft.com' }], skipped: [], all_risks: false, hub_waits: [] }, { status: 201 });
    }
    if (c.url.startsWith(`${LIVE}/`)) return Response.json({ ended: true });
    if (!c.url.startsWith(`${GATE}/tools/`)) return undefined;
    const me = people.get(c.headers['authorization']!.slice('Bearer '.length));
    const { path, query } = (JSON.parse(c.body ?? '{}') as { inputs: { path: string; query?: Record<string, string> } }).inputs;
    const answer = (body: unknown) => Response.json({ state: 'succeeded', text: `200 OK\n${JSON.stringify(body)}` });
    const held = mails.filter((m) => (m.to ?? 'gus@example.com') === me);
    if (path === '/v1.0/me/messages') return answer({ value: held.filter((m) => query!['$filter']!.includes(`<${m.id}@umbrella.example>`)).map((m) => ({ id: m.id })) });
    const at = /^\/v1\.0\/me\/messages\/([^/]+)(.*)$/.exec(path);
    const m = held.find((x) => x.id === at?.[1]);
    if (!m) return Response.json({ state: 'succeeded', text: '404 Not Found\n{}' });
    if (at![2] === '/attachments') return answer({ value: [{ id: 'f1', name: 'screen.txt', size: 5, isInline: false }, { id: 'f2', name: 'logo.png', size: 5, isInline: true }] });
    if (at![2] === '/attachments/f1/$value') return Response.json({ state: 'succeeded', text: '200 OK\n', file: { type: 'text/plain', data: btoa('blank') } });
    const html = m.html ?? '<style>p{color:red}</style><p>The screen is\nblank.</p><p>Both tills.</p>';
    return answer({ id: m.id, from: { emailAddress: { name: 'Dee Sample' } }, body: { contentType: 'html', content: `${html}<blockquote>an older mail</blockquote>` }, uniqueBody: { contentType: 'html', content: html }, internetMessageHeaders: m.answers ? [{ name: 'In-Reply-To', value: `<${m.answers}@umbrella.example>` }] : [], hasAttachments: true });
  };
  type Who = { headers: Record<string, string> };
  const list = async (who: Who) => (await s.t.json('/api/v1/service-desk/mail', { headers: who.headers })).body as { mail: { id: string; title: string; from: string; says: string; mine?: true; owed: { what: string } }[]; own: string | null };
  const post = (who: Who, path: string, body: unknown, method = 'POST') => s.t.json(`/api/v1/service-desk/mail/${path}`, { method, headers: who.headers, body: JSON.stringify(body) });
  const tickets = () => s.t.ctx.db.query<{ key: string; title: string; owner: string | null; created_at: Date }>("select i.key, i.title, i.owner_id as owner, i.created_at from items i where i.key like 'ASK-%' order by i.key");
  return { ...s, ...s.made, mails, list, post, tickets };
}

describe('customer mail on a desk', () => {
  test('stands with the one it came to until anyone on the desk writes back, and a teammate sees who wrote and when, never the words', async () => {
    const { t, gus, fay, bob, mails, list } = await desk({ id: 'm1', ago: 2 * HOUR }, { id: 'm2', ago: HOUR, subject: 'RE: Order screen is blank' });
    const { mail } = await list(gus);
    expect(mail.map((m) => [m.id, m.title, m.from, m.mine, m.owed.what])).toEqual([['mail:m1', 'Order screen is blank', 'Dee at Umbrella', true, 'answer']]);
    const theirs = await list(fay);
    expect(theirs.mail.map((m) => [m.title, m.mine])).toEqual([['Order screen is blank', undefined]]);
    expect(JSON.stringify(theirs)).not.toContain('Both tills');
    expect((await list(bob)).mail ?? []).toEqual([]);
    expect((await pageModel(t, '/desk', gus.headers, 'service-desk')).view.mail).toBe(true);
    mails.push({ id: 'm3', ago: HOUR / 2, out: true, to: 'fay@example.com' });
    expect((await list(gus)).mail).toEqual([]);
  });

  test('becomes one ticket of the customer in one press, with its words, its file, and the time it came, and only the one it came to presses', async () => {
    const { t, gus, fay, list, post, tickets, mails } = await desk({ id: 'm1', ago: 2 * HOUR });
    expect((await post(fay, 'bring', { mail: 'm1' })).status).toBe(403);
    expect((await post(fay, 'done', { mail: 'm1' })).status).toBe(403);
    const got = await post(gus, 'bring', { mail: 'm1' });
    expect([got.status, got.body]).toEqual([200, { key: 'ASK-1', href: '/w/shop-floor/work/ASK-1' }]);
    const [made] = await tickets();
    expect(made).toMatchObject({ title: 'Order screen is blank', owner: gus.principal.userId });
    expect(Math.abs(Date.now() - 2 * HOUR - +made!.created_at)).toBeLessThan(HOUR / 4);
    const page = JSON.stringify((await pageModel(t, '/w/shop-floor/work/ASK-1', gus.headers, 'ticket')).view);
    for (const held of ['The screen is blank.', 'Both tills.']) expect(page).toContain(held);
    expect(page).not.toContain('color:red');
    expect((await t.ctx.db.query<{ name: string }>("select payload ->> 'name' as name from jobs where kind = 'file-sweep'")).map((j) => j.name)).toEqual(['screen.txt']);
    expect(await t.ctx.db.query("select outside, display_name from users where email = 'dee@umbrella.example'")).toEqual([{ outside: true, display_name: 'Dee Sample' }]);
    expect((await list(gus)).mail).toEqual([]);
    expect((await post(gus, 'bring', { mail: 'm1' })).status).toBe(404);
    // What they write next on its thread joins it: a note of theirs, and no second ticket.
    mails.push({ id: 'm2', ago: HOUR, subject: 'RE: Order screen is blank', answers: 'm1', html: '<p>It is back now.</p>' });
    expect((await post(gus, 'bring', { mail: 'm2' })).body).toMatchObject({ key: 'ASK-1' });
    expect(await tickets()).toHaveLength(1);
    expect(JSON.stringify((await pageModel(t, '/w/shop-floor/work/ASK-1', gus.headers, 'ticket')).view.said)).toContain('It is back now.');
  });

  test('leaves the list when its reader says it needs no answer, and becomes a ticket by itself only for who chose it, from then on', async () => {
    const { t, ada, gus, fay, list, post, tickets, mails } = await desk({ id: 'm1', ago: 2 * HOUR });
    expect((await post(gus, 'done', { mail: 'm1' })).status).toBe(204);
    expect([(await list(gus)).mail, (await list(fay)).mail]).toEqual([[], []]);
    expect((await post(gus, 'own', { desk: 'no-such-desk' }, 'PUT')).status).toBe(404);
    expect((await post(gus, 'own', { desk: 'shop-floor' }, 'PUT')).body).toEqual({ own: 'shop-floor' });
    mails.push({ id: 'm2', ago: HOUR, subject: 'Before I chose' }, { id: 'm3', ago: -1000, subject: 'After I chose' }, { id: 'm4', ago: -1000, subject: 'To Fay', to: 'fay@example.com' });
    expect(await bringOwn(t.ctx, ada.principal.orgId, Date.now() + 5000)).toBe(1);
    expect(await bringOwn(t.ctx, ada.principal.orgId, Date.now() + 5000)).toBe(0);
    expect((await tickets()).map((i) => i.title)).toEqual(['After I chose']);
    await t.json('/api/v1/workspaces/shop-floor/desk', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ remove: ['gus@example.com'] }) });
    await bringOwn(t.ctx, ada.principal.orgId);
    expect(await t.ctx.db.query('select user_id from desk_mail_own')).toEqual([]);
  });

  test('from an address nobody can name is not lost: it stands by that address, has a page, waits for a person to look, and comes with no customer guessed', async () => {
    const { t, ada, gus, fay, list, post, tickets, mails } = await desk({ id: 'm1', ago: 2 * HOUR, from: 'hal@globex.example' });
    expect((await list(fay)).mail.map((m) => [m.from, m.says])).toEqual([['hal@globex.example', 'Nobody has said which customer this is. It came to their own mailbox.']]);
    const customers = async () => ((await t.json('/api/v1/service-desk/customers', { headers: gus.headers })).body as { customers: { key: string; name: string; mails: number; last?: { how: string } }[] }).customers;
    expect(await customers()).toMatchObject([{ key: 'mail-address:hal@globex.example', name: 'hal@globex.example', mails: 1 }]);
    const story = async (key: string) => (await t.json(`/api/v1/service-desk/customers/${encodeURIComponent(key)}`, { headers: gus.headers })).body as { name: string; open: unknown[]; past: { title: string; kind: string }[] };
    expect(await story('mail-address:hal@globex.example')).toMatchObject({ name: 'hal@globex.example', open: [{ id: 'mail:m1' }], past: [{ kind: 'mail', title: 'Order screen is blank' }] });
    expect((await t.json('/api/v1/service-desk/customers/mail-address%3Anobody%40globex.example', { headers: gus.headers })).status).toBe(404);
    expect((await pageModel(t, '/desk/customers/mail-address%3Ahal%40globex.example', gus.headers, 'desk-customer')).view.name).toBe('hal@globex.example');
    await post(gus, 'own', { desk: 'shop-floor' }, 'PUT');
    mails.push({ id: 'm2', ago: -1000, from: 'hal@globex.example', subject: 'A second thing' });
    expect(await bringOwn(t.ctx, ada.principal.orgId, Date.now() + 5000)).toBe(0);
    expect((await post(gus, 'bring', { mail: 'm1' })).body).toMatchObject({ key: 'ASK-1' });
    expect(await t.ctx.db.query("select target from item_links where rel = 'about'")).toEqual([]);
    expect(await tickets()).toHaveLength(1);
    mails.push({ id: 'm3', ago: HOUR / 2, from: 'hal@globex.example', subject: 'A third thing' });
    const [hal] = await customers();
    expect(hal!.key).toMatch(/^hub-user:/);
    expect(hal).toMatchObject({ name: 'Dee Sample', mails: 2, tickets: 1 });
    expect((await story(hal!.key)).past.map((m) => m.title).sort()).toEqual(['A second thing', 'A third thing', 'Order screen is blank']);
    mails.push({ id: 'm4', ago: -2000, from: 'hal@globex.example', out: true });
    expect((await list(gus)).mail).toEqual([]);
  });

  test('keeps the lines of its words, and nothing of how they were drawn', () => {
    expect(mailWords({ contentType: 'html', content: '<head><title>x</title></head><p>One\nline &amp; more</p><ul><li>a</li><li>b</li></ul><!-- c --><p>End</p>' })).toBe('One line & more\n\n- a\n- b\n\nEnd');
    expect(mailWords({ contentType: 'text', content: 'One\r\n\r\n\r\nTwo ' })).toBe('One\n\nTwo');
  });
});
