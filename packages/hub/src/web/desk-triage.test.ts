/** A Desk card where the space has the triage agent (VANR-392, VAN-3134): Triage means send to triage, one press that needs nothing. */
import { tell } from '../templates/fixture.ts';
import { expect, test } from 'bun:test';
import { seeded } from '../jobs/fixture.ts';
import { installJob, switchInstall } from '../jobs/install-write.ts';
import { jobPass } from '../jobs/fire.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { PAGE_HEADER } from './app-paths.ts';
import type { PageModel } from './app-page.ts';
import { missingOf, type StageView } from './desk-stage-model.ts';

const REQUESTS = 'title: Shop requests\nkind: { prefix: REQ, name: Shop requests, base: request }\nviews: []\n';
const TRIAGE = { name: 'triage', title: 'Triage', version: 1, owner: 'lead@example.com', runs: 'workspace', tools: 'items: machine', model: 'claude-model', tested: 'passed' };

test('where the triage agent is installed, the card offers Triage first, asks for nothing, and one press sends the request to it', async () => {
  const s = await seeded();
  await tell(s.t.ctx, s.ada.principal.orgId, TRIAGE);
  expect((await s.t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ yaml: REQUESTS }) })).status).toBe(201);
  await replaceScopes(s.t.ctx.db, s.ada.principal.orgId, 'hub', [{ id: 'payments', name: 'Payments', kind: 'team', facets: [], profile: {}, topics: {} }]);
  const triage = await installJob(s.t.ctx, s.ada.principal, { workspace: 'shop-floor', template: 'triage', trigger: { on: 'triage' } });
  await switchInstall(s.t.ctx, s.ada.principal, triage.id, true);
  await jobPass(s.t.ctx, s.ada.principal.orgId);
  const bob = (method: string, path: string, body?: unknown) => s.t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...s.bob.headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  expect((await bob('PUT', '/items', { kind: 'REQ', title: 'A price feed for the shop', owner: 'me' })).status).toBeLessThan(300);
  const page = async (path: string) => (await (await s.t.app.request(path, { headers: { 'x-forwarded-user': 'bob', 'x-forwarded-email': 'bob@example.com', origin: 'http://hub.test', [PAGE_HEADER]: '1' } })).json()) as PageModel;
  const m = await page(`/inbox?open=${encodeURIComponent('item:REQ-1')}`);
  if (m.view.kind !== 'desk' || !('stage' in m.view.stage)) throw new Error('no stage for REQ-1');
  const st: StageView = m.view.stage.stage;
  const send = st.acts[0]!;
  expect(send.label).toBe('Triage');
  // No size, owner, or scope: the agent names them, so the card asks for none and the act cannot fail for want of one.
  expect(send.needs?.inputs ?? []).toEqual([]);
  expect(missingOf(send, {})).toEqual({ inputs: [], elsewhere: [] });
  expect(send.needsNote ?? false).toBe(false);
  expect((await bob('POST', '/items/REQ-1/move', send.body)).status).toBe(200);
  expect(((await bob('GET', '/items/REQ-1')).body['card'] as { state: string }).state).toBe('triaging');
});
