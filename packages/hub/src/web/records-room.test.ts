/** The Records and standards room (VAN-5048 point 7): rulers and proposals, open findings assigned and dismissed from their rows, standards with their exceptions, kinds beside their bases, and a steward's narrower room. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { runDetectors } from '../insights/run.ts';
import type { Detector } from '../insights/detector.ts';
import type { Edition } from '../standards/model.ts';
import type { ExceptionRow } from '../standards/exceptions.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { RecordsFacts } from './records-room-data.ts';
import { recordsRoomModel } from './records-room.ts';
import { shippedDef } from '../tracking/kinds.ts';

const TREE = `source: hub
scopes:
  - id: harbor
    name: Harbor
    kind: organization
  - id: finance
    name: Finance
    kind: department
    parent: harbor
    steward: fay@example.com
  - id: payments
    name: Payments
    kind: program
    parent: finance
    steward: tess@example.com
  - id: beacon
    name: Beacon
    kind: program
    parent: harbor
    steward: bob@example.com
workspaces:
  fin: finance
  pay: payments
  beacon: beacon
`;

const KINDS = ['title: Pay insights\nkind: { prefix: PIN, name: Pay insights, base: insight }\nviews: []\n', 'title: Pay work\nkind: { prefix: PW, name: Pay work, base: work-item }\nviews: []\n'];

const stuck: Detector = {
  id: 'test-detector',
  about: 'what the test says is wrong',
  detect: () => [{ subject: 'PW-1', scope: 'payments', title: 'PW-1 looks stuck', severity: 'high', evidence: [{ line: 'no event for 20 days', address: 'PW-1#history' }], facts: { last: '2026-11-01' } }],
};

describe('the Records and standards room', () => {
  let t: TestApp;
  let ada: Record<string, string>;
  let tess: Record<string, string>;
  let bob: Record<string, string>;
  const write = (): Record<string, string> => ({ ...ada, 'idempotency-key': crypto.randomUUID() });
  const room = async (path: string, headers = ada) => (await pageModel(t, path, headers, 'admin-records')).view;

  beforeAll(async () => {
    t = await testApp();
    ada = (await t.bearer('ada', { admin: true })).headers;
    tess = (await t.bearer('tess')).headers;
    bob = (await t.bearer('bob')).headers;
    const root = await agent(t, ada);
    for (const [name, prefix] of [['Fin', 'FIN'], ['Pay', 'PAY'], ['Beacon', 'BEA']] as const) {
      await t.json('/api/v1/workspaces', { method: 'POST', headers: ada, body: JSON.stringify({ name }) });
      await root.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: name.toLowerCase(), prefix, name: `${name} decisions` } });
    }
    await root.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
    for (const yaml of KINDS) expect((await t.json('/api/v1/workspaces/pay/documents', { method: 'POST', headers: ada, body: JSON.stringify({ yaml }) })).status).toBe(201);
    const orgId = (await t.ctx.db.query<{ org_id: string }>("select org_id from workspaces where slug = 'pay'"))[0]!.org_id;
    expect((await runDetectors(t.ctx, orgId, 'event', [stuck])).raised).toEqual(['PIN-1']);
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('an admin opens every tab, and the old approvals addresses send here', async () => {
    const m = await room('/admin/records');
    expect(m.tabs.map((x) => x.label)).toEqual(['Rulers and proposals', 'Findings', 'Standards', 'Kinds of work']);
    expect(m.narrowed).toBeNull();
    expect(m.rulers?.layers.map((l) => l.api)).toContain('estate');
    for (const old of ['/admin/organization?tab=approvals', '/admin/governance']) {
      const r = await t.app.request(old, { headers: ada });
      expect([r.status, r.headers.get('location')]).toEqual([301, '/admin/records']);
    }
    expect((await pageModel(t, '/admin/organization', ada, 'admin-organization')).view.org.tabs.map((x) => x.id)).toEqual(['scope', 'rules', 'move', 'access']);
  });

  test('a finding is assigned from its row, and its owner dismisses it with a note', async () => {
    const before = (await room('/admin/records?tab=findings')).findings!;
    expect(before.rows.map((r) => [r.key, r.severity, r.owner, r.mine])).toEqual([['PIN-1', 'high', 'tess@example.com', false]]);
    expect(before.sum).toBe('1 open finding, 1 high.');
    const row = before.rows[0]!;
    const put = await t.json(before.assign, { method: 'PUT', headers: write(), body: JSON.stringify({ item: row.key, owner: 'me' }) });
    expect(put.body).toMatchObject({ key: 'PIN-1', line: 'saved PIN-1 (owner)' });
    const mine = (await room('/admin/records?tab=findings')).findings!.rows[0]!;
    expect([mine.owner, mine.mine]).toEqual(['ada@example.com', true]);
    expect((await t.json(row.move, { method: 'POST', headers: write(), body: JSON.stringify({ to: 'dismissed' }) })).status).toBe(409);
    expect((await t.json(row.move, { method: 'POST', headers: write(), body: JSON.stringify({ to: 'dismissed', note: 'Paused on purpose.' }) })).status).toBe(200);
    expect((await room('/admin/records?tab=findings')).findings).toMatchObject({ rows: [], sum: 'No open findings.' });
  });

  test("a steward opens it narrowed to what they lead, and anyone else is refused", async () => {
    const m = await room('/admin/records', tess);
    expect(m.narrowed).toBe('Narrowed to what you lead: Payments.');
    expect(m.rulers!.workspaces.map((w) => w.slug)).toEqual(['pay']);
    expect(m.rulers!.layers.map((l) => l.api)).not.toContain('estate');
    expect(m.rulers!.changes).toEqual([]);
    const kinds = (await room('/admin/records?tab=kinds', tess)).kinds!;
    expect(kinds.groups.flatMap((g) => g.kinds.map((k) => k.space))).not.toContain('Beacon');
    expect((await room('/admin/records', bob)).rulers!.workspaces.map((w) => w.slug)).toEqual(['beacon']);
    const sam = (await t.bearer('sam')).headers;
    expect((await t.app.request('/admin/records', { headers: sam })).status).toBe(403);
  });
});

describe('the room model', () => {
  const work = shippedDef('work-item');
  const kind = (id: string, workspace_id: string, address: string, def: Partial<KindRow['definition']>): KindRow => ({ ...({} as KindRow), id, workspace_id, address, name: address, definition: { ...work, base: 'work-item', root: 'work-item', ...def } });
  const edition = (scope: string, version: number, state: Edition['state'], problems: string[] = []): Edition => ({ ...({} as Edition), scope, version, state, problems, publishedAt: state === 'published' ? new Date('2026-11-02T12:00:00Z') : null, publishedBy: state === 'published' ? 'u-ada via token t-1' : null });
  const exception = (number: number, scope: string, state: ExceptionRow['state'], ends: string | null): ExceptionRow => ({ ...({} as ExceptionRow), number, scope, line: '01REC', reason: 'A vendor holds it', state, ends, asked_by: 'tess@example.com', granted_by: state === 'granted' ? 'fay@example.com' : null });
  const facts = (o: Partial<RecordsFacts>): RecordsFacts => ({
    admin: true,
    narrowed: [],
    scopeNames: new Map([['payments', 'Payments']]),
    governance: { layers: [], workspaces: [], waiting: [], changes: [], standard: { steward_gate: false, clash: 'strictest', exceptions: { rules: {} } }, adminRulings: 0, findings: [] } as unknown as RecordsFacts['governance'],
    deputies: [],
    spaces: [
      { id: 'w1', slug: 'pay', name: 'Pay', scopes: ['payments'], selfApprove: true },
      { id: 'w2', slug: 'fin', name: 'Fin', scopes: ['finance'], selfApprove: true },
    ],
    insights: [],
    moreInsights: 0,
    published: new Map(),
    next: new Map(),
    exceptions: [],
    lineRefs: new Map([['01REC', 'HAR-2001']]),
    people: new Map([['u-ada', 'ada@example.com']]),
    kinds: [],
    ...o,
  });

  test("each scope's editions show beside its exceptions, asked ones first", () => {
    const m = recordsRoomModel(
      facts({
        published: new Map([['', edition('', 3, 'published')], ['payments', edition('payments', 2, 'published')]]),
        next: new Map([['payments', edition('payments', 3, 'pending', ['HAR-2001 names a rule that does not exist'])]]),
        exceptions: [exception(1, 'payments', 'granted', '2099-01-01'), exception(2, 'payments', 'requested', null), exception(3, 'payments', 'granted', '2020-01-01')],
      }),
      'standards',
      Date.parse('2026-12-10T12:00:00Z'),
    ).standards!;
    expect(m.editions.map((e) => [e.scope, e.href, e.published, e.next, e.problems, e.exceptions])).toEqual([
      ['The estate', '/standards/estate', 'Edition 3, published 2026-11-02 by ada@example.com through a token', null, [], 'None'],
      ['Payments', '/standards/payments', 'Edition 2, published 2026-11-02 by ada@example.com through a token', 'Edition 3 waits to publish', ['HAR-2001 names a rule that does not exist'], '1 in force, 1 asked'],
    ]);
    expect(m.exceptions.map((x) => [x.number, x.line, x.state, x.tone, x.by])).toEqual([
      [2, 'HAR-2001', 'Asked', 'warn', 'Asked by tess@example.com'],
      [3, 'HAR-2001', 'Ended', '', 'Granted by fay@example.com'],
      [1, 'HAR-2001', 'In force', 'info', 'Granted by fay@example.com'],
    ]);
  });

  test('kinds group by what they build on, each says where it differs, and the one that moved furthest comes first', () => {
    const own = kind('k1', 'w1', 'pay/work', {});
    const legal = { id: 'legal', text: 'Legal check', class: 'in-progress' as const };
    const copy = kind('k2', 'w2', 'fin/work', { base: 'pay/work', baseId: 'k1', states: [...work.states.filter((s) => s.class !== 'parked'), legal] });
    const m = recordsRoomModel(facts({ kinds: [own, copy] }), 'kinds').kinds!;
    expect(m.sum).toBe('2 kinds of work across 2 workspaces.');
    const parked = work.states.filter((s) => s.class === 'parked');
    // One stage added and each parked stage left out; a move to a stage it leaves out narrows nothing.
    const far = 1 + parked.length;
    const [a, b] = m.groups[0]!.kinds;
    expect([a!.space, a!.same, a!.moved]).toEqual(['Fin', false, far]);
    expect(a!.differs).toStartWith(`Against pay/work: adds Legal check; leaves out ${parked.map((p) => p.text).join(', ')}`);
    expect([b!.space, b!.same, b!.moved, b!.differs]).toEqual(['Pay', true, 0, 'The same as the shipped work-item']);
    expect(m.groups.map((g) => [g.base, g.line])).toEqual([['work-item', `2 kinds, 1 moved from what it builds on, the furthest by ${far} changes`]]);
  });
});
