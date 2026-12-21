/** A department's home, its front page, and the standards library every signed-in person reads (VAN-3093). */
import { describe, expect, test } from 'bun:test';
import { stringify } from 'yaml';
import { world } from '../testing.ts';
import { person } from '../mcp/testing.ts';

const tree = (homes: Record<string, string>): string => `source: hub
homes: [department]
scopes:
  - id: acme
    name: Acme
    kind: organization
    steward: owner@example.com
    topics:
      platform: { owner: platform, applies: when you build on or change the cloud platform }
  - id: platform
    name: Platform
    kind: department
    parent: acme
    steward: builder@example.com
    groups: [platform-people]${homes['platform'] ? `\n    home: ${homes['platform']}` : ''}
  - id: payments
    name: Payments
    kind: department
    parent: acme
    steward: steward@example.com
workspaces:
  plat: platform
  pay: payments
`;

function record(title: string, line: string, topic?: string): string {
  return `---\n${stringify({ title, status: 'accepted', category: 2, decided: '2026-11-01', deciders: ['maintainers@example.com'], said: ['Decide it as written.'], position: { line, binding: 'must', binds: ['people'], ...(topic ? { topic } : {}) } }, { lineWidth: 0 })}---\n\n## Context\n\nWhy.\n\n## Decision\n\nWhat.\n\n## Consequences\n\nWhat follows.\n`;
}

/** Plat and Pay with registries under the tree, a domain line and a house line in Plat, a house line in Pay, a member of the platform group, and a stranger. */
const homes = world(async (t) => {
  const ada = (await t.bearer('ada', { admin: true })).headers;
  const admin = await person(t, ada);
  await t.bearer('grace', { groups: ['platform-people'] });
  for (const [name, prefix] of [['Plat', 'PLAT'], ['Pay', 'PAY']] as const) {
    await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name } });
    await admin.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: name.toLowerCase(), prefix, name: `${name} decisions` } });
  }
  await admin.call('vantage_write', { writes: [{ address: 'scopes', text: tree({}) }] });
  await admin.call('vantage_write', {
    writes: [
      { address: 'PLAT', text: record('Deploy through the pipeline', 'Every workload deploys through the release pipeline.', 'platform') },
      { address: 'PLAT', text: record('Plan in cycles', 'The platform team plans in cycles.') },
      { address: 'PAY', text: record('Reconcile nightly', 'Payments reconcile the ledger every night.') },
    ],
  });
  return { ada, stranger: (await t.bearer('stranger')).headers };
});

describe('department homes and the standards library', () => {
  test('an admin binds a space its scope owns as the home, and the tree says so', async () => {
    const t = await homes();
    const admin = await person(t, t.made.ada);
    expect(await admin.call('vantage_write', { writes: [{ address: 'scopes', text: tree({ platform: 'plat' }) }] })).toContain('platform has its home in space plat');
    expect(await admin.call('vantage_read', { addresses: ['scopes/platform'] })).toContain('front: /scopes/platform');
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'scopes', text: tree({ platform: 'pay' }) }] })).text).toContain('space pay belongs to payments');
  });

  test('the hub makes a home for a department that has none; only an admin may', async () => {
    const t = await homes();
    const { ada, stranger } = t.made;
    expect((await t.json('/api/v1/governance/domains/homes', { method: 'POST', headers: stranger, body: JSON.stringify({ scope: 'payments' }) })).status).toBe(403);
    const made = await t.json('/api/v1/governance/domains/homes', { method: 'POST', headers: ada, body: JSON.stringify({ scope: 'payments' }) });
    expect([made.status, made.body['workspace']]).toEqual([200, 'payments']);
    expect((await t.ctx.db.query<{ scope: string }>("select scope from workspaces where slug = 'payments'"))[0]?.scope).toBe('payments');
    expect((await t.json('/api/v1/governance/domains/homes', { method: 'POST', headers: ada, body: JSON.stringify({ scope: 'acme' }) })).status).toBe(400);
  });

  test("a home's front page shows anyone signed in the scope's domain lines, people, and space names, and nothing else; the library shows house lines only to members", async () => {
    const t = await homes();
    const { ada, stranger } = t.made;
    await (await person(t, ada)).call('vantage_write', { writes: [{ address: 'scopes', text: tree({ platform: 'plat' }) }] });
    const front = await t.json('/api/v1/scopes/platform/front', { headers: stranger });
    expect(front.status).toBe(200);
    const body = front.body as { domains: { pin: { topic: string }; lines: { ref: string }[] }[]; people: string[]; workspaces: string[]; home: { opens: boolean } };
    expect(body.domains.map((d) => [d.pin.topic, d.lines.map((l) => l.ref)])).toEqual([['platform', ['PLAT-2001']]]);
    expect(body.people).toEqual(expect.arrayContaining(['builder@example.com', 'grace']));
    expect(body.workspaces).toEqual(['Plat']);
    expect(body.home.opens).toBe(false);
    expect((await t.app.request('/scopes/acme', { headers: stranger })).status).toBe(404);

    expect(((await t.json('/api/v1/library/standards', { headers: stranger })).body['scopes'] as { key: string }[]).map((s) => s.key)).toEqual(['estate', 'acme', 'payments', 'platform']);
    type Lib = { lines: { ref: string; why: string; reaches: string[] }[]; withheld: boolean };
    const outside = (await t.json('/api/v1/library/standards/payments', { headers: stranger })).body as Lib;
    expect(outside.lines.map((l) => [l.ref, l.why, l.reaches])).toEqual([['PLAT-2001', 'domain', ['acme', 'payments', 'platform']]]);
    expect(outside.withheld).toBe(true);
    const whole = (await t.json('/api/v1/library/standards/payments', { headers: ada })).body as Lib;
    expect(whole.lines.map((l) => [l.ref, l.why]).sort()).toEqual([['PAY-2001', 'own'], ['PLAT-2001', 'domain']]);
  });
});
