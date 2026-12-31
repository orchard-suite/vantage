/** Sprout's panel beside another Orchard app's page (VAN-5030): only the apps the settings name may frame it and hear what it says of a reader. */
import { expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { placeChats } from '../sprout/testing.ts';
import { loadConfig } from '../config.ts';
import { memberOf } from '../sprout/page-ref.ts';

const ADA = { 'x-forwarded-user': 'ada@example.com' };
const MEMBER = 'https://catalog.example.com';
const ancestors = (res: Response): string | undefined => res.headers.get('content-security-policy')?.split(';').map((d) => d.trim()).find((d) => d.startsWith('frame-ancestors'));

test('the panel may be framed only by the apps the settings name, and with none named there is no panel', async () => {
  const t = await bare({ env: { MEMBER_ORIGINS: `${MEMBER}/` } });
  // The page holds nothing of anyone's, so it answers before a sign-in too: a frame can not follow one.
  const page = await t.app.request('/beside');
  expect([page.status, ancestors(page)]).toEqual([200, `frame-ancestors 'self' ${MEMBER}`]);
  expect(await page.text()).toContain(`id="vt-members">["${MEMBER}"]`);
  // Every other page of the hub stays out of their frames.
  expect(ancestors(await t.app.request('/', { headers: ADA }))).toBe("frame-ancestors 'none'");
  expect((await (await bare()).app.request('/beside')).status).toBe(404);
});

test("a named app learns whether its reader has Sprout, no other site can read the answer, and no one signed out gets one", async () => {
  const t = await bare({ env: { MEMBER_ORIGINS: MEMBER, AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
  await placeChats(t.ctx);
  const ask = (origin: string, who: Record<string, string> = ADA) => t.app.request('/api/sprout/beside', { headers: { ...who, origin } });
  const named = await ask(MEMBER);
  expect(await named.json()).toEqual({ may: true, news: false });
  expect([named.headers.get('access-control-allow-origin'), named.headers.get('access-control-allow-credentials')]).toEqual([MEMBER, 'true']);
  expect((await ask('https://elsewhere.example.com')).headers.get('access-control-allow-origin')).toBeNull();
  expect((await ask(MEMBER, {})).status).toBe(401);
});

test('the sign-in window tells the panel and closes, once the browser holds a sign-in', async () => {
  const t = await bare({ env: { MEMBER_ORIGINS: MEMBER } });
  expect((await t.app.request('/beside/signed-in')).status).toBe(401);
  const page = await t.app.request('/beside/signed-in', { headers: ADA });
  expect([page.status, page.headers.get('cache-control')]).toEqual([200, 'no-store']);
  expect(await page.text()).toContain('window.close()');
});

test('a message is counted by the app it was written beside, and by nothing else on the page', async () => {
  const members = [MEMBER];
  expect(memberOf({ href: `${MEMBER}/entities/shop/till` }, members)).toBe('catalog.example.com');
  expect(memberOf({ href: '/w/harbor' }, members)).toBeUndefined();
  expect(memberOf({ href: 'https://elsewhere.example.com/x' }, members)).toBeUndefined();
});

test('a setting that is no origin is refused', () => {
  expect(() => loadConfig({ DATABASE_URL: 'postgres://x/y', PUBLIC_URL: 'http://localhost:4848', AUTH_MODE: 'none', SESSION_SECRET: 's'.repeat(32), SECRETS_KEY: 'k'.repeat(32), MEMBER_ORIGINS: 'https://catalog.example.com/pages' })).toThrow('MEMBER_ORIGINS');
});
