/** An agent reads the standard that binds its work from a copy on disk, checked by version and hash (VAN-5007). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { bindingOf, copies, refreshStandard, restOf, standardCacheDir, textApiOf, type StandardHub } from '@vantage/mcp';
import { testApp, type TestApp } from '../testing.ts';
import { agent, laptop, type Agent } from '../mcp/testing.ts';

const TREE = `source: hub
profile: [description, mission]
scopes:
  - id: acme
    name: Acme
    kind: organization
    profile:
      mission: Every tool works the first time.
  - id: payments
    name: Payments
    kind: department
    parent: acme
  - id: checkout
    name: Checkout
    kind: team
    parent: payments
    steward: lead@example.com
    profile:
      description: Checkout takes the basket to a paid order.
workspaces:
  beacon: checkout
`;

const RECORD = `---\n${stringify({ title: 'Orders go through one API', status: 'accepted', category: 1, decided: '2026-11-01', deciders: ['maintainers@example.com'], said: ['Decide it as written.'], position: { line: 'Only the Shop API writes orders.', binding: 'must', binds: ['systems'] } }, { lineWidth: 0 })}---\n\n## Context\n\nWhy.\n\n## Decision\n\nWhat.\n\n## Consequences\n\nWhat follows.\n`;

const URL = 'http://hub.test';
const DAY = 86_400_000;

describe('the standard on disk', () => {
  let t: TestApp;
  let admin: Agent;
  let token = '';
  const cache = mkdtempSync(join(tmpdir(), 'vantage-standard-'));
  const env = { XDG_CACHE_HOME: cache };
  const hubOf = (fail?: string): StandardHub => {
    const rest = restOf({ url: URL, token }, (input, init) => (fail ? Promise.reject(new Error(fail)) : Promise.resolve(t.app.request(String(input).replace(URL, ''), init))));
    return { url: URL, api: textApiOf(rest), bindingOf: bindingOf(rest) };
  };

  beforeAll(async () => {
    t = await testApp();
    const me = await t.bearer('ada', { admin: true });
    token = me.token;
    admin = await agent(t, me.headers);
    await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Beacon' } });
    await admin.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: 'beacon', prefix: 'BEA', name: 'Beacon decisions' } });
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
    await admin.call('vantage_write', { writes: [{ address: 'BEA', text: RECORD }] });
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test("the standard opens with the scope's owner, steward, and profile before its lines", async () => {
    const text = await admin.call('vantage_read', { addresses: ['standard/checkout'] });
    expect(text).toContain('kind: team\nowner: payments\nsteward: lead@example.com\nedition: 1\n');
    expect(text).toContain('## Profile\n\n### Description\n\nCheckout takes the basket to a paid order.\n\n### Mission\n\nEvery tool works the first time.\n\nInherited from acme.\n');
    expect(text.indexOf('## Profile')).toBeLessThan(text.indexOf('- must (systems): Only the Shop API writes orders.'));
  });

  test('a space names the standard that binds it', async () => {
    const res = await t.app.request('/api/v1/workspaces/beacon', { headers: { authorization: `Bearer ${token}` } });
    expect(((await res.json()) as { standard: string }).standard).toBe('standard/checkout');
  });

  test('a checkout of standard/<scope> writes one read-only file with its edition, hash, version held, and fetch time', async () => {
    const lap = await laptop(t, { url: URL, token });
    const dir = mkdtempSync(join(tmpdir(), 'vantage-wc-'));
    const out = await lap.call('vantage_checkout', { address: 'standard/checkout', dir });
    const path = join(dir, 'standard', 'checkout.md');
    expect(out).toContain(`${path}  held 1:`);
    expect(out).toContain('with held { "standard/checkout": "1:');
    const text = readFileSync(path, 'utf8');
    expect(text).toMatch(/\nedition: 1\nhash: sha256:[0-9a-f]{64}\n/);
    expect(text).toMatch(/\nheld: "1:[0-9a-f]{12}"\nfetched: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\n---\n\n## Profile\n/);
    writeFileSync(path, text.replace('Only the Shop API', 'Any app'));
    expect(await lap.call('vantage_sync', { dir })).toContain('standard/checkout.md is a read-only copy of standard/checkout; a change to it is not sent');
    // A checkout again puts the hub's word back.
    await lap.call('vantage_checkout', { address: 'standard/checkout', dir });
    expect(readFileSync(path, 'utf8')).toContain('Only the Shop API writes orders.');
  });

  test('the session line names how many lines bind, the copy, and the held check, and a refresh moves only the fetch time', async () => {
    const now = new Date('2026-11-29T12:00:00Z');
    const line = await refreshStandard(hubOf(), 'beacon', { env, now });
    const path = join(standardCacheDir(URL, 'beacon', env), 'standard', 'checkout.md');
    expect(line).toMatch(new RegExp(`^Vantage: 1 line of standard/checkout \\(edition 1\\) binds this repository; the copy is ${path}\\. Before a write, vantage_read standard/checkout with held \\{ "standard/checkout": "1:[0-9a-f]{12}" \\}\\.$`));
    expect(line).not.toContain('\n');
    const before = readFileSync(path, 'utf8');
    await refreshStandard(hubOf(), 'beacon', { env, now: new Date(now.getTime() + DAY) });
    const after = readFileSync(path, 'utf8');
    expect(after).toBe(before.replace('fetched: 2026-11-29T12:00:00Z', 'fetched: 2026-11-30T12:00:00Z'));
    // Before a write the agent sends the version it holds; an unchanged edition answers one line.
    const held = await admin.call('vantage_read', { addresses: ['standard/checkout'], held: { 'standard/checkout': copies(standardCacheDir(URL, 'beacon', env))[0]!.version } });
    expect(held.trim().split('\n')).toHaveLength(1);
    expect(held).toContain('unchanged');
  });

  test('a hub that does not answer leaves a copy that says how old it is, never current', async () => {
    const line = await refreshStandard(hubOf('connect ECONNREFUSED'), 'beacon', { env, now: new Date('2026-12-03T13:00:00Z') });
    expect(line).toContain('did not answer (connect ECONNREFUSED), so the copy of standard/checkout at ');
    expect(line).toContain('is not confirmed current: it was fetched 3 days ago (edition 1, 1 line)');
    expect(await refreshStandard(hubOf('connect ECONNREFUSED'), 'nowhere', { env })).toContain('no copy of the standard that binds this repository is on this machine yet');
  });

  test('a read through a laptop whose hub is gone names the age of the copy it holds', async () => {
    const was = process.env['XDG_CACHE_HOME'];
    process.env['XDG_CACHE_HOME'] = cache;
    try {
      const lap = await laptop(undefined, { url: URL, token });
      const out = await lap.call('vantage_read', { addresses: ['standard/checkout'], held: { 'standard/checkout': '1:000000000000' } });
      expect(out).toMatch(/your copy of standard\/checkout at \S+checkout\.md was fetched (just now|.* ago) and holds 1:[0-9a-f]{12}; it is not confirmed current/);
    } finally {
      if (was === undefined) delete process.env['XDG_CACHE_HOME'];
      else process.env['XDG_CACHE_HOME'] = was;
    }
  });

  test('a space bound by another scope keeps one copy, of its new standard', async () => {
    await admin.call('vantage_patch', { edits: [{ address: 'scopes', old: '  beacon: checkout', new: '  beacon: payments' }] });
    const line = await refreshStandard(hubOf(), 'beacon', { env });
    expect(line).toContain('of standard/payments (edition');
    const dir = standardCacheDir(URL, 'beacon', env);
    expect(copies(dir).map((c) => c.address)).toEqual(['standard/payments']);
    expect(existsSync(join(dir, 'standard', 'checkout.md'))).toBe(false);
  });
});
