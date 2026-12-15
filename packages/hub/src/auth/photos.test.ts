/** A person's photo: read from Graph or the front door, kept once, served only to the signed-in organization, and never by a name that leaves the store. */
import { describe, expect, test } from 'bun:test';
import * as oidc from 'openid-client';
import { bare, frameOf, TEST_ENV } from '../testing.ts';
import { silentLogger } from '../log.ts';
import { loadConfig } from '../config.ts';
import { oidcProviderFrom } from './oidc.ts';
import { followDoorPhoto, photoName, readDoorPhoto, readGraphPhoto, savePhoto, type Photo } from './photos.ts';
import { authenticate } from './authenticate.ts';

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
  test('a person with no photo reads as none, which clears a kept one; a refusal or a strange answer reads as unknown, which keeps it', async () => {
    expect(await readGraphPhoto('tok', silentLogger, graph({ '/photos/120x120/$value': picture(new Uint8Array([1, 2, 3])) }).fetcher)).toEqual({ type: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]) });
    // A photo kept smaller than 120 pixels is read as it was given.
    expect(await readGraphPhoto('tok', silentLogger, graph({ '/photo/$value': picture(new Uint8Array([9]), 'image/png') }).fetcher)).toEqual({ type: 'image/png', bytes: new Uint8Array([9]) });
    expect(await readGraphPhoto('tok', silentLogger, graph({}).fetcher)).toBeNull();
    expect(await readGraphPhoto('tok', silentLogger, graph({ '/photos/120x120/$value': new Response('', { status: 401 }) }).fetcher)).toBeUndefined();
    expect(await readGraphPhoto('tok', silentLogger, graph({ '/photos/120x120/$value': picture(new Uint8Array([1]), 'text/html') }).fetcher)).toBeUndefined();
    expect(await readGraphPhoto('tok', silentLogger, graph({ '/photos/120x120/$value': () => { throw new Error('down'); } }).fetcher)).toBeUndefined();
  });
});

describe('a kept photo', () => {
  test('a reader in the organization fetches it by each address its person holds; nobody signed out, by a name it never kept, or by a path out of the store', async () => {
    const t = await bare();
    const ada = await t.bearer('ada');
    const grace = await t.bearer('grace');
    const at = { orgId: ada.principal.orgId, userId: ada.principal.userId };
    await t.ctx.db.query("insert into person_addresses (org_id, address, user_id, source) values ($1, 'ada.alias@example.com', $2, 'admin')", [at.orgId, at.userId]);
    await savePhoto(t.ctx.db, t.ctx.blob, silentLogger, at, JPEG(1));
    const path = `/people/photos/${photoName(JPEG(1))}`;
    expect((await frameOf(t, grace.headers)).faces).toEqual({ 'ada@example.com': path, 'ada.alias@example.com': path });
    const got = await t.app.request(path, { headers: grace.headers });
    expect([got.status, got.headers.get('content-type'), [...new Uint8Array(await got.arrayBuffer())]]).toEqual([200, 'image/jpeg', [...JPEG(1).bytes]]);
    expect((await t.app.request(path)).status).toBe(401);
    expect((await t.app.request(`/people/photos/${photoName(JPEG(2))}`, { headers: grace.headers })).status).toBe(404);
    expect((await t.app.request('/people/photos/..%2Fsecret.jpg', { headers: grace.headers })).status).toBe(404);
    // A new photo takes the place of the old, whose bytes leave the store; none brings back initials.
    const stored = async (p: Photo): Promise<boolean> => (await t.ctx.blob.size(`photos/${at.orgId}/${photoName(p)}`)) !== undefined;
    await savePhoto(t.ctx.db, t.ctx.blob, silentLogger, at, JPEG(2));
    expect([await stored(JPEG(1)), await stored(JPEG(2))]).toEqual([false, true]);
    // A disabled person shows no photo.
    await t.ctx.db.query('update users set disabled_at = now() where id = $1', [at.userId]);
    expect((await frameOf(t, grace.headers)).faces).toEqual({});
    await savePhoto(t.ctx.db, t.ctx.blob, silentLogger, at, null);
    expect(await stored(JPEG(2))).toBe(false);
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

});

describe('a photo through the front door', () => {
  const DOOR = 'http://door.test/photos/';
  /** A door that serves each photo by its name, and records what it was asked. */
  const door = (...photos: Photo[]): { fetcher: typeof fetch; asked: string[] } => {
    const asked: string[] = [];
    const fetcher = (async (url: string | URL | Request) => {
      const name = String(url).slice(DOOR.length);
      asked.push(name);
      const p = photos.find((x) => photoName(x) === name);
      return p ? picture(new Uint8Array(p.bytes), p.type) : new Response('', { status: 404 });
    }) as typeof fetch;
    return { fetcher, asked };
  };

  test('is read by the name the door gave, and only when its bytes are what the name says', async () => {
    const name = photoName(JPEG(1));
    expect(await readDoorPhoto(DOOR, name, silentLogger, door(JPEG(1)).fetcher)).toEqual(JPEG(1));
    expect(await readDoorPhoto(DOOR, '', silentLogger, door().fetcher)).toBeNull();
    expect(await readDoorPhoto(DOOR, '../../etc/passwd', silentLogger, door().fetcher)).toBeUndefined();
    const liar = (async () => picture(new Uint8Array([9, 9]))) as unknown as typeof fetch;
    expect(await readDoorPhoto(DOOR, name, silentLogger, liar)).toBeUndefined();
    expect(await readDoorPhoto(DOOR, name, silentLogger, door().fetcher)).toBeUndefined();
  });

  test('a sign-in through the door names a photo the hub keeps, an empty name takes it away, and a hub not told where the door keeps photos reads none', async () => {
    const { ctx } = await bare({ env: { PROXY_PHOTO_URL: DOOR } });
    const name = photoName(JPEG(4));
    const req = (photo?: string) => new Request('http://hub.test/', { headers: { 'x-forwarded-user': 'grace@example.com', ...(photo === undefined ? {} : { 'x-forwarded-photo': photo }) } });
    const first = await authenticate(ctx.db, ctx.config, ctx.log, req(name), 'browser');
    expect(first.doorPhoto).toBe(name);
    const at = { orgId: first.principal!.orgId, userId: first.principal!.userId };
    const d = door(JPEG(4));
    await followDoorPhoto(ctx.db, ctx.blob, silentLogger, DOOR, at, name, d.fetcher);
    expect((await ctx.db.query<{ photo: string | null }>('select photo from users where id = $1', [at.userId]))[0]!.photo).toBe(name);
    await followDoorPhoto(ctx.db, ctx.blob, silentLogger, DOOR, at, '', d.fetcher);
    expect((await ctx.db.query<{ photo: string | null }>('select photo from users where id = $1', [at.userId]))[0]!.photo).toBeNull();
    expect(d.asked).toEqual([name]);
    expect((await authenticate(ctx.db, ctx.config, ctx.log, req(), 'browser')).doorPhoto).toBeUndefined();
    const { ctx: silent } = await bare();
    expect((await authenticate(silent.db, silent.config, silent.log, req(name), 'browser')).doorPhoto).toBeUndefined();
  });
});
