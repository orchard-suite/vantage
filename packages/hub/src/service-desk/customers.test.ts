/** A desk beside its estate's catalog (VAN-5108, VAN-3224): its customers, who may look at them, which word ends a missed call's wait, and the hours its phones keep. */
import { describe, expect, test } from 'bun:test';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { agent } from '../mcp/testing.ts';
import { putSecret } from '../secrets.ts';
import { pageModel, world } from '../testing.ts';
import type { CustomerRow, CustomerStory, TicketCustomer } from './customers/shape.ts';
import { phoneHours } from './playbook/phone-hours.ts';
import type { Answer } from './playbook/questions.ts';

const DAY_CALLS = JSON.stringify({ call: 'call', queue: 'call_queue', customer: { kind: 'store', relation: 'store', noun: 'store' }, contact: { kind: 'store_contact', relation: 'contact', customer: 'store' } });
const CATALOG_ASK = JSON.stringify({ url: 'https://catalog.example.com', token: 'catalog-ask' });
const MINUTE = 60_000;

/** Gus and Fay work Ada's desk, which Hal runs, and Cy reads its numbers. Bob and Dee, two customers, each asked it for something. */
const shop = world(
  async (t) => {
    await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, DEFAULT_ORG, 'catalog-ask', 'x');
    const [ada, hal, gus, fay, cy, bob, dee] = [await t.bearer('ada', { admin: true }), await t.bearer('hal'), await t.bearer('gus'), await t.bearer('fay'), await t.bearer('cy'), await t.bearer('bob'), await t.bearer('dee')];
    const send = async (who: { headers: Record<string, string> }, path: string, method: string, body: unknown): Promise<void> => {
      const r = await t.json(`/api/v1${path}`, { method, headers: { ...who.headers, 'idempotency-key': JSON.stringify(body) }, body: JSON.stringify(body) });
      expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    };
    await send(ada, '/workspaces', 'POST', { name: 'Shop' });
    await send(ada, '/workspaces/shop/documents', 'POST', { yaml: 'title: Requests\nkind: { prefix: ASK, name: Requests, base: request }\nviews: []\n' });
    await send(ada, '/workspaces/shop/desk', 'PUT', { agents: ['gus@example.com', 'fay@example.com'], managers: ['hal@example.com'], readers: ['cy@example.com'], phones: ['support'] });
    await send(bob, '/items', 'PUT', { kind: 'ASK', title: 'Price labels print half', body: 'Since this morning.' });
    await send(dee, '/items', 'PUT', { kind: 'ASK', title: 'The order screen is blank', body: 'On both tills.' });
    return { hal, gus, fay, cy, bob, dee };
  },
  { env: { DAY_CALLS, CATALOG_ASK, SECRETS_KEY: '0'.repeat(64) } },
);

interface Thing { readonly blueprint: string; readonly key: string; readonly title: string; readonly fields: Record<string, unknown>; readonly relations: Record<string, readonly { blueprint: string; key: string; title: string }[]> }
type Filter = { readonly and?: readonly Filter[]; readonly or?: readonly Filter[]; readonly relation?: string; readonly target?: string; readonly field?: string; readonly op?: string; readonly value?: unknown };

const NAMES: Readonly<Record<string, string>> = { acme: 'Acme', umbrella: 'Umbrella', bob: 'Bob Sample', dee: 'Dee Sample' };
const ref = (blueprint: string, key: string) => ({ blueprint, key, title: NAMES[key] ?? key });
const contact = (key: string, of: string): Thing => ({ ...ref('store_contact', key), fields: { emails: [`${key}@example.com`], phones: [] }, relations: { store: [ref('store', of)] } });
/** A call from someone at a store, so many minutes ago, that nobody answered unless Fay did. */
const call = (key: string, ago: number, of: string, who: string, taken = false): Thing => ({
  blueprint: 'call',
  key,
  title: key,
  fields: { started_at: new Date(Date.now() - ago * MINUTE).toISOString(), caller_number: '+13125550104', ...(taken ? { outcome: 'answered', talk_seconds: 120, ended_at: new Date(Date.now() - ago * MINUTE).toISOString() } : { outcome: 'unanswered', callback: 'open' }) },
  relations: { queue: [ref('call_queue', 'support')], store: [ref('store', of)], contact: [ref('store_contact', who)], agents: taken ? [{ blueprint: 'person', key: 'fay@example.com', title: 'Fay Example' }] : [], rang: [] },
});

const holds = (t: Thing, f: Filter): boolean => {
  if (f.and) return f.and.every((x) => holds(t, x));
  if (f.or) return f.or.some((x) => holds(t, x));
  if (f.relation) return (t.relations[f.relation] ?? []).some((o) => f.op === 'exists' || f.target === o.key || f.target === `${o.blueprint}:${o.key}`);
  const v = t.fields[f.field!];
  if (f.op === 'contains') return Array.isArray(v) && v.includes(f.value);
  if (f.op === 'gte') return String(v) >= String(f.value);
  if (f.op === 'lt') return String(v) < String(f.value);
  return v === f.value;
};

type Who = { readonly headers: Record<string, string> };

/** The desk beside a catalog that holds these calls, and shows Fay nothing of Umbrella. */
async function desk(...calls: Thing[]) {
  const things = [...calls, contact('bob', 'acme'), contact('dee', 'umbrella'), ...['acme', 'umbrella'].map((k): Thing => ({ ...ref('store', k), fields: {}, relations: {} }))];
  const sees = (t: Thing, who: string | null): boolean => who !== 'fay@example.com' || (t.key !== 'umbrella' && !(t.relations['store'] ?? []).some((s) => s.key === 'umbrella'));
  const fetch = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const mine = things.filter((t) => sees(t, url.searchParams.get('for')));
    const one = /^\/v1\/entities\/([^/]+)\/([^/]+)$/.exec(url.pathname);
    const kind = /^\/v1\/blueprints\/([^/]+)$/.exec(url.pathname)?.[1];
    if (kind) return Response.json({ id: kind, title: kind, fields: {} });
    if (one) {
      const t = mine.find((x) => x.blueprint === one[1] && x.key === decodeURIComponent(one[2]!));
      return t ? Response.json(t) : Response.json({ error: 'not found' }, { status: 404 });
    }
    const entities = mine.filter((t) => t.blueprint === url.searchParams.get('blueprint') && holds(t, JSON.parse(url.searchParams.get('filter') ?? '{"and":[]}') as Filter));
    return Response.json({ entities, total: entities.length });
  }) as typeof globalThis.fetch;
  const t = await shop({ fetch });
  const get = async <T>(who: Who, path: string) => { const r = await t.json(`/api/v1/service-desk/${path}`, { headers: who.headers }); return { status: r.status, body: r.body as T }; };
  const list = async (who: Who) => (await get<{ customers: CustomerRow[] }>(who, 'customers')).body.customers;
  /** A person's own reply, as their browser sends it. */
  const reply = async (who: string, ticket: string) => expect((await t.json(`/api/v1/items/${ticket}/notes`, { method: 'POST', headers: { 'x-forwarded-user': who, 'x-forwarded-email': `${who}@example.com`, origin: t.ctx.config.PUBLIC_URL, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ text: 'Please change the roll.', audience: 'public' }) })).status).toBeLessThan(300);
  const owed = async (who: Who) => (await get<{ calls: { title: string }[] }>(who, 'calls')).body.calls.map((c) => c.title);
  return { t, ...t.made, get, list, reply, owed };
}

describe('the customers of a desk', () => {
  test('open only for who works it, and hold only what the catalog shows the one who looks', async () => {
    const { t, gus, fay, cy, bob, list, get } = await desk(call('c1', 30, 'umbrella', 'dee'));
    expect((await list(gus)).map((c) => [c.name, c.tickets, c.calls]).sort()).toEqual([['Acme', 1, 0], ['Umbrella', 1, 1]]);
    for (const who of [cy, bob]) {
      expect([(await list(who)).length, (await get(who, 'customers/store:acme')).status, (await t.json('/desk/customers', { headers: who.headers })).status]).toEqual([0, 404, 404]);
      expect((await get<{ customer: unknown }>(who, 'customers/ticket/ASK-1')).body.customer).toBeNull();
    }
    // Fay may not see Umbrella there, so its ticket stands under the one who asked, and the call is no row of hers.
    expect((await list(fay)).map((c) => [c.name.toLowerCase().split('@')[0], c.tickets, c.calls]).sort()).toEqual([['acme', 1, 0], ['dee', 1, 0]]);
    expect((await get(fay, 'customers/store:umbrella')).status).toBe(404);
    const a = await agent(t, gus.headers);
    expect(await a.call('vantage_read', { addresses: ['catalog/store/acme'] })).toContain('Price labels print half');
  });

  test('are owed no call once someone answered the caller on their ticket, and still are when the answer went to another one', async () => {
    const { gus, get, reply, owed, list } = await desk(call('c1', 30, 'acme', 'bob'), call('c2', 20, 'umbrella', 'dee'));
    const beside = async () => (await get<{ customer: TicketCustomer }>(gus, 'customers/ticket/ASK-1')).body.customer;
    expect([(await beside()).name, (await beside()).called?.number]).toEqual(['Acme', '+13125550104']);
    await reply('gus', 'ASK-1');
    expect(await owed(gus)).toEqual(['Missed call from Dee']);
    expect((await beside()).called).toBeUndefined();
    expect((await list(gus)).find((c) => c.name === 'Acme')).toMatchObject({ calls: 0, last: { me: true, how: 'ticket' } });
    const { body } = await get<CustomerStory>(gus, 'customers/store:acme');
    expect(body.past.map((x) => [x.kind, x.bad])).toEqual([['ticket', undefined], ['call', undefined]]);
    expect(body.past.some((x) => x.title.includes('order screen'))).toBe(false);
  });

  test('stand out when they called again and nobody answered, counted only since somebody reached them', async () => {
    const { gus, list } = await desk(call('c1', 300, 'acme', 'bob'), call('c2', 200, 'acme', 'bob', true), call('c3', 100, 'acme', 'bob'), call('c4', 50, 'acme', 'bob'), call('c5', 40, 'umbrella', 'dee'));
    expect((await list(gus)).map((c) => [c.name, c.again, c.last?.how]).sort()).toEqual([['Acme', 2, 'call'], ['Umbrella', undefined, undefined]]);
  });
});

describe("the hours of a desk's phones", () => {
  test('fill in its Playbook, and a holiday only the phones keep stays in front of its manager until the desk keeps it', async () => {
    const day = new Date(Date.now() + 14 * 24 * 60 * MINUTE);
    while (day.getUTCDay() % 6 === 0) day.setUTCDate(day.getUTCDate() + 1);
    const closed = day.toISOString().slice(0, 10);
    const week = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((d) => `${d} 08:00-18:00`);
    const { t, hal, gus, get } = await desk({ ...ref('call_queue', 'support'), fields: { hours: week, holidays: [closed] }, relations: {} });
    const told = async (who: Who) => (await get<{ needs: { id: string; title: string }[] }>(who, 'team/shop')).body.needs.filter((n) => n.id === 'hours').map((n) => n.title);
    const ask = async () => (await pageModel(t, '/playbook/shop/hours', hal.headers, 'playbook')).view as unknown as { filled?: { answer: Answer } };
    const decide = async (a: Answer) => expect((await t.json('/api/v1/playbook/shop/hours', { method: 'PUT', headers: hal.headers, body: JSON.stringify({ ...a, new: 'We keep the hours of our phones' }) })).status).toBeLessThan(300);

    expect(await told(hal)).toEqual(['The phones are open 8:00 AM to 6:00 PM, Monday to Saturday']);
    expect(await told(gus)).toEqual([]);
    const { answer } = (await ask()).filled!;
    expect(answer).toMatchObject({ pick: ['own'], with: { opens: '08:00', closes: '18:00', week: 'mon-sat', closed } });
    expect(await (await agent(t, hal.headers)).call('vantage_outline', { addresses: ['playbook/shop'] })).toContain(`closed: ${closed}`);

    // Hours of their own, without the day.
    await decide({ ...answer, with: { ...answer.with, closed: '' } });
    expect((await told(hal))[0]).toStartWith('The phones are closed on');
    await decide((await ask()).filled!.answer);
    expect(await told(hal)).toEqual([]);
    expect((await ask()).filled).toBeUndefined();
  });

  test('run from the first queue that opens to the last that closes, and a day one of them works is no holiday', () => {
    const both = phoneHours([{ hours: ['mon 08:00-12:00', 'mon 13:00-17:00', 'sat 09:00-12:00'], holidays: ['2027-01-18', '2027-05-31'] }, { hours: ['mon 07:00-16:00', 'nonsense'], holidays: ['2027-01-18', '2026-12-25'] }, { hours: [], holidays: [] }], '2027-01-02')!;
    expect([both.open, both.closed]).toEqual([{ opens: '07:00', closes: '17:00', week: 'mon-sat', even: false }, ['2027-01-18']]);
    expect(phoneHours([{ hours: [], holidays: [] }], '2027-01-02')).toBeUndefined();
  });
});
