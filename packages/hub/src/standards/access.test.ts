/** A standard and its exceptions read under one rule on the web, the API, and the tools (VAN-3093). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { stringify } from 'yaml';
import { pageModel, testApp, testUser, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { dayOf } from '../day.ts';
import { readableEdition, readsLine, type StandardReader } from './access.ts';
import type { Edition, StandardLine } from './model.ts';
import type { ViewOf } from '../web/views.ts';

const TREE = `source: hub
scopes:
  - id: acme
    name: Acme
    kind: organization
    steward: dee@example.com
    topics:
      platform: { owner: platform }
  - id: platform
    name: Platform
    kind: department
    parent: acme
    steward: pam@example.com
  - id: payments
    name: Payments
    kind: department
    parent: acme
    steward: bob@example.com
    groups: [payments-people]
  - id: checkout
    name: Checkout
    kind: team
    parent: payments
    steward: bob@example.com
workspaces:
  plat: platform
  pay: payments
`;

function record(title: string, line: string, topic?: string, category = 2): string {
  const position = { line, binding: 'must', binds: ['systems'], ...(topic ? { topic } : {}) };
  return `---\n${stringify({ title, status: 'accepted', category, decided: '2026-11-01', deciders: ['maintainers@example.com'], said: ['Decide it as written.'], position }, { lineWidth: 0 })}---\n\n## Context\n\nWhy.\n\n## Decision\n\nWhat.\n\n## Consequences\n\nWhat follows.\n`;
}

const ends = dayOf(new Date(Date.now() + 30 * 86_400_000));
const ask = (line: string): string => `---\n${stringify({ line, covers: { scope: 'payments', things: ['ledger-db'] }, safeguard: 'A nightly diff is read by a person.', ends }, { lineWidth: 0 })}---\n\nThe ledger cannot move this quarter.\n`;

describe('one read rule for a standard and its exceptions', () => {
  let t: TestApp;
  let admin: Agent;
  const doors = new Map<string, { headers: Record<string, string>; agent: Agent }>();

  beforeAll(async () => {
    t = await testApp();
    admin = await agent(t, (await t.bearer('ada', { admin: true })).headers);
    for (const [name, prefix] of [['Plat', 'PLAT'], ['Pay', 'PAY']] as const) {
      await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name } });
      await admin.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: name.toLowerCase(), prefix, name: `${name} decisions` } });
    }
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
    await admin.call('vantage_write', {
      writes: [
        { address: 'PLAT', text: record('Deploy through the pipeline', 'Every workload deploys through the release pipeline.', 'platform', 1) },
        { address: 'PAY', text: record('Reconcile nightly', 'Payments reconcile the ledger every night.') },
      ],
    });
    await admin.call('vantage_write', { writes: [{ address: 'exceptions', text: ask('PLAT-1001') }] });
    await admin.call('vantage_write', { writes: [{ address: 'exceptions', text: ask('PAY-2001') }] });
    // The pay workspace opens to the whole organization, so the web page is in reach of an outsider.
    const pay = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'pay'"))[0]!.id;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ('g-pay-org', $1, $2, 'viewer', 'org', $1)", [DEFAULT_ORG, pay]);
    await testUser(t.ctx, 'rita', { reader: true });
    for (const [who, opts] of [['olive', {}], ['cy', { groups: ['payments-people'] }], ['rita', {}]] as [string, { groups?: string[] }][]) {
      const { headers } = await t.bearer(who, opts);
      doors.set(who, { headers, agent: await agent(t, headers) });
    }
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  const of = (who: string) => doors.get(who)!;

  test('the tools: an outsider reads the domain line and the exception on it without its detail; a member and an org reader read it all', async () => {
    const outside = await of('olive').agent.call('vantage_read', { addresses: ['standard/payments'] });
    expect(outside).toContain('PLAT-1001');
    expect(outside).not.toContain('PAY-2001');
    expect(outside).toContain("House lines and the detail of exceptions read only to the scope's members");
    for (const who of ['cy', 'rita']) {
      const whole = await of(who).agent.call('vantage_read', { addresses: ['standard/payments'] });
      expect(whole).toContain('PLAT-1001');
      expect(whole).toContain('PAY-2001');
      expect(whole).not.toContain('read only to');
    }
    const list = await of('olive').agent.call('vantage_read', { addresses: ['exceptions'] });
    expect(list).toContain('exceptions/1 ');
    expect(list).not.toContain('exceptions/2 ');
    const one = await of('olive').agent.call('vantage_read', { addresses: ['exceptions/1'] });
    expect(one).not.toContain('The ledger cannot move');
    expect(one).not.toContain('ledger-db');
    expect(one).not.toContain('nightly diff');
    expect((await of('olive').agent.attempt('vantage_read', { addresses: ['exceptions/2'] })).text).toContain('no exceptions/2');
    expect(await of('cy').agent.call('vantage_read', { addresses: ['exceptions/2'] })).toContain('The ledger cannot move');
    expect(await of('olive').agent.call('vantage_outline', { address: 'standard/payments' })).toContain('areas: Infrastructure (1); 0 packs');
  });

  test('the API answers each reader the same', async () => {
    const lines = async (who: string): Promise<string[]> => ((await t.json('/api/v1/standards/payments', { headers: of(who).headers })).body['edition'] as { body: { lines: { ref: string }[] } }).body.lines.map((l) => l.ref);
    expect(await lines('olive')).toEqual(['PLAT-1001']);
    expect((await lines('cy')).sort()).toEqual(['PAY-2001', 'PLAT-1001']);
    const listed = (await t.json('/api/v1/exceptions', { headers: of('olive').headers })).body['exceptions'] as { number: number; reason: string; safeguard: string; covers: { things: string[] } }[];
    expect(listed.map((e) => e.number)).toEqual([1]);
    expect(listed[0]).toMatchObject({ reason: '', safeguard: '', covers: { things: [] } });
    expect((await t.json('/api/v1/exceptions/2', { headers: of('olive').headers })).status).toBe(404);
    const all = (await t.json('/api/v1/exceptions', { headers: of('rita').headers })).body['exceptions'] as { number: number; reason: string }[];
    expect(all.map((e) => e.number).sort()).toEqual([1, 2]);
    expect(all.every((e) => e.reason.includes('ledger'))).toBe(true);
  });

  test('the web page shows an outsider what the tools and the API do', async () => {
    const page = async (who: string, path: string): Promise<{ status: number; html: string }> => {
      const res = await t.app.request(path, { headers: of(who).headers });
      return { status: res.status, html: await res.text() };
    };
    const refs = (v: ViewOf<'standard'>): unknown[] => [...v.bands.flatMap((b) => b.areas), ...v.areas].flatMap((a) => a.lines.map((l) => l.marks[0]));
    const outside = (await pageModel(t, '/w/pay/standard', of('olive').headers, 'standard')).view;
    expect(refs(outside)).toEqual([expect.objectContaining({ key: 'PLAT-1001' })]);
    expect(outside.withheld).toContain('read only to the scope');
    const member = (await pageModel(t, '/w/pay/standard', of('cy').headers, 'standard')).view;
    expect(refs(member)).toContainEqual(expect.objectContaining({ key: 'PAY-2001' }));
    expect((await page('olive', '/w/pay/standard/exceptions/2')).status).toBe(404);
    const bare = (await pageModel(t, '/w/pay/standard/exceptions/1', of('olive').headers, 'exception')).view;
    expect(JSON.stringify(bare)).not.toContain('The ledger cannot move');
    expect(JSON.stringify(bare)).not.toContain('nightly diff');
    expect(bare.why).toBeNull();
    expect((await pageModel(t, '/w/pay/standard/exceptions/2', of('cy').headers, 'exception')).view.why?.html).toContain('The ledger cannot move');
  });
});

describe('an edition as a reader reads it', () => {
  const line = (ref: string, from: string, topic?: string): StandardLine => ({ record: ref.toLowerCase(), ref, title: ref, area: 'Practice', workspace: 'w', from, ...(topic ? { topic } : {}), path: from === 'payments' ? [] : [from], position: { line: ref, binding: 'must', binds: ['systems'], reach: { below: true, facets: [], paths: [] }, enforced_by: [], checked_by: [] } as unknown as StandardLine['position'] });
  const edition: Edition = {
    scope: 'payments',
    version: 3,
    state: 'published',
    hash: 'sha256:x',
    body: {
      lines: [line('PLAT-1', 'acme', 'platform'), line('PAY-1', 'payments'), line('ORG-1', '')],
      packs: [{ pack: 'p', origin: 'source', source: 's', on: true, from: 'payments' }],
      exceptions: [{ exception: 1, id: 'exception:A', line: 'PLAT-1', line_record: 'plat-1', scope: 'payments', records: [], things: ['db'], ends: '2099-01-01', granted_by: 'a steward', safeguard: 'A review.' }],
      pages: [{ page: 'pay/run/x.md', title: 'x', cites: ['PAY-1'] }],
    },
    manifest: { scope: 'payments', name: 'Payments', kind: 'department', builds_on: [] },
    changes: [{ what: 'line', change: 'added', ref: 'PAY-1', line: 'PAY-1' }],
    problems: [],
    builtAt: new Date(0),
    publishedAt: new Date(0),
    publishedBy: null,
  };
  const outsider: StandardReader = { all: false, members: new Set(['']) };

  test('an outsider keeps domain lines and the estate own lines, and loses house lines, packs, pages on them, and exception detail', () => {
    const r = readableEdition(outsider, edition);
    expect(r.body.lines.map((l) => l.ref)).toEqual(['PLAT-1', 'ORG-1']);
    expect(r.body.packs).toEqual([]);
    expect(r.body.pages).toEqual([]);
    expect(r.body.exceptions).toEqual([{ ...edition.body.exceptions[0]!, things: [], safeguard: '' }]);
    expect(r.changes).toEqual([]);
    expect(readsLine(outsider, 'payments', edition.body.lines[1]!)).toBe(false);
  });

  test('a member of the scope, or of one half of an owner and program binding, reads it whole', () => {
    expect(readableEdition({ all: false, members: new Set(['', 'payments']) }, edition)).toBe(edition);
    expect(readableEdition({ all: false, members: new Set(['', 'beacon']) }, { ...edition, scope: 'payments+beacon' }).body.packs).toHaveLength(1);
  });
});
