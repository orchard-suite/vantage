import { describe, expect, test } from 'bun:test';
import { bare, world, SAMPLE_YAML } from '../testing.ts';

const PAGE = { accept: 'text/html,application/xhtml+xml', 'sec-fetch-dest': 'document' };

/** An author's personal space with the sample diagram. */
const diagram = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  const created = await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
  expect(created.status).toBe(201);
  return { path: `/w/${ws.slug}/${(created.body['document'] as { slug: string }).slug}` };
});

describe('browser pages never answer with JSON', () => {
  test('a signed-out reader opening a diagram under OIDC goes through sign-in and back to the same address', async () => {
    const { app } = await bare({ env: { AUTH_MODE: 'oidc', OIDC_ISSUER: 'https://issuer.example/', OIDC_CLIENT_ID: 'c', OIDC_CLIENT_SECRET: 's' } });
    const res = await app.request('/w/the-shop/the-till?view=run', { headers: PAGE });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`/signin?return=${encodeURIComponent('/w/the-shop/the-till?view=run')}`);
    expect((await app.request('/', { headers: PAGE })).headers.get('location')).toBe('/signin');
    // The viewer's own fetches keep the JSON answer the script reads.
    const bundle = await app.request('/w/the-shop/the-till/api/bundle', { headers: { accept: '*/*' } });
    expect(bundle.status).toBe(401);
    expect(await bundle.json()).toEqual({ error: 'sign in required' });
  });

  test('a signed-in reader without access is refused with a page, a signed-out one is asked to sign in, and API clients keep JSON', async () => {
    const t = await diagram();
    const { path } = t.made;
    // It exists, so the page refuses it, never says not found (VAN-3045).
    const outsider = await t.app.request(path, { headers: { ...PAGE, 'x-forwarded-user': 'outsider@example.com' } });
    expect([outsider.status, outsider.headers.get('content-type')?.includes('text/html')]).toEqual([403, true]);
    expect((await t.app.request(path, { headers: { ...PAGE, 'x-forwarded-user': 'author' } })).status).toBe(200);
    expect((await t.app.request('/nowhere/at/all/here', { headers: { ...PAGE, 'x-forwarded-user': 'author' } })).status).toBe(404);
    // A stranger is never told which addresses exist.
    expect((await t.app.request('/nowhere/at/all/here', { headers: PAGE })).status).toBe(401);
    const signedOut = await t.app.request(path, { headers: PAGE });
    expect([signedOut.status, signedOut.headers.get('content-type')?.includes('text/html')]).toEqual([401, true]);
    const api = await t.app.request(path, { headers: { accept: 'application/json' } });
    expect(api.status).toBe(401);
    expect(await api.json()).toEqual({ error: 'sign in required' });
  });
});
