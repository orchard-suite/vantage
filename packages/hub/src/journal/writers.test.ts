import { describe, expect, test } from 'bun:test';
import { RUN_KIND_HEADER } from '@vantage/mcp';
import { testApp, testUser } from '../testing.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { createToken } from '../auth/tokens.ts';
import { dayText, dayVersions, writeDay } from './store.ts';
import { BACKGROUND_WRITERS } from './writers.ts';
import type { Principal } from '../auth/principal.ts';

const DAY = '2026-12-01';
const put = (text: string, revision?: string): RequestInit => ({ method: 'PUT', body: JSON.stringify({ text, ...(revision ? { revision } : {}) }) });

describe('who writes a journal (VAN-2018)', () => {
  test('the owner, their agent, and an assistant signed in as them write; every other caller is refused at the store', async () => {
    const t = await testApp();
    const { principal: ada } = await testUser(t.ctx, 'ada');
    const { principal: bob } = await testUser(t.ctx, 'bob', { admin: true });
    const ws = await workspaceAt(t.ctx, ada, '~', 'author');
    const write = async (p: Principal, text: string) => writeDay(t.ctx, p, ws, DAY, text, { revision: (await dayText(t.ctx, ws, DAY)).revision, surface: 'mcp' });

    expect((await write(ada, 'by hand')).status).toBe('saved');
    expect((await write({ ...ada, agent: { id: 'a1', label: 'claude on laptop-1' } }, 'via my agent')).status).toBe('saved');
    expect((await write({ ...ada, via: 'issuer', client: 'office-assistant' }, 'via the assistant')).status).toBe('saved');

    await expect(write(bob, 'not mine')).rejects.toThrow('written only by its owner');
    await expect(write({ ...ada, token: { id: 't1', kind: 'automation', scope: { workspaceId: ws.id, role: 'author' } } }, 'a token')).rejects.toThrow('an automation token never writes a journal');
    await expect(write({ ...ada, module: { clientId: 'forms' } }, 'an app')).rejects.toThrow('an app writes none');
    await expect(write({ ...ada, agent: { id: 'a1', label: 'claude on laptop-1' }, background: { kind: 'delegation', ref: '3' } }, 'a delegation')).rejects.toThrow('journal: background writers');
    await expect(write({ ...ada, background: { kind: 'routine', ref: 'nightly' } }, 'a routine')).rejects.toThrow('background run (routine nightly)');
    expect((await dayText(t.ctx, ws, DAY)).text).toBe('via the assistant');
    await t.ctx.db.close();
  });

  test('turned on by the owner, a background run writes and its version names the run', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    const ws = await workspaceAt(t.ctx, me.principal, '~', 'author');
    const bg = { ...me.headers, [RUN_KIND_HEADER]: 'delegation:3' };

    const refused = await t.json(`/api/v1/workspaces/${ws.slug}/journal/${DAY}`, { ...put('nightly'), headers: bg });
    expect(refused.status).toBe(403);
    expect(String(refused.body['message'] ?? refused.body['error'])).toContain('background writers');

    const other = await t.bearer('bob');
    expect((await t.json(`/api/v1/workspaces/${ws.slug}`, { method: 'PATCH', body: JSON.stringify({ settings: { [BACKGROUND_WRITERS]: 'on' } }), headers: other.headers })).status).not.toBe(200);
    expect((await t.json(`/api/v1/workspaces/${ws.slug}`, { method: 'PATCH', body: JSON.stringify({ settings: { [BACKGROUND_WRITERS]: 'on' } }), headers: me.headers })).status).toBe(200);

    const saved = await t.json(`/api/v1/workspaces/${ws.slug}/journal/${DAY}`, { ...put('nightly'), headers: bg });
    expect(saved.status).toBe(200);
    expect((await dayVersions(t.ctx, ws.id, DAY))[0]!.agent).toBe('an agent under delegation 3');
    await t.ctx.db.close();
  });

  test('a team journal takes no write from any person or agent until its workspace agent ships', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    const made = await t.json('/api/v1/workspaces', { method: 'POST', body: JSON.stringify({ name: 'Crew' }), headers: me.headers });
    const slug = String(made.body['slug']);
    await t.json(`/api/v1/workspaces/${slug}`, { method: 'PATCH', body: JSON.stringify({ settings: { journal: 'on' } }), headers: me.headers });
    const r = await t.json(`/api/v1/workspaces/${slug}/journal/${DAY}`, { ...put('team day'), headers: me.headers });
    expect(r.status).toBe(403);
    expect(JSON.stringify(r.body)).toContain("workspace agent's journal job");
    const { plaintext } = await createToken(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, kind: 'automation', name: 'robot', scope: { workspaceId: made.body['id'] as string, role: 'author' } });
    expect((await t.json(`/api/v1/workspaces/${slug}/journal/${DAY}`, { ...put('robot day'), headers: { authorization: `Bearer ${plaintext}` } })).status).toBe(403);
    await t.ctx.db.close();
  });
});
