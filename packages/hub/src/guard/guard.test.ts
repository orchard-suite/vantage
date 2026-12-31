/** What stands between a stranger and the hub: shut doors, counted guesses, a caller's true address, and an admin who hears of a guesser. */
import { describe, expect, test } from 'bun:test';
import { bare, SAMPLE_YAML, world, type TestApp } from '../testing.ts';
import { addressKey, callerAddress } from './address.ts';
import { BEFORE, DOORS, openDoor } from './doors.ts';
import { FREE_TRIES } from './guesses.ts';
import { WATCH } from './watch.ts';
import { PASSCODE_TRIES } from '../guest.ts';
import { sealSession } from '../auth/session.ts';

const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

/** An admin, and Ada's diagram behind a link with a passcode. */
const locked = world(async (t) => {
  const admin = await t.bearer('admin', { admin: true });
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
  const link = await t.json(`/api/v1/workspaces/${ws.slug}/documents/sample/guest-links`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ passcode: '481516' }) });
  return { admin: { id: admin.principal.userId, headers: admin.headers }, ada: ada.principal.userId, id: link.body['id'] as string, token: new URL(link.body['url'] as string).pathname.slice(3) };
});

const suspicions = (t: TestApp) => t.ctx.db.query<{ kind: string; target: string }>("select details ->> 'kind' as kind, target from audit where what = 'abuse.suspected'");
const told = async (t: TestApp, userId: string) => (await t.ctx.db.query<{ title: string }>("select title from notifications where user_id = $1 and kind = 'security'", [userId])).map((n) => n.title);

describe('the doors', () => {
  test('a route nobody listed answers a caller with no sign-in, or a listed door is gone', async () => {
    const t = await bare();
    const sample = (path: string): string => path.replace(/:\w+(\{[^}]*\})?\??/g, 'x').replace(/\*$/, 'x');
    const routes = [...new Map(t.app.routes.filter((r) => r.path !== '*' && r.path !== '/*').map((r) => [`${r.method} ${r.path}`, r])).values()];
    expect(routes.length).toBeGreaterThan(500);
    const open: string[] = [];
    for (const r of routes) {
      const path = sample(r.path);
      const method = r.method === 'ALL' ? 'POST' : r.method;
      if (openDoor(method, path, undefined) || BEFORE.some((b) => b.test(path))) continue;
      const res = await t.app.request(path, { method, ...(method === 'GET' ? {} : { body: '{}', headers: { 'content-type': 'application/json' } }) });
      if (res.status !== 401) open.push(`${res.status} ${r.method} ${r.path}`);
    }
    expect(open).toEqual([]);
    const real = routes.map((r) => ({ method: r.method, path: sample(r.path) }));
    const at = (d: { method: string; path: string }) => real.some((r) => (r.method === d.method || r.method === 'ALL') && r.path === sample(d.path.replace(/^\/(w|embed)\/g\//, '/$1/:workspace/')));
    expect(DOORS.filter((d) => !at(d)).map((d) => `${d.method} ${d.path}`)).toEqual([]);
  });

  test("a guest's door opens for a guest link's file alone", async () => {
    expect([openDoor('GET', '/api/bundle', 'g/abc') !== undefined, openDoor('GET', '/api/bundle', 'shop/map'), openDoor('GET', '/w/shop/map/api/bundle', undefined)]).toEqual([true, undefined, undefined]);
  });
});

describe('guessing', () => {
  test('a script that sends every passcode at once is judged on a few, from however many addresses, and the right one waits too', async () => {
    const t = await locked();
    const say = (passcode: string, from: string) => t.app.request(`/g/${t.made.token}`, { method: 'POST', headers: { ...FORM, 'x-forwarded-for': from }, body: `passcode=${passcode}` });
    const all = await Promise.all(Array.from({ length: 40 }, (_, i) => say(String(100000 + i), `198.51.100.${i}`)));
    const by = (status: number) => all.filter((r) => r.status === status).length;
    expect([by(403), by(429)]).toEqual([FREE_TRIES, 40 - FREE_TRIES]);
    const right = await say('481516', '203.0.113.9');
    expect([right.status, Number(right.headers.get('retry-after')) > 0]).toEqual([429, true]);
    // The wait over, the right one opens it; a passcode in an address never does.
    await t.ctx.db.query("update guess_counts set wait_until = now() - interval '1 second'");
    expect((await t.app.request(`/api/bundle?file=g/${t.made.token}&passcode=481516`)).status).toBe(403);
    expect((await say('481516', '203.0.113.9')).status).toBe(303);
  });

  test('a link that took too many wrong passcodes in its life closes, and its maker and an admin hear of it', async () => {
    const t = await locked();
    await t.ctx.db.query("insert into guess_counts (door, subject, run, total) values ('passcode', $1, 0, $2)", [t.made.id, PASSCODE_TRIES - 1]);
    expect((await t.app.request(`/g/${t.made.token}`, { method: 'POST', headers: FORM, body: 'passcode=000000' })).status).toBe(403);
    expect((await t.app.request(`/g/${t.made.token}`)).status).toBe(404);
    expect(await suspicions(t)).toEqual([{ kind: 'passcode', target: `guest_link:${t.made.id}` }]);
    expect([await told(t, t.made.ada), await told(t, t.made.admin.id)]).toEqual([['Your guest link to Sample is closed'], ["Someone guessed at a guest link's passcode"]]);
  });

  test("a signed-in person who guesses at devices' codes is made to wait", async () => {
    const t = await locked();
    const headers = { ...FORM, cookie: `vantage_session=${await sealSession(t.ctx.config.SESSION_SECRET, t.made.ada)}`, origin: 'http://hub.test' };
    const code = ((await t.json('/auth/device', { method: 'POST', body: JSON.stringify({ name: 'laptop-1', client: 'vantage' }) })).body['user_code'] as string).toLowerCase();
    // The page says who asks before anything is approved, and takes the code however it is typed.
    expect(await (await t.app.request(`/auth/device/approve?code=${code}`, { headers })).text()).toContain('Let vantage act as you?');
    const tries = [];
    for (let i = 0; i < FREE_TRIES + 1; i++) tries.push((await t.app.request('/auth/device/approve', { method: 'POST', headers, body: `code=WRNG${i}` })).status);
    expect(tries).toEqual([...Array<number>(FREE_TRIES).fill(404), 429]);
    expect((await t.app.request('/auth/device/approve', { method: 'POST', headers, body: `code=${code}` })).status).toBe(429);
  });
});

describe('who is calling', () => {
  test('an address a caller made up is never believed, and one caller of IPv6 is one', () => {
    const from = (xff: string | undefined, hops: number, peer?: string) => callerAddress(new Request('http://hub.test/', xff === undefined ? {} : { headers: { 'x-forwarded-for': xff, 'x-real-ip': '9.9.9.9' } }), hops, peer);
    expect(from('1.1.1.1, 203.0.113.9', 1)).toBe('203.0.113.9');
    expect(from('1.1.1.1, 203.0.113.9, 10.0.0.1', 2)).toBe('203.0.113.9');
    expect(from('1.1.1.1', 0, '203.0.113.9')).toBe('203.0.113.9');
    expect(from('203.0.113.9', 2, '10.0.0.7')).toBe('10.0.0.7');
    expect(from('203.0.113.9:4711', 1)).toBe('203.0.113.9');
    expect(from('<script>', 1)).toBe('unknown');
    // An edge's own header is read only when the hub is told to trust it.
    const edged = (header?: string) => callerAddress(new Request('http://hub.test/', { headers: { 'x-forwarded-for': '10.0.0.1', 'cf-connecting-ip': '203.0.113.9' } }), 1, undefined, header);
    expect([edged(), edged('Cf-Connecting-Ip'), edged('X-Other')]).toEqual(['10.0.0.1', '203.0.113.9', '10.0.0.1']);
    expect([addressKey('2001:db8:0:1::5'), addressKey('2001:db8::1:2:3:4:5')]).toEqual(['2001:db8:0:1::/64', '2001:db8:0:1::/64']);
  });

  test('many different keys from one address reach an admin once; the same dead key again and again never does', async () => {
    const t = await locked();
    const call = (key: string) => t.app.request('/api/v1/me', { headers: { authorization: `Bearer ${key}`, 'x-forwarded-for': '198.51.100.7' } });
    for (let i = 0; i < WATCH.keys * 2; i++) await call('vpt_same');
    expect(await suspicions(t)).toEqual([]);
    for (let i = 0; i < WATCH.keys * 2; i++) await call(`vpt_guess${i}`);
    expect(await suspicions(t)).toEqual([{ kind: 'keys', target: 'address:198.51.100.7' }]);
    expect(await told(t, t.made.admin.id)).toEqual(['Someone may be guessing keys to Vantage']);
    expect(await told(t, t.made.ada)).toEqual([]);
  });

  test('a connector asking which new files the hub holds alarms nobody, and one refused far and wide reaches an admin by its name', async () => {
    const t = await locked();
    const ada = await t.bearer('ada');
    const client = await t.connector('files-app');
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    const made = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Tracker', slug: 'tracker', connector: 'push', clientId: 'files-app' }) });
    const ask = async (path: string) => (await t.app.request(`/api/v1/connector/${path}`, { method: 'HEAD', headers: client })).status;
    for (let i = 0; i < WATCH.probing; i++) expect(await ask(`${made.body['id'] as string}/files/${i.toString(16).padStart(64, '0')}`)).toBe(404);
    expect(await suspicions(t)).toEqual([]);
    for (let i = 0; i < WATCH.probing; i++) await ask(`not-mine-${i}`);
    expect(await suspicions(t)).toEqual([{ kind: 'probing', target: 'connector-client:files-app' }]);
    expect(await told(t, t.made.admin.id)).toEqual(['The connector Tracker was refused 100 different things']);
  });

  test('a session its person signed out of opens nothing for whoever copied it', async () => {
    const t = await locked();
    const cookie = `vantage_session=${await sealSession(t.ctx.config.SESSION_SECRET, t.made.ada)}`;
    const other = `vantage_session=${await sealSession(t.ctx.config.SESSION_SECRET, t.made.ada)}`;
    expect((await t.app.request('/api/v1/me', { headers: { cookie } })).status).toBe(200);
    await t.app.request('/auth/logout', { headers: { cookie } });
    expect([(await t.app.request('/api/v1/me', { headers: { cookie } })).status, (await t.app.request('/api/v1/me', { headers: { cookie: other } })).status]).toEqual([401, 200]);
  });
});
