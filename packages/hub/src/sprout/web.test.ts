/** Sprout on the web (VAN-5042 point 18): off by default, and every search and fetch kept to the estate's lists and to public addresses. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { conversationTools } from './tools.ts';
import { createConversation } from './store.ts';
import { privateAddress, webDoor, webRoute, type Resolve } from './web.ts';
import { NO_LAYERS, sproutInstructions } from './instructions.ts';

const dns: Record<string, string[]> = { 'docs.example.com': ['93.184.216.34'], 'intranet.example.com': ['10.0.4.2'], 'sneaky.example.net': ['93.184.216.35', '127.0.0.1'], 'meta.example.org': ['169.254.169.254'], 'six.example.com': ['fd00::5'] };
const resolve: Resolve = async (host) => {
  const found = dns[host];
  if (!found) throw new Error('ENOTFOUND');
  return found;
};
const on = (allow: string[] = [], block: string[] = []) => webDoor({ on: true, allow, block }, resolve)!;

describe('the web guard', () => {
  test('is off unless an admin turned it on', () => {
    expect(webDoor({ on: false, allow: [], block: [] })).toBeUndefined();
  });

  test('knows a private, local, or link-local address from a public one', () => {
    for (const a of ['10.1.2.3', '172.20.0.1', '192.168.1.1', '127.0.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) expect(privateAddress(a)).toBe(true);
    for (const a of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700::1111']) expect(privateAddress(a)).toBe(false);
  });

  test('a fetch reaches only a public http page on a site the lists let through', async () => {
    const web = on([], ['blocked.example.com']);
    expect(await web.check('WebFetch', { url: 'https://docs.example.com/a', prompt: 'p' })).toEqual({ behavior: 'allow', updatedInput: { url: 'https://docs.example.com/a', prompt: 'p' } });
    expect(await web.check('WebFetch', { url: 'https://intranet.example.com/' })).toMatchObject({ behavior: 'deny', message: expect.stringContaining('private or local') });
    expect(await web.check('WebFetch', { url: 'https://sneaky.example.net/' })).toMatchObject({ behavior: 'deny' });
    expect(await web.check('WebFetch', { url: 'http://meta.example.org/latest' })).toMatchObject({ behavior: 'deny' });
    expect(await web.check('WebFetch', { url: 'https://six.example.com/' })).toMatchObject({ behavior: 'deny' });
    expect(await web.check('WebFetch', { url: 'http://127.0.0.1:4848/' })).toMatchObject({ behavior: 'deny' });
    expect(await web.check('WebFetch', { url: 'http://[::1]/' })).toMatchObject({ behavior: 'deny' });
    expect(await web.check('WebFetch', { url: 'file:///etc/passwd' })).toMatchObject({ behavior: 'deny', message: expect.stringContaining('http') });
    expect(await web.check('WebFetch', { url: 'https://cdn.blocked.example.com/x' })).toMatchObject({ behavior: 'deny', message: expect.stringContaining('blocks') });
    expect(await web.check('WebFetch', { url: 'https://nowhere.example.com/' })).toMatchObject({ behavior: 'deny', message: expect.stringContaining('does not resolve') });
    expect(await on(['example.org']).check('WebFetch', { url: 'https://docs.example.com/' })).toMatchObject({ behavior: 'deny', message: expect.stringContaining('only example.org') });
  });

  test("a search keeps to the estate's lists", async () => {
    expect(await on([], ['bad.example']).check('WebSearch', { query: 'q', blocked_domains: ['other.example'] })).toEqual({ behavior: 'allow', updatedInput: { query: 'q', blocked_domains: ['other.example', 'bad.example'] } });
    expect(await on(['docs.example.com', 'example.org']).check('WebSearch', { query: 'q', blocked_domains: ['x.example'] })).toEqual({ behavior: 'allow', updatedInput: { query: 'q', allowed_domains: ['docs.example.com', 'example.org'] } });
    expect(await on(['example.org']).check('WebSearch', { query: 'q', allowed_domains: ['api.example.org', 'evil.example'] })).toEqual({ behavior: 'allow', updatedInput: { query: 'q', allowed_domains: ['api.example.org'] } });
    expect(await on([], ['bad.example']).check('WebSearch', { query: 'q', allowed_domains: ['www.bad.example'] })).toMatchObject({ behavior: 'deny' });
  });

  test('leaves every other tool to the checks after it', async () => {
    expect(await on().check('AskUserQuestion', {})).toBeUndefined();
  });

  test("is known only on Anthropic's own API", () => {
    expect(webRoute({ AI_BASE_URL: undefined })).toBeUndefined();
    expect(webRoute({ AI_BASE_URL: 'https://api.anthropic.com/v1' })).toBeUndefined();
    expect(webRoute({ AI_BASE_URL: 'https://gateway.example.com/v1' })).toContain('gateway.example.com');
  });
});

describe("the web at the estate's settings", () => {
  let t: TestApp;
  let admin: Agent;
  let gateway: TestApp;
  const web = 'skills:\n  workspaces: []\nweb:\n  on: true\n  allow: []\n  block: [bad.example]\n';

  beforeAll(async () => {
    t = await testApp({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
    gateway = await testApp({ env: { AI_BASE_URL: 'https://gateway.example.com/v1', AI_API_KEY: 'org-key', AI_MODEL: 'claude-test' } });
    admin = await agent(t, (await t.bearer('ada', { admin: true })).headers);
  });
  afterAll(async () => {
    await t.ctx.db.close();
    await gateway.ctx.db.close();
  });

  test('is off for a new hub, and a session holds no web until an admin turns it on', async () => {
    expect(await admin.call('vantage_read', { addresses: ['sprout'] })).toContain('on: false');
    const bob = await t.bearer('bob');
    const conv = await createConversation(t.ctx.db, { orgId: bob.principal.orgId, userId: bob.principal.userId }, 'claude-test');
    const before = await conversationTools(t.ctx, bob.principal, conv.id, async () => undefined);
    expect(before.web).toBeUndefined();
    await before.close();
    await admin.call('vantage_write', { writes: [{ address: 'sprout', text: web }] });
    const after = await conversationTools(t.ctx, bob.principal, conv.id, async () => undefined);
    expect(after.web?.note).toContain('never these: bad.example');
    await after.close();
  });

  test('stays off, and says why, where the model route has no web tools', async () => {
    const gAdmin = await agent(gateway, (await gateway.bearer('ada', { admin: true })).headers);
    expect(await gAdmin.call('vantage_read', { addresses: ['sprout'] })).toContain('# The web stays off: the hub\'s model goes through gateway.example.com');
    expect((await gAdmin.attempt('vantage_write', { writes: [{ address: 'sprout', text: web }] })).text).toContain('the web stays off on this hub');
  });
});

describe('what Sprout is told of the web', () => {
  test('the kernel says it lacks the web only when the session holds none', () => {
    const ada = { name: 'Ada', email: 'ada@example.com', admin: false, standing: '', layers: NO_LAYERS };
    expect(sproutInstructions(ada)).toContain('searching or reading the web');
    expect(sproutInstructions({ ...ada, web: true })).not.toContain('searching or reading the web');
  });
});
