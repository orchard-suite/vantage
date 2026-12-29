import { describe, expect, test } from 'bun:test';
import { pageModel, world, SAMPLE_YAML, type TestApp } from '../testing.ts';
import { VIEW_AS_COOKIE } from '../auth/view-as.ts';

const ADMIN = { 'x-forwarded-user': 'alpha@example.com' };
const BETA = { 'x-forwarded-user': 'beta@example.com', 'x-forwarded-groups': 'sales' };
const GAMMA = { 'x-forwarded-user': 'gamma@example.com' };

/** A hub where alpha (the first to sign in, so an admin), beta, and gamma have each signed in once. */
const signedIn = world(async (t) => {
  for (const h of [ADMIN, BETA, GAMMA]) expect((await t.json('/api/v1/me', { headers: h })).status).toBe(200);
  const rows = await t.ctx.db.query<{ id: string; subject: string }>('select id, subject from users');
  const id = (s: string): string => rows.find((r) => r.subject === s)!.id;
  return { alpha: id('alpha@example.com'), beta: id('beta@example.com'), gamma: id('gamma@example.com') };
});

async function hub(): Promise<{ t: TestApp; origin: string; ids: Record<'alpha' | 'beta' | 'gamma', string> }> {
  const t = await signedIn();
  return { t, origin: new URL(t.ctx.config.PUBLIC_URL).origin, ids: t.made };
}

/** The view cookie a start answered with, as a cookie header. */
function cookieOf(res: Response): string {
  const set = res.headers.getSetCookie().find((c) => c.startsWith(`${VIEW_AS_COOKIE}=`));
  if (!set) throw new Error('no view cookie');
  return set.split(';')[0]!;
}

async function start(t: TestApp, origin: string, as: Record<string, string>, person: string): Promise<Response> {
  return t.app.request('/view-as', { method: 'POST', headers: { ...as, origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ person }).toString() });
}

const slugs = async (t: TestApp, headers: Record<string, string>): Promise<string[]> => ((await t.json('/api/v1/workspaces', { headers })).body['workspaces'] as { slug: string }[]).map((w) => w.slug).sort();

describe('a Platform admin viewing as someone', () => {
  test('sees the hub as that person: their identity and their spaces, never the admin console', async () => {
    const { t, origin, ids } = await hub();
    const started = await start(t, origin, ADMIN, ids.beta);
    expect(started.status).toBe(303);
    expect(started.headers.get('location')).toBe('/');
    const viewing = { ...ADMIN, cookie: cookieOf(started) };

    const me = (await t.json('/api/v1/me', { headers: viewing })).body;
    expect(me['subject']).toBe('beta@example.com');
    expect(me['admin']).toBe(false);
    expect((me['teams'] as string[]).length).toBe(1);
    expect(await slugs(t, viewing)).toEqual(await slugs(t, BETA));
    expect(await slugs(t, viewing)).not.toEqual(await slugs(t, ADMIN));

    // Beta is no admin, so the admin console is not theirs.
    expect((await t.app.request('/admin', { headers: viewing })).status).toBe(403);

    const audited = await t.ctx.db.query<{ who: string; target: string }>("select who, target from audit where what = 'view_as.start'");
    expect(audited).toEqual([{ who: ids.alpha, target: `user:${ids.beta}` }]);

    // From the admin page that holds the button, which the person may not open.
    const fromAdmin = await t.app.request('/view-as', { method: 'POST', headers: { ...ADMIN, origin, referer: `${origin}/admin/people-and-agents?tab=access`, 'content-type': 'application/json' }, body: JSON.stringify({ person: ids.beta }) });
    expect(fromAdmin.headers.get('location')).toBe('/');
  });

  test('only reads: a write is refused and nothing is made, a read sent as a POST passes, a presence beat is dropped', async () => {
    const { t, origin, ids } = await hub();
    const viewing = { ...ADMIN, origin, cookie: cookieOf(await start(t, origin, ADMIN, ids.beta)) };
    const ws = (await slugs(t, viewing))[0]!;
    const before = await t.ctx.db.query<{ n: number }>('select count(*)::int as n from documents');

    const write = await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: viewing, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
    expect(write.status).toBe(403);
    expect((await t.json('/api/v1/tokens', { method: 'POST', headers: viewing, body: JSON.stringify({ name: 'sneaky' }) })).status).toBe(403);
    expect(await t.ctx.db.query<{ n: number }>('select count(*)::int as n from documents')).toEqual(before);
    expect((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from tokens where name = 'sneaky'"))[0]!.n).toBe(0);

    expect((await t.json('/api/v1/preview', { method: 'POST', headers: viewing, body: JSON.stringify({ yaml: SAMPLE_YAML }) })).status).toBe(200);
    expect((await t.app.request('/api/presence?file=x/y', { method: 'POST', headers: viewing })).status).toBe(204);
  });

  test('switching acts as the admin, and Exit and signing out end the view', async () => {
    const { t, origin, ids } = await hub();
    const first = { ...ADMIN, origin, cookie: cookieOf(await start(t, origin, ADMIN, ids.beta)) };
    const switched = await start(t, origin, first, ids.gamma);
    expect(switched.status).toBe(303);
    expect((await t.json('/api/v1/me', { headers: { ...ADMIN, cookie: cookieOf(switched) } })).body['subject']).toBe('gamma@example.com');

    const exit = await t.app.request('/view-as/exit', { method: 'POST', headers: { ...first, referer: `${origin}/w/x` } });
    expect(exit.status).toBe(303);
    expect(exit.headers.get('location')).toBe('/w/x');
    expect(exit.headers.getSetCookie().some((c) => c.startsWith(`${VIEW_AS_COOKIE}=;`) && c.includes('Max-Age=0'))).toBe(true);

    const out = await t.app.request('/auth/logout', { headers: first });
    expect(out.headers.getSetCookie().some((c) => c.startsWith(`${VIEW_AS_COOKIE}=;`))).toBe(true);
    // Signing out is the admin's own act, recorded as theirs.
    expect((await t.ctx.db.query<{ who: string }>("select who from audit where what = 'auth.signout'")).map((r) => r.who)).toEqual([ids.alpha]);
  });
});

describe('who may view as someone', () => {
  test('nobody but a Platform admin in the browser: a person, a stolen cookie, and a token are each refused or ignored', async () => {
    const { t, origin, ids } = await hub();
    expect((await start(t, origin, BETA, ids.gamma)).status).toBe(403);
    expect((await start(t, origin, ADMIN, ids.alpha)).status).toBe(400);
    expect((await start(t, origin, ADMIN, 'nobody')).status).toBe(404);

    const cookie = cookieOf(await start(t, origin, ADMIN, ids.gamma));
    // Beta holding the admin's cookie stays beta, and the cookie is cleared.
    const stolen = await t.app.request('/api/v1/me', { headers: { ...BETA, cookie } });
    expect(((await stolen.json()) as { subject: string }).subject).toBe('beta@example.com');
    expect(stolen.headers.getSetCookie().some((c) => c.startsWith(`${VIEW_AS_COOKIE}=;`))).toBe(true);

    // A token of the admin's never views as anyone.
    const pat = await t.bearer('alpha@example.com');
    expect((await t.json('/api/v1/me', { headers: { ...pat.headers, cookie } })).body['subject']).toBe('alpha@example.com');
    const viaToken = await t.app.request('/view-as', { method: 'POST', headers: { ...pat.headers, 'content-type': 'application/x-www-form-urlencoded' }, body: `person=${ids.beta}` });
    expect(viaToken.status).toBe(403);
  });

  test('a person disabled after the view began is no longer viewed', async () => {
    const { t, origin, ids } = await hub();
    const cookie = cookieOf(await start(t, origin, ADMIN, ids.beta));
    await t.ctx.db.query('update users set disabled_at = now() where id = $1', [ids.beta]);
    expect((await t.json('/api/v1/me', { headers: { ...ADMIN, cookie } })).body['subject']).toBe('alpha@example.com');
    expect((await start(t, origin, ADMIN, ids.beta)).status).toBe(404);
  });
});

describe("an admin's look at a person (VAN-2036 point 6)", () => {
  test('never shows to that person, even a System Reader, and a view as them shows to everyone else who reads Changes', async () => {
    const { t, origin, ids } = await hub();
    await t.ctx.db.query("update users set system_role = 'reader' where id = $1", [ids.gamma]);
    // A sign-in the front door has not seen, so gamma reads as the System Reader they now are.
    const reader = { ...GAMMA, 'x-forwarded-email': 'gamma@example.com' };
    const area = String((await t.json(`/api/v1/admin/users/${ids.gamma}`, { method: 'PATCH', headers: { ...ADMIN, origin }, body: JSON.stringify({ area: true }) })).body['area']);
    expect((await t.json(`/api/v1/workspaces/${area}?restricted=read`, { headers: ADMIN })).status).toBe(200);
    await start(t, origin, ADMIN, ids.gamma);
    const looks = await t.ctx.db.query<{ what: string; about: string }>("select what, details ->> 'about' as about from audit where what in ('view_as.start', 'restricted.read') order by what");
    expect(looks).toEqual([{ what: 'restricted.read', about: ids.gamma }, { what: 'view_as.start', about: ids.gamma }]);

    const acts = async (headers: Record<string, string>): Promise<string[]> => ((await t.json('/api/v1/audit', { headers })).body['audit'] as { what: string }[]).map((a) => a.what);
    expect(await acts(reader)).not.toContain('view_as.start');
    expect(await acts(reader)).not.toContain('restricted.read');
    // A read of an area shows to no one, a Platform admin included (VAN-2039); a view as someone shows to the rest.
    expect(await acts(ADMIN)).toContain('view_as.start');
    expect(await acts(ADMIN)).not.toContain('restricted.read');

    const space = (await t.json(`/api/v1/audit?workspace=${area}`, { headers: reader })).body['audit'] as { what: string }[];
    expect(space.map((a) => a.what)).not.toContain('restricted.read');
    const settings = (await pageModel(t, `/settings/spaces/${area}`, reader, 'space-settings')).view;
    expect(settings.activity.map((a) => a.verb)).not.toContain('restricted read');

    const changes = await t.app.request('/admin/changes', { headers: reader });
    expect(changes.status).toBe(200);
    const page = await changes.text();
    expect(page).not.toMatch(/viewed the hub as|read the restricted area/);
    expect(await (await t.app.request('/admin/changes', { headers: ADMIN })).text()).toMatch(/viewed the hub as/);
  });
});
