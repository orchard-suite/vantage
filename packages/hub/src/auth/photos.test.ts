import { describe, expect, test } from 'bun:test';
import * as oidc from 'openid-client';
import { frameOf, testApp } from '../testing.ts';
import { silentLogger } from '../log.ts';
import { loadConfig } from '../config.ts';
import { TEST_ENV } from '../testing.ts';
import { oidcProviderFrom } from './oidc.ts';
import { photoName, readGraphPhoto, savePhoto, type Photo } from './photos.ts';

const JPEG = (n: number): Photo => ({ type: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, n]) });

/** A Graph that answers each photo path from a table, and records what it was asked. */
function graph(answers: Record<string, Response | (() => Response)>): { fetcher: typeof fetch; asked: string[]; tokens: string[] } {
  const asked: string[] = [];
  const tokens: string[] = [];
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    asked.push(u.replace('https://graph.microsoft.com/v1.0/me', ''));
    tokens.push(new Headers(init?.headers).get('authorization') ?? '');
    const a = Object.entries(answers).find(([k]) => u.endsWith(k))?.[1];
    return typeof a === 'function' ? a() : (a ?? new Response('', { status: 404 }));
  }) as typeof fetch;
  return { fetcher, asked, tokens };
}
const picture = (body: Uint8Array<ArrayBuffer>, type = 'image/jpeg'): Response => new Response(body, { status: 200, headers: { 'content-type': type } });

describe('reading a photo on Graph', () => {
  test('the 120 pixel size is read with the person own token', async () => {
    const g = graph({ '/photos/120x120/$value': picture(new Uint8Array([1, 2, 3])) });
    const got = await readGraphPhoto('tok', silentLogger, g.fetcher);
    expect(got).toEqual({ type: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]) });
    expect(g.asked).toEqual(['/photos/120x120/$value']);
    expect(g.tokens).toEqual(['Bearer tok']);
  });

  test('a photo kept smaller than 120 pixels is read as it was given', async () => {
    const g = graph({ '/photo/$value': picture(new Uint8Array([9]), 'image/png') });
    expect(await readGraphPhoto('tok', silentLogger, g.fetcher)).toEqual({ type: 'image/png', bytes: new Uint8Array([9]) });
    expect(g.asked).toEqual(['/photos/120x120/$value', '/photo/$value']);
  });

  test('a person with no photo reads as none, and a refusal or a strange answer as unknown', async () => {
    expect(await readGraphPhoto('tok', silentLogger, graph({}).fetcher)).toBeNull();
    expect(await readGraphPhoto('tok', silentLogger, graph({ '/photos/120x120/$value': new Response('', { status: 401 }) }).fetcher)).toBeUndefined();
    expect(await readGraphPhoto('tok', silentLogger, graph({ '/photos/120x120/$value': picture(new Uint8Array([1]), 'text/html') }).fetcher)).toBeUndefined();
    expect(await readGraphPhoto('tok', silentLogger, graph({ '/photos/120x120/$value': () => { throw new Error('down'); } }).fetcher)).toBeUndefined();
  });
});

describe('a kept photo', () => {
  test('every face of the person draws it, by each address they hold, and a reader in the organization fetches it for good', async () => {
    const t = await testApp();
    const ada = await t.bearer('ada');
    const bo = await t.bearer('bo');
    const at = { orgId: ada.principal.orgId, userId: ada.principal.userId };
    await t.ctx.db.query("insert into person_addresses (org_id, address, user_id, source) values ($1, 'ada.alias@example.com', $2, 'admin')", [at.orgId, at.userId]);
    await savePhoto(t.ctx.db, t.ctx.blob, silentLogger, at, JPEG(1));
    const path = `/people/photos/${photoName(JPEG(1))}`;
    const faces = (await frameOf(t, bo.headers)).faces;
    expect(faces).toEqual({ 'ada@example.com': path, 'ada.alias@example.com': path, ada: path });

    const got = await t.app.request(path, { headers: bo.headers });
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('image/jpeg');
    expect(got.headers.get('cache-control')).toContain('immutable');
    expect([...new Uint8Array(await got.arrayBuffer())]).toEqual([...JPEG(1).bytes]);
    expect((await t.app.request(path)).status).toBe(401);
    expect((await t.app.request(`/people/photos/${photoName(JPEG(2))}`, { headers: bo.headers })).status).toBe(404);
    expect((await t.app.request('/people/photos/..%2Fsecret.jpg', { headers: bo.headers })).status).toBe(404);
  });

  test('a new photo takes the place of the old, whose bytes leave the store, and a person who keeps none is drawn by initials again', async () => {
    const t = await testApp();
    const ada = await t.bearer('ada');
    const at = { orgId: ada.principal.orgId, userId: ada.principal.userId };
    const stored = async (p: Photo): Promise<boolean> => (await t.ctx.blob.size(`photos/${at.orgId}/${photoName(p)}`)) !== undefined;
    await savePhoto(t.ctx.db, t.ctx.blob, silentLogger, at, JPEG(1));
    await savePhoto(t.ctx.db, t.ctx.blob, silentLogger, at, JPEG(2));
    expect(await stored(JPEG(1))).toBe(false);
    expect(await stored(JPEG(2))).toBe(true);
    expect((await frameOf(t, ada.headers)).faces['ada@example.com']).toBe(`/people/photos/${photoName(JPEG(2))}`);
    await savePhoto(t.ctx.db, t.ctx.blob, silentLogger, at, null);
    expect(await stored(JPEG(2))).toBe(false);
    expect((await frameOf(t, ada.headers)).faces).toEqual({});
  });

  test('a page that names a person by the name only they go by draws their photo; a name two people share draws none', async () => {
    const t = await testApp();
    const ada = await t.bearer('ada');
    const bo = await t.bearer('bo');
    const cy = await t.bearer('cy');
    await t.ctx.db.query("update users set display_name = 'Ada Example' where id = $1", [ada.principal.userId]);
    await t.ctx.db.query("update users set display_name = 'Sam Sample' where id = any($1::text[])", [[bo.principal.userId, cy.principal.userId]]);
    for (const [who, n] of [[ada, 1], [bo, 2]] as const) await savePhoto(t.ctx.db, t.ctx.blob, silentLogger, { orgId: who.principal.orgId, userId: who.principal.userId }, JPEG(n));
    const faces = (await frameOf(t, cy.headers)).faces;
    expect(faces['Ada Example']).toBe(`/people/photos/${photoName(JPEG(1))}`);
    expect(faces['bo@example.com']).toBe(`/people/photos/${photoName(JPEG(2))}`);
    expect(faces['Sam Sample']).toBeUndefined();
  });

  test('a disabled person shows no photo', async () => {
    const t = await testApp();
    const ada = await t.bearer('ada');
    await savePhoto(t.ctx.db, t.ctx.blob, silentLogger, { orgId: ada.principal.orgId, userId: ada.principal.userId }, JPEG(1));
    await t.ctx.db.query('update users set disabled_at = now() where id = $1', [ada.principal.userId]);
    const bo = await t.bearer('bo');
    expect((await frameOf(t, bo.headers)).faces).toEqual({});
  });
});

describe('signing in with Entra', () => {
  const entra = 'https://login.microsoftonline.com/00000000-0000-0000-0000-000000000000/v2.0';
  const config = loadConfig({ ...TEST_ENV, PUBLIC_URL: 'https://hub.example', AUTH_MODE: 'oidc', OIDC_ISSUER: entra, OIDC_CLIENT_ID: 'vantage', OIDC_CLIENT_SECRET: 's' });
  const client = (issuer: string): oidc.Configuration => new oidc.Configuration({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token` }, 'vantage', 's');
  const scopeOf = async (issuer: string): Promise<string | null> => new URL((await oidcProviderFrom(client(issuer), config, silentLogger, 'https://hub.example/auth/callback').begin('/')).url).searchParams.get('scope');

  test('asks for the person own profile beside who they are; another issuer is asked only who they are', async () => {
    expect(await scopeOf(entra)).toBe('openid profile email User.Read');
    expect(await scopeOf('https://issuer.example')).toBe('openid profile email');
  });

  test('reads the photo with the access token the sign-in gave', async () => {
    const c = client(entra);
    const b64 = (o: object): string => Buffer.from(JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const idToken = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: entra, aud: 'vantage', sub: 'ada', iat: now, exp: now + 600, email: 'ada@example.com' })}.c2ln`;
    c[oidc.customFetch] = async () => new Response(JSON.stringify({ access_token: 'graph-token', token_type: 'Bearer', id_token: idToken }), { status: 200, headers: { 'content-type': 'application/json' } });
    const g = graph({ '/photos/120x120/$value': picture(new Uint8Array([7])) });
    const provider = oidcProviderFrom(c, config, silentLogger, 'https://hub.example/auth/callback', g.fetcher);
    const { url, flowCookie } = await provider.begin('/');
    const done = await provider.complete(`?code=abc&state=${new URL(url).searchParams.get('state')}`, flowCookie);
    expect(done.photo).toEqual({ type: 'image/jpeg', bytes: new Uint8Array([7]) });
    expect(g.tokens).toEqual(['Bearer graph-token']);
  });
});
