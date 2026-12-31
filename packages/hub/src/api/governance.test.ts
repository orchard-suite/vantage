/** The hub's governance switches: who makes team spaces, publications an admin approves, guest links off, sign-in groups, and the admin's pages. */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bare, fakeFetch, SAMPLE_YAML, world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { enqueue } from '../worker/jobs.ts';
import { createHubApp } from '../web/app.ts';
import type { OidcProvider } from '../auth/oidc.ts';
import { FLOW_COOKIE } from '../auth/session.ts';
import { ResponseBodyError } from 'openid-client';
import { createLogger } from '../log.ts';

/** Ada, the hub's admin, and Grace, who keeps a diagram in her own space. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const grace = await t.bearer('grace');
  const ws = ((await t.json('/api/v1/workspaces', { headers: grace.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: grace.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
  await createWorker(t.ctx).drain();
  return { ada: ada.headers, grace: grace.headers, graceId: grace.principal.userId, ws };
});

describe('team spaces', () => {
  test('anyone signed in makes team spaces by default; with TEAM_WORKSPACES=granted only admins and the people an admin lets', async () => {
    const open = await shop();
    expect((await open.json('/api/v1/workspaces', { method: 'POST', headers: open.made.grace, body: JSON.stringify({ name: 'Mine' }) })).status).toBe(201);

    const t = await shop({ env: { TEAM_WORKSPACES: 'granted' } });
    const { ada, grace, graceId } = t.made;
    const make = (h: Record<string, string>, name: string) => t.json('/api/v1/workspaces', { method: 'POST', headers: h, body: JSON.stringify({ name }) });
    const let_ = (h: Record<string, string>, on: boolean) => t.json(`/api/v1/admin/users/${graceId}`, { method: 'PATCH', headers: h, body: JSON.stringify({ workspaceCreator: on }) });
    expect((await make(grace, 'Sprawl')).status).toBe(403);
    expect((await t.json('/api/v1/me', { headers: grace })).body['canCreateWorkspaces']).toBe(false);
    expect((await make(ada, 'Platform')).status).toBe(201);
    expect((await let_(grace, true)).status).toBe(403);
    expect((await let_(ada, true)).body['can_create_workspaces']).toBe(true);
    expect((await make(grace, 'Delivery')).status).toBe(201);
    await let_(ada, false);
    expect((await make(grace, 'Another')).status).toBe(403);
  });
});

describe('publication approval', () => {
  test('a publication runs only once an admin approves it, a new destination takes the approval back, and a stop holds', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vantage-approval-'));
    try {
      const t = await shop({ env: { PUBLICATION_APPROVAL: 'true' } });
      const { ada, grace, ws } = t.made;
      const worker = createWorker(t.ctx);
      const base = `/api/v1/workspaces/${ws}/publications`;
      const spec = { name: 'Share folder', document: 'sample', formats: ['svg'], views: ['context'], target: 'fs', config: { path: dir }, trigger: { kind: 'on-save' }, titleBlock: false };
      const created = await t.json(base, { method: 'POST', headers: grace, body: JSON.stringify(spec) });
      expect([created.status, created.body['approval']]).toEqual([201, 'pending']);
      const id = created.body['id'] as string;

      // Neither a run, a save, nor a queued job publishes before approval.
      expect((await t.json(`${base}/${id}/run`, { method: 'POST', headers: grace })).status).toBe(403);
      await t.json(`/api/v1/workspaces/${ws}/documents/sample`, { method: 'PUT', headers: grace, body: JSON.stringify({ yaml: SAMPLE_YAML.replace('title: Sample', 'title: Two') }) });
      await enqueue(t.ctx.db, { orgId: 'default', kind: 'publication-run', payload: { publicationId: id, trigger: 'manual' } });
      await worker.drain();
      expect(readdirSync(dir)).toEqual([]);

      expect((await t.json('/api/v1/admin/publications', { headers: grace })).status).toBe(403);
      expect((await t.json(`/api/v1/admin/publications/${id}/approve`, { method: 'POST', headers: grace })).status).toBe(403);
      expect((await t.json(`/api/v1/admin/publications/${id}/approve`, { method: 'POST', headers: ada })).body['approval']).toBe('approved');
      expect((await t.json(`${base}/${id}/run`, { method: 'POST', headers: grace })).status).toBe(202);
      await worker.drain();
      expect(readdirSync(dir)).toEqual(['sample.context.svg']);

      expect((await t.json(`${base}/${id}`, { method: 'PUT', headers: grace, body: JSON.stringify({ ...spec, name: 'Renamed' }) })).body['approval']).toBe('approved');
      expect((await t.json(`${base}/${id}`, { method: 'PUT', headers: grace, body: JSON.stringify({ ...spec, config: { path: join(dir, 'elsewhere') } }) })).body['approval']).toBe('pending');

      await t.json(`/api/v1/admin/publications/${id}/approve`, { method: 'POST', headers: ada });
      expect((await t.json(`/api/v1/admin/publications/${id}/stop`, { method: 'POST', headers: ada })).body['approval']).toBe('stopped');
      expect((await t.json(`${base}/${id}/run`, { method: 'POST', headers: grace })).status).toBe(403);
      expect((await t.json(`${base}/${id}`, { method: 'PUT', headers: grace, body: JSON.stringify({ ...spec, config: { path: dir } }) })).body['approval']).toBe('stopped');
      const audits = (await t.ctx.db.query<{ what: string }>('select what from audit')).map((a) => a.what);
      expect(audits).toEqual(expect.arrayContaining(['publication.approve', 'publication.stop']));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("with approvals off, an author still cannot send a stored key out, read the hub's own keys, or reach inside its network", async () => {
    const out = fakeFetch([{ match: 'https://', json: {} }]);
    const t = await shop({ fetch: out.fetch });
    const { ada, grace, ws } = t.made;
    const base = `/api/v1/workspaces/${ws}/publications`;
    const make = (config: Record<string, unknown>) => t.json(base, { method: 'POST', headers: grace, body: JSON.stringify({ name: 'Out', document: 'sample', formats: ['svg'], target: 'webhook', config }) });
    const run = (id: string) => t.json(`${base}/${id}/run`, { method: 'POST', headers: grace });
    const last = async (id: string) => ((await t.json(`${base}/${id}/runs`, { headers: grace })).body['runs'] as { status: string; error: string | null }[])[0];
    await t.json('/api/v1/secrets/shop-key', { method: 'PUT', headers: ada, body: JSON.stringify({ value: 'the-value' }) });
    const worker = createWorker(t.ctx);

    expect((await make({ url: 'https://hooks.shop.dev/in', secret: 'env:SESSION_SECRET' })).status).toBe(400);
    const keyed = (await make({ url: 'https://hooks.shop.dev/in', secret: 'shop-key' })).body;
    expect(keyed).toMatchObject({ held: true, approval: 'pending' });
    const id = keyed['id'] as string;
    expect((await run(id)).status).toBe(403);
    // Taking a site down skips the approval, so it may not carry a key to a place no admin read.
    await enqueue(t.ctx.db, { orgId: 'default', kind: 'publication-run', payload: { publicationId: id, act: 'dark' }, maxAttempts: 1 });
    await worker.drain();
    expect(await last(id)).toBeUndefined();

    // An approval names what the admin read: one that changed since is refused.
    const read = keyed['mark'] as string;
    await t.json(`${base}/${id}`, { method: 'PUT', headers: grace, body: JSON.stringify({ name: 'Out', document: 'sample', formats: ['svg'], target: 'webhook', config: { url: 'https://elsewhere.dev/in', secret: 'shop-key' } }) });
    expect((await t.json(`/api/v1/admin/publications/${id}/approve`, { method: 'POST', headers: ada, body: JSON.stringify({ mark: read }) })).status).toBe(409);

    // A plain address needs no yes here, and reaches the internet alone.
    const plain = (await make({ url: 'https://169.254.169.254/latest' })).body['id'] as string;
    expect((await run(plain)).status).toBe(202);
    await worker.drain();
    expect((await last(plain))?.error).toContain('is not a public https address');
    expect(out.calls).toEqual([]);
    await t.json(`/api/v1/admin/publications/${plain}/stop`, { method: 'POST', headers: ada });
    expect((await run(plain)).status).toBe(403);
  });
});

describe('access switches', () => {
  test('GUEST_LINKS=false makes no guest link and opens none made before', async () => {
    const on = await shop();
    const { grace, ws } = on.made;
    const made = await on.json(`/api/v1/workspaces/${ws}/documents/sample/guest-links`, { method: 'POST', headers: grace, body: JSON.stringify({}) });
    const path = new URL(made.body['url'] as string).pathname;
    expect((await on.app.request(path)).status).toBe(200);
    const off = createHubApp({ ...on.ctx, config: { ...on.ctx.config, GUEST_LINKS: false } });
    expect((await off.request(path)).status).toBe(404);
    expect((await off.request(`/api/bundle?file=g/${path.slice(3)}`)).status).toBe(404);
    expect((await off.request(`/api/v1/workspaces/${ws}/documents/sample/guest-links`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json', ...grace } })).status).toBe(403);
  });

  test('the front door and the OIDC callback refuse people outside SIGN_IN_GROUPS, and nobody refused is created', async () => {
    const t = await bare({ env: { SIGN_IN_GROUPS: 'employees, staff' } });
    expect((await t.json('/api/v1/me', { headers: { 'x-forwarded-user': 'guest@partner.example', 'x-forwarded-groups': 'partners' } })).status).toBe(401);
    expect((await t.json('/api/v1/me', { headers: { 'x-forwarded-user': 'grace@example.com', 'x-forwarded-groups': 'staff' } })).status).toBe(200);

    const o = await bare({ env: { AUTH_MODE: 'oidc', OIDC_ISSUER: 'https://issuer.example/', OIDC_CLIENT_ID: 'c', OIDC_CLIENT_SECRET: 's', SIGN_IN_GROUPS: 'employees' } });
    let groups: string[] = [];
    const oidc: OidcProvider = { begin: async () => ({ url: 'https://issuer.example/authorize', flowCookie: 'f' }), complete: async () => ({ signIn: { subject: `sub-${groups.join('-') || 'none'}`, email: 'ada@example.com', groups }, returnTo: '/' }) };
    const app = createHubApp(o.ctx, { oidc });
    const callback = () => app.request('/auth/callback?code=c&state=s', { headers: { cookie: `${FLOW_COOKIE}=f` } });
    for (const g of [['partners'], []]) {
      groups = g;
      expect((await callback()).status).toBe(403);
    }
    expect((await o.ctx.db.query('select id from users')).length).toBe(0);
    groups = ['employees'];
    const ok = await callback();
    expect([ok.status, ok.headers.get('set-cookie')]).toEqual([302, expect.stringContaining('vantage_session=')]);
  });

  test("a refused code exchange logs what the issuer said, so a lapsed client secret is found from the log", async () => {
    const o = await bare({ env: { AUTH_MODE: 'oidc', OIDC_ISSUER: 'https://issuer.example/', OIDC_CLIENT_ID: 'c', OIDC_CLIENT_SECRET: 's' } });
    const lines: Record<string, unknown>[] = [];
    const ctx = { ...o.ctx, log: createLogger('debug', { write: (l) => lines.push(JSON.parse(l) as Record<string, unknown>) }) };
    const refused = new ResponseBodyError('server responded with an error in the response body', { cause: { error: 'invalid_client', error_description: 'AADSTS7000215: Invalid client secret provided.' }, response: new Response(null, { status: 401 }) });
    const oidc: OidcProvider = { begin: async () => ({ url: 'https://issuer.example/authorize', flowCookie: 'f' }), complete: async () => { throw refused; } };
    expect((await createHubApp(ctx, { oidc }).request('/auth/callback?code=c&state=s', { headers: { cookie: `${FLOW_COOKIE}=f` } })).status).toBe(400);
    expect(lines.find((l) => l['msg'] === 'auth.callback.failed')).toMatchObject({ issuerError: 'invalid_client', issuerStatus: 401 });
  });

  test("only an admin opens the admin's pages", async () => {
    const t = await shop();
    for (const path of ['/admin', '/hub', `/admin/people/${t.made.graceId}`, `/hub/people/${t.made.graceId}`, '/admin/settings', '/admin/money']) expect([path, (await t.app.request(path, { headers: t.made.grace })).status]).toEqual([path, 403]);
    const old = await t.app.request(`/admin/people/${t.made.graceId}`, { headers: t.made.ada, redirect: 'manual' });
    expect([old.status, old.headers.get('location')]).toEqual([301, `/hub/people/${t.made.graceId}`]);
  });
});
