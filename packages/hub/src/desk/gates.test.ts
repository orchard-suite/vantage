import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bare, SAMPLE_YAML, type TestApp } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { approvalAfterEdit } from '../auth/edit-approval.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { agentTemplates } from '../templates/store.ts';
import { tell } from '../templates/fixture.ts';
import { adminCounts } from '../web/admin-counts.ts';
import { hubFacts } from '../web/hub-facts.ts';
import { hubNeeds } from '../web/hub-parts.ts';
import { gateActs, gateId, waitingGates } from './gates.ts';
import { readDesk } from './read.ts';

describe('what an edit leaves of an approval (VAN-2028)', () => {
  test('a Platform admin keeps it, anyone else gives it back, and a pending or stopped one stays as it was', () => {
    expect(approvalAfterEdit({ system: 'admin' }, 'approved', true)).toEqual({ approval: 'approved', kept: true });
    expect(approvalAfterEdit({}, 'approved', true)).toEqual({ approval: 'pending', kept: false });
    expect(approvalAfterEdit({}, 'approved', false)).toEqual({ approval: 'approved', kept: false });
    expect(approvalAfterEdit({ system: 'admin' }, 'pending', true)).toEqual({ approval: 'pending', kept: false });
    expect(approvalAfterEdit({ system: 'admin' }, 'stopped', true)).toEqual({ approval: 'stopped', kept: false });
    expect(approvalAfterEdit({}, 'stopped', true)).toEqual({ approval: 'stopped', kept: false });
  });
});

type Bearer = Awaited<ReturnType<TestApp['bearer']>>;

async function space(t: TestApp, who: Bearer): Promise<string> {
  const ws = ((await t.json('/api/v1/workspaces', { headers: who.headers })).body['workspaces'] as { slug: string }[])[0]!;
  await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: who.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
  await createWorker(t.ctx).drain();
  return ws.slug;
}

const gates = async (t: TestApp, who: Bearer): Promise<string[]> => (await readDesk(t.ctx, who.principal, (s) => s)).desk.rows.filter((r) => r.form === 'gate').map((r) => String(r.what));

describe('connectors and publications at the gate', () => {
  test('a non-admin edit sends one back to every admin Inbox, and an admin edit keeps it running', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vantage-gate-'));
    try {
      const t = await bare({ env: { CONNECTOR_APPROVAL: 'true', PUBLICATION_APPROVAL: 'true' } });
      const admin = await t.bearer('admin', { admin: true });
      const author = await t.bearer('author');
      const mine = await space(t, author);
      const theirs = await space(t, admin);
      const spec = { name: 'Share folder', document: 'sample', formats: ['svg'], target: 'fs', config: { path: dir }, trigger: { kind: 'manual' }, titleBlock: false };

      // An author's new connector and publication wait, on every admin's Desk and on nobody else's.
      const conn = await t.json(`/api/v1/workspaces/${mine}/connectors`, { method: 'POST', headers: author.headers, body: JSON.stringify({ name: 'Inbound', connector: 'push', clientId: 'c-one' }) });
      expect(conn.body['approval']).toBe('pending');
      const pub = await t.json(`/api/v1/workspaces/${mine}/publications`, { method: 'POST', headers: author.headers, body: JSON.stringify(spec) });
      expect(pub.body['approval']).toBe('pending');
      expect(await gates(t, admin)).toEqual(['connector', 'publication']);
      expect(await gates(t, author)).toEqual([]);

      // Approved, they leave the Desk.
      const connId = conn.body['id'] as string;
      const pubId = pub.body['id'] as string;
      await t.json(`/api/v1/admin/connectors/${connId}/approve`, { method: 'POST', headers: admin.headers });
      await t.json(`/api/v1/admin/publications/${pubId}/approve`, { method: 'POST', headers: admin.headers });
      expect(await gates(t, admin)).toEqual([]);

      // The author changes what it reads: it waits again, and the Desk says whose change it waits on.
      const edited = await t.json(`/api/v1/workspaces/${mine}/connectors/inbound`, { method: 'PUT', headers: author.headers, body: JSON.stringify({ name: 'Inbound', connector: 'push', clientId: 'c-two' }) });
      expect(edited.body['approval']).toBe('pending');
      const desk = (await readDesk(t.ctx, admin.principal, (s) => s)).desk.rows.find((r) => r.form === 'gate')!;
      expect(desk).toMatchObject({ lane: 'approve', what: 'connector', who: { kind: 'person' } });
      await t.json(`/api/v1/admin/connectors/${connId}/approve`, { method: 'POST', headers: admin.headers });

      // An admin's own change keeps the approval, and the audit says so.
      const own = await t.json(`/api/v1/workspaces/${theirs}/connectors`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ name: 'Theirs', connector: 'push', clientId: 'c-three' }) });
      await t.json(`/api/v1/admin/connectors/${own.body['id'] as string}/approve`, { method: 'POST', headers: admin.headers });
      const kept = await t.json(`/api/v1/workspaces/${theirs}/connectors/theirs`, { method: 'PUT', headers: admin.headers, body: JSON.stringify({ name: 'Theirs', connector: 'push', clientId: 'c-four' }) });
      expect(kept.body['approval']).toBe('approved');
      const ownPub = await t.json(`/api/v1/workspaces/${theirs}/publications`, { method: 'POST', headers: admin.headers, body: JSON.stringify(spec) });
      await t.json(`/api/v1/admin/publications/${ownPub.body['id'] as string}/approve`, { method: 'POST', headers: admin.headers });
      const moved = await t.json(`/api/v1/workspaces/${theirs}/publications/${ownPub.body['id'] as string}`, { method: 'PUT', headers: admin.headers, body: JSON.stringify({ ...spec, config: { path: join(dir, 'elsewhere') } }) });
      expect(moved.body['approval']).toBe('approved');
      expect(await gates(t, admin)).toEqual([]);
      const audits = await t.ctx.db.query<{ what: string; details: Record<string, unknown> }>("select what, details from audit where what in ('connector.update', 'publication.update') order by at");
      expect(audits.map((a) => [a.what, a.details['approvalKept'] !== undefined])).toEqual([
        ['connector.update', false],
        ['connector.update', true],
        ['publication.update', true],
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('new versions of agents and tools at the gate', () => {
  test('one that an admin is emailed about shows in no Inbox, no menu count, or nowhere in the Control room, or its card approves nothing', async () => {
    const t = await bare();
    const admin = await t.bearer('admin', { admin: true });
    const plain = await t.bearer('plain');
    const mail = { name: 'mail', runs: 'live', covers: 'personal' } as const;
    await tell(t.ctx, DEFAULT_ORG, { name: 'clerk' }, { name: 'packer' }, mail);
    const on = await agentTemplates(t.ctx.db, DEFAULT_ORG).then((all) => all.find((x) => x.name === 'mail')!.now!);
    await t.ctx.db.query('insert into tool_switches (org_id, template, version, is_on, set_by, copy) values ($1, $2, 1, true, $3, $4)', [DEFAULT_ORG, 'mail', admin.principal.userId, JSON.stringify(on)]);
    const seen = async (): Promise<unknown[]> => {
      const counts = await adminCounts(t.ctx, admin.principal);
      const needs = hubNeeds(await hubFacts(t.ctx, DEFAULT_ORG, admin.principal.userId, true)).filter((n) => n.id.startsWith('releases:'));
      return [await gates(t, admin), counts['/admin/sprout/agents']?.n, counts['/admin/sprout/apps']?.n, needs.map((n) => n.title)];
    };
    expect(await seen()).toEqual([[], undefined, undefined, []]);

    // The packer's tests have not passed, so nobody is asked about it yet.
    await tell(t.ctx, DEFAULT_ORG, { name: 'clerk', version: 2, reaches: 'the shop and the till' }, { name: 'packer', version: 2, reaches: 'the dock', tested: 'not yet run' }, { ...mail, version: 2 });
    expect(await seen()).toEqual([['agent version', 'tool version'], 1, 1, ['Version 2 of clerk waits for your yes', 'Version 2 of mail waits for your yes']]);
    expect(await gates(t, plain)).toEqual([]);

    const clerk = (await waitingGates(t.ctx, admin.principal)).find((g) => gateId(g) === 'gate:agent:clerk@2')!;
    const yes = gateActs(clerk)[0]!;
    const press = (who: Bearer) => t.json(yes.api, { method: yes.method, headers: who.headers, body: JSON.stringify(yes.body) });
    expect((await press(plain)).status).toBe(403);
    expect((await press(admin)).status).toBe(200);
    expect(await seen()).toEqual([['tool version'], undefined, 1, ['Version 2 of mail waits for your yes']]);
  });
});
