/** The Records and standards room (VAN-5048 point 7): rulers and proposals, open findings assigned and dismissed from their rows, standards with their exceptions, kinds beside their bases, and a steward's narrower room. */
import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { runDetectors } from '../insights/run.ts';
import type { Detector } from '../insights/detector.ts';
import type { ExceptionRow } from '../standards/exceptions.ts';
import type { RecordsFacts } from './records-room-data.ts';
import { recordsRoomModel } from './records-room.ts';

const TREE = `source: hub
scopes:
  - id: harbor
    name: Harbor
    kind: organization
  - id: finance
    name: Finance
    kind: department
    parent: harbor
    steward: grace@example.com
  - id: payments
    name: Payments
    kind: program
    parent: finance
    steward: steward@example.com
  - id: beacon
    name: Beacon
    kind: program
    parent: harbor
    steward: builder@example.com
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

/** Fin, Pay, and Beacon with registries under the tree, Pay's insight and work kinds, and one finding the detector raised on Pay. */
const records = world(async (t) => {
  const ada = (await t.bearer('ada', { admin: true })).headers;
  const root = await agent(t, ada);
  for (const [name, prefix] of [['Fin', 'FIN'], ['Pay', 'PAY'], ['Beacon', 'BEA']] as const) {
    await t.json('/api/v1/workspaces', { method: 'POST', headers: ada, body: JSON.stringify({ name }) });
    await root.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: name.toLowerCase(), prefix, name: `${name} decisions` } });
  }
  await root.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
  for (const yaml of KINDS) expect((await t.json('/api/v1/workspaces/pay/documents', { method: 'POST', headers: ada, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const orgId = (await t.ctx.db.query<{ org_id: string }>("select org_id from workspaces where slug = 'pay'"))[0]!.org_id;
  expect((await runDetectors(t.ctx, orgId, 'event', [stuck])).raised).toEqual(['PIN-1']);
  return { ada, steward: (await t.bearer('steward')).headers, builder: (await t.bearer('builder')).headers, stranger: (await t.bearer('stranger')).headers };
});

describe('the Records and standards room', () => {
  test('a finding is assigned from its row, and its owner dismisses it only with a note', async () => {
    const t = await records();
    const { ada } = t.made;
    const write = (): Record<string, string> => ({ ...ada, 'idempotency-key': crypto.randomUUID() });
    const findings = async () => (await pageModel(t, '/admin/records?tab=findings', ada, 'admin-records')).view.findings!;
    const before = await findings();
    expect(before.rows.map((r) => [r.key, r.owner, r.mine])).toEqual([['PIN-1', 'steward@example.com', false]]);
    const row = before.rows[0]!;
    expect((await t.json(before.assign, { method: 'PUT', headers: write(), body: JSON.stringify({ item: row.key, owner: 'me' }) })).body).toMatchObject({ key: 'PIN-1' });
    expect((await findings()).rows.map((r) => [r.owner, r.mine])).toEqual([['ada@example.com', true]]);
    expect((await t.json(row.move, { method: 'POST', headers: write(), body: JSON.stringify({ to: 'dismissed' }) })).status).toBe(409);
    expect((await t.json(row.move, { method: 'POST', headers: write(), body: JSON.stringify({ to: 'dismissed', note: 'Paused on purpose.' }) })).status).toBe(200);
    expect((await findings()).rows).toEqual([]);
  });

  test('a steward opens it narrowed to what they lead, and anyone else is refused', async () => {
    const t = await records();
    const { steward, builder, stranger } = t.made;
    const room = async (path: string, headers: Record<string, string>) => (await pageModel(t, path, headers, 'admin-records')).view;
    const m = await room('/admin/records', steward);
    expect(m.rulers!.workspaces.map((w) => w.slug)).toEqual(['pay']);
    expect(m.rulers!.layers.map((l) => l.api)).not.toContain('estate');
    expect(m.rulers!.changes).toEqual([]);
    expect((await room('/admin/records?tab=kinds', steward)).kinds!.groups.flatMap((g) => g.kinds.map((k) => k.space))).not.toContain('Beacon');
    expect((await room('/admin/records', builder)).rulers!.workspaces.map((w) => w.slug)).toEqual(['beacon']);
    expect((await t.app.request('/admin/records', { headers: stranger })).status).toBe(403);
  });
});

describe('the room model', () => {
  const exception = (number: number, scope: string, state: ExceptionRow['state'], ends: string | null): ExceptionRow => ({ ...({} as ExceptionRow), number, scope, line: '01REC', reason: 'A vendor holds it', state, ends, asked_by: 'steward@example.com', granted_by: state === 'granted' ? 'grace@example.com' : null });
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

  test('an exception asked waits first, and one whose end has passed reads as ended, never in force', () => {
    const m = recordsRoomModel(
      facts({ exceptions: [exception(1, 'payments', 'granted', '2099-01-01'), exception(2, 'payments', 'requested', null), exception(3, 'payments', 'granted', '2020-01-01')] }),
      'standards',
      Date.parse('2026-12-10T12:00:00Z'),
    ).standards!;
    expect(m.exceptions.map((x) => [x.number, x.state])).toEqual([
      [2, 'Asked'],
      [3, 'Ended'],
      [1, 'In force'],
    ]);
  });
});
