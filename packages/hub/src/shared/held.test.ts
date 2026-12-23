/** The facts each process holds (VAN-3123 point 4): a change one process makes holds on another at its next request, with no notice between them. */
import { expect, test } from 'bun:test';
import { createHubApp } from '../web/app.ts';
import { Load } from '../load/load.ts';
import { silentLogger } from '../log.ts';
import { world } from '../testing.ts';

const beacon = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const bob = await t.bearer('bob');
  const send = async (method: string, path: string, body?: unknown) => {
    const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    expect(r.status).toBeLessThan(300);
    return r.body;
  };
  await send('POST', '/workspaces', { name: 'Beacon' });
  await send('POST', '/workspaces', { name: 'Harbor' });
  const grant = (await send('POST', '/workspaces/beacon/grants', { role: 'viewer', subjectKind: 'user', subjectId: bob.principal.userId }))['id'] as string;
  const team = (await send('POST', '/admin/teams', { name: 'Harbor crew' }))['id'] as string;
  await send('PUT', `/admin/teams/${team}/members/${bob.principal.userId}`);
  await send('POST', '/workspaces/harbor/grants', { role: 'viewer', subjectKind: 'team', subjectId: team });
  return { ada: ada.headers, bob: bob.headers, bobId: bob.principal.userId, grant, team };
});

test('a grant or a team taken away on one process refuses the person on another at its next request', async () => {
  const t = await beacon();
  // A second process on the same database: its own load ledger, so its own holding.
  const other = createHubApp({ ...t.ctx, load: new Load(t.ctx.db, silentLogger) });
  const opens = async (slug: string) => (await other.request(`/api/v1/workspaces/${slug}`, { headers: t.made.bob })).status;
  // Twice, so the second answers from what the other process holds.
  for (let i = 0; i < 2; i++) expect([await opens('beacon'), await opens('harbor')]).toEqual([200, 200]);
  expect((await t.json(`/api/v1/workspaces/beacon/grants/${t.made.grant}`, { method: 'DELETE', headers: t.made.ada })).status).toBe(204);
  expect((await t.json(`/api/v1/admin/teams/${t.made.team}/members/${t.made.bobId}`, { method: 'DELETE', headers: t.made.ada })).status).toBe(204);
  expect(await opens('beacon')).toBeGreaterThanOrEqual(400);
  expect(await opens('harbor')).toBeGreaterThanOrEqual(400);
});
