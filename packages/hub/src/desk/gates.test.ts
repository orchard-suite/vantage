import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SAMPLE_YAML, testApp, type TestApp } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { approvalAfterEdit } from '../auth/edit-approval.ts';
import { readDesk } from './read.ts';

describe('what an edit leaves of an approval (VAN-2028)', () => {
  test('an org admin keeps it, anyone else gives it back, and a pending or stopped one stays as it was', () => {
    expect(approvalAfterEdit({ admin: true }, 'approved', true)).toEqual({ approval: 'approved', kept: true });
    expect(approvalAfterEdit({ admin: false }, 'approved', true)).toEqual({ approval: 'pending', kept: false });
    expect(approvalAfterEdit({ admin: false }, 'approved', false)).toEqual({ approval: 'approved', kept: false });
    expect(approvalAfterEdit({ admin: true }, 'pending', true)).toEqual({ approval: 'pending', kept: false });
    expect(approvalAfterEdit({ admin: true }, 'stopped', true)).toEqual({ approval: 'stopped', kept: false });
    expect(approvalAfterEdit({ admin: false }, 'stopped', true)).toEqual({ approval: 'stopped', kept: false });
  });
});

type Bearer = Awaited<ReturnType<TestApp['bearer']>>;

async function space(t: TestApp, who: Bearer): Promise<string> {
  const ws = ((await t.json('/api/v1/workspaces', { headers: who.headers })).body['workspaces'] as { slug: string }[])[0]!;
  await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: who.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
  await createWorker(t.ctx).drain();
  return ws.slug;
}

const gates = async (t: TestApp, who: Bearer): Promise<string[]> => (await readDesk(t.ctx, who.principal, (s) => s)).desk.rows.filter((r) => r.form === 'gate').map((r) => r.title);

describe('connectors and publications at the gate', () => {
  test('a non-admin edit sends one back to every admin Desk, and an admin edit keeps it running', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vantage-gate-'));
    try {
      const t = await testApp({ env: { CONNECTOR_APPROVAL: 'true', PUBLICATION_APPROVAL: 'true' } });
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
      expect(await gates(t, admin)).toEqual(['Inbound reads nothing until an admin approves it.', 'Share folder sends nothing until an admin approves it.']);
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
      expect(desk).toMatchObject({ lane: 'approve', what: 'connector', who: { kind: 'person', name: 'author' } });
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
      expect(audits.map((a) => [a.what, a.details['approvalKept'] ?? null])).toEqual([
        ['connector.update', null],
        ['connector.update', 'an org admin made the change'],
        ['publication.update', 'an org admin made the change'],
      ]);
      await t.ctx.db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
