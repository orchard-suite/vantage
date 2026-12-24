/** An agent reads the standard that binds its work from a copy on disk, checked by version and hash (VAN-5007). The session hook's copy is proven in scripts/start-hooks.test.ts. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { bare, type TestApp } from '../testing.ts';
import { person, laptop, type Agent } from '../mcp/testing.ts';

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

describe('the standard on disk', () => {
  let t: TestApp;
  let admin: Agent;
  let token = '';

  beforeAll(async () => {
    t = await bare();
    const me = await t.bearer('ada', { admin: true });
    token = me.token;
    admin = await person(t, me.headers);
    await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Beacon' } });
    await admin.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: 'beacon', prefix: 'BEA', name: 'Beacon decisions' } });
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
    await admin.call('vantage_write', { writes: [{ address: 'BEA', text: RECORD }] });
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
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
});
