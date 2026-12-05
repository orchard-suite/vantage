/** A department's home, its front page, and the standards library every signed-in person reads (VAN-3093). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { stringify } from 'yaml';
import { pageModel, testApp, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';

const tree = (homes: Record<string, string>): string => `source: hub
homes: [department]
scopes:
  - id: acme
    name: Acme
    kind: organization
    steward: dee@example.com
    topics:
      platform: { owner: platform, applies: when you build on or change the cloud platform }
  - id: platform
    name: Platform
    kind: department
    parent: acme
    steward: pam@example.com
    groups: [platform-people]${homes['platform'] ? `\n    home: ${homes['platform']}` : ''}
  - id: payments
    name: Payments
    kind: department
    parent: acme
    steward: bob@example.com
workspaces:
  plat: platform
  pay: payments
`;

function record(title: string, line: string, topic?: string): string {
  return `---\n${stringify({ title, status: 'accepted', category: 2, decided: '2026-11-01', deciders: ['maintainers@example.com'], position: { line, binding: 'must', binds: ['people'], ...(topic ? { topic } : {}) } }, { lineWidth: 0 })}---\n\n## Context\n\nWhy.\n\n## Decision\n\nWhat.\n\n## Consequences\n\nWhat follows.\n`;
}

describe('department homes and the standards library', () => {
  let t: TestApp;
  let admin: Agent;
  let ada: Record<string, string>;
  let olive: Record<string, string>;
  const page = async (path: string, h: Record<string, string>) => {
    const res = await t.app.request(path, { headers: h });
    return { status: res.status, html: await res.text() };
  };

  beforeAll(async () => {
    t = await testApp();
    ada = (await t.bearer('ada', { admin: true })).headers;
    admin = await agent(t, ada);
    olive = (await t.bearer('olive')).headers;
    await t.bearer('cy', { groups: ['platform-people'] });
    for (const [name, prefix] of [['Plat', 'PLAT'], ['Pay', 'PAY']] as const) {
      await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name } });
      await admin.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: name.toLowerCase(), prefix, name: `${name} decisions` } });
    }
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: tree({}) }] });
    await admin.call('vantage_write', {
      writes: [
        { address: 'PLAT', text: record('Deploy through the pipeline', 'Every workload deploys through the release pipeline.', 'platform') },
        { address: 'PLAT', text: record('Plan in cycles', 'The platform team plans in two week cycles.') },
        { address: 'PAY', text: record('Reconcile nightly', 'Payments reconcile the ledger every night.') },
      ],
    });
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('an admin binds a workspace its scope owns as the home, and the tree says so', async () => {
    expect(await admin.call('vantage_write', { writes: [{ address: 'scopes', text: tree({ platform: 'plat' }) }] })).toContain('platform has its home in workspace plat');
    expect(await admin.call('vantage_read', { addresses: ['scopes'] })).toContain('home: plat');
    expect(await admin.call('vantage_read', { addresses: ['scopes/platform'] })).toContain('front: /scopes/platform');
    const wrong = await admin.attempt('vantage_write', { writes: [{ address: 'scopes', text: tree({ platform: 'pay' }) }] });
    expect(wrong.text).toContain('workspace pay belongs to payments');
  });

  test('the hub makes a home for a department that has none; only an admin may', async () => {
    expect((await t.json('/api/v1/governance/domains/homes', { method: 'POST', headers: olive, body: JSON.stringify({ scope: 'payments' }) })).status).toBe(403);
    const made = await t.json('/api/v1/governance/domains/homes', { method: 'POST', headers: ada, body: JSON.stringify({ scope: 'payments' }) });
    expect(made.status).toBe(200);
    expect(made.body['workspace']).toBe('payments');
    const ws = await t.ctx.db.query<{ scope: string }>("select scope from workspaces where slug = 'payments'");
    expect(ws[0]?.scope).toBe('payments');
    expect((await t.json('/api/v1/governance/domains/homes', { method: 'POST', headers: ada, body: JSON.stringify({ scope: 'acme' }) })).status).toBe(400);
  });

  test("a front page shows anyone signed in the scope's domain lines, people, programs, and workspace names, and nothing else", async () => {
    const front = await t.json('/api/v1/scopes/platform/front', { headers: olive });
    expect(front.status).toBe(200);
    const body = front.body as { domains: { pin: { topic: string; applies?: string }; lines: { ref: string }[] }[]; people: string[]; workspaces: string[]; home: { opens: boolean } };
    expect(body.domains.map((d) => [d.pin.topic, d.pin.applies, d.lines.map((l) => l.ref)])).toEqual([['platform', 'when you build on or change the cloud platform', ['PLAT-2001']]]);
    expect(body.people).toContain('pam@example.com');
    expect(body.people).toContain('cy');
    expect(body.workspaces).toEqual(['Plat']);
    expect(body.home.opens).toBe(false);
    const view = (await pageModel(t, '/scopes/platform', olive, 'scope-front')).view;
    expect(view.areas.flatMap((a) => a.lines.map((l) => l.marks[0]))).toEqual([{ text: 'PLAT-2001', strong: true }]);
    expect(view.home).toBeUndefined();
    expect((await page('/scopes/acme', olive)).status).toBe(404);
  });

  test('the library lists every scope, each line that binds one, why, and where it reaches; house lines only to members', async () => {
    const index = (await t.json('/api/v1/library/standards', { headers: olive })).body['scopes'] as { key: string }[];
    expect(index.map((s) => s.key)).toEqual(['estate', 'acme', 'payments', 'platform']);
    type Lib = { lines: { ref: string; why: string; reaches: string[] }[]; withheld: boolean };
    const outside = (await t.json('/api/v1/library/standards/payments', { headers: olive })).body as Lib;
    expect(outside.lines.map((l) => [l.ref, l.why])).toEqual([['PLAT-2001', 'domain']]);
    expect(outside.lines[0]!.reaches).toEqual(['acme', 'payments', 'platform']);
    expect(outside.withheld).toBe(true);
    const whole = (await t.json('/api/v1/library/standards/payments', { headers: ada })).body as Lib;
    expect(whole.lines.map((l) => [l.ref, l.why]).sort()).toEqual([['PAY-2001', 'own'], ['PLAT-2001', 'domain']]);
    const lib = (await pageModel(t, '/standards/payments', olive, 'standards')).view;
    const lines = lib.areas.flatMap((a) => a.lines);
    expect(lines.map((l) => l.marks[0])).toEqual([{ text: 'PLAT-2001', strong: true }]);
    expect(lines[0]!.reach).toBe('Reaches acme, payments, platform.');
    expect(lib.scopes.filter((s) => s.current).map((s) => s.href)).toEqual(['/standards/payments']);
    expect((await pageModel(t, '/standards', olive, 'standards')).view.lead).toStartWith('Pick a scope');
  });
});
