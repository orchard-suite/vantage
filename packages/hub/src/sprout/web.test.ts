/** Sprout on the web (VAN-5042 point 18): off by default, on with the estate's lists, and never on a model route with no web tools. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { bare, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { sproutSettings } from './settings.ts';
import { webRoute } from './web.ts';
import { NO_LAYERS, sproutKernel } from './instructions.ts';

describe('the web', () => {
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
    t = await bare({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
    gateway = await bare({ env: { AI_BASE_URL: 'https://gateway.example.com/v1', AI_API_KEY: 'org-key', AI_MODEL: 'claude-test' } });
    admin = await agent(t, (await t.bearer('ada', { admin: true })).headers);
  });
  afterAll(async () => {
    await t.ctx.db.close();
    await gateway.ctx.db.close();
  });

  test('is off for a new hub, and on with its lists once an admin turns it on', async () => {
    expect(await admin.call('vantage_read', { addresses: ['sprout'] })).toContain('on: false');
    expect((await sproutSettings(t.ctx.db, 'default')).web.on).toBe(false);
    await admin.call('vantage_write', { writes: [{ address: 'sprout', text: web }] });
    expect((await sproutSettings(t.ctx.db, 'default')).web).toEqual({ on: true, allow: [], block: ['bad.example'] });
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
    expect(sproutKernel(ada)).toContain('searching or reading the web');
    expect(sproutKernel({ ...ada, web: true })).not.toContain('searching or reading the web');
  });
});
