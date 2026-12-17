/** A stale-reference card (VAN-3072): the hub makes an exact fix itself and the card is news (VAN-3195). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { findItem } from '../tracking/access.ts';
import { bodyOf } from '../tracking/read.ts';
import type { Decision } from '../decisions/types.ts';
import { runDetectors } from './run.ts';
import { raiseFindings } from './raise.ts';
import { staleRefs } from './facts.ts';
import { staleFinding, staleReference } from './detectors/stale-reference.ts';

const BASE = { category: 3, deciders: ['maintainers@example.com'], context: 'Why it was needed.', consequences: 'What follows.', alternatives: [] };

/** ARC-3002 and ARC-3003 cite ARC-3001, which ARC-3004 replaced, in a workspace that serves the team Payments. */
const cited = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'payments', name: 'Payments', kind: 'team', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'payments');
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Insights\nkind: { prefix: INS, name: Insights, base: insight }\nviews: []\n' }) })).status).toBe(201);
  expect((await t.json(`/api/v1/workspaces/${ws}/registries`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ prefix: 'ARC', name: 'Architecture' }) })).status).toBe(201);
  const write = async (title: string, decision: string, decidedOn: string): Promise<void> => {
    expect((await t.json('/api/v1/registries/ARC/decisions', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...BASE, title, decision, decidedOn, updatedOn: decidedOn }) })).status).toBe(201);
  };
  await write('The queue offers roles', 'An agent picks up what a role may hold.', '2026-10-01');
  await write('Claims expire', 'A claim follows the queue of ARC-3001.', '2026-10-02');
  await write('Queues are short', 'ARC-3001 keeps its queue short.', '2026-10-03');
  expect((await t.json('/api/v1/decisions/ARC-3001/supersede', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...BASE, title: 'The queue offers delegated work', decision: 'An agent picks up delegated work.', decidedOn: '2026-11-01' }) })).status).toBe(201);
  return { ws };
});

async function seeded() {
  const t = await cited();
  const ada = await t.bearer('ada');
  const { ws } = t.made;
  const record = async (ref: string): Promise<Decision> => (await t.json(`/api/v1/decisions/${ref}`, { headers: ada.headers })).body['decision'] as Decision;
  return { t, ada, ws, record };
}

describe('stale-reference cards', () => {
  test('the hub makes an exact fix itself as a wording fix, files the card as news that ends at once with how to undo it, and never makes it again once a person undoes it', async () => {
    const { t, ada, record } = await seeded();
    const orgId = ada.principal.orgId;
    const before = await record('ARC-3002');
    expect((await runDetectors(t.ctx, orgId, 'event')).raised).toEqual(['ADA-1', 'ADA-2']);
    const after = await record('ARC-3002');
    expect(after.decision).toBe('A claim follows the queue of ARC-3004.');
    expect(after.updatedOn).toBe(before.updatedOn);
    expect((await record('ARC-3003')).decision).toBe('ARC-3004 keeps its queue short.');
    // The revision is the hub's, and says how to put the old words back.
    const rev = (await t.ctx.db.query<{ author_user_id: string | null; message: string }>("select r.author_user_id, r.message from decision_revisions r join decisions d on d.id = r.decision_id where d.number = 3002 order by r.created_at desc limit 1"))[0]!;
    expect(rev.author_user_id).toBeNull();
    expect(rev.message).toContain('To undo it, write ARC-3001 again where it now says ARC-3004.');
    const card = (await findItem(t.ctx, ada.principal, 'ADA-1')).item;
    expect(card.state).toBe('acted');
    expect((await bodyOf(t.ctx, card)).startsWith('Write ARC-3004 where ARC-3002 says ARC-3001, as ARC-3004 decided. The hub made this wording fix itself')).toBe(true);

    // A person undoes it: the hub never makes the same fix again.
    expect((await t.json('/api/v1/decisions/ARC-3002', { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ decision: 'A claim follows the queue of ARC-3001.', minor: true }) })).status).toBe(200);
    expect((await runDetectors(t.ctx, orgId, 'event')).raised).toEqual([]);
    expect((await record('ARC-3002')).decision).toBe('A claim follows the queue of ARC-3001.');
  }, 30_000);

  test('a card left open from before is fixed by the next run and ends; an admin runs the detectors on demand', async () => {
    const { t, ada, record } = await seeded();
    const orgId = ada.principal.orgId;
    const [first] = (await staleRefs(t.ctx.db, orgId)).map(staleFinding);
    const [key] = await raiseFindings(t.ctx, orgId, staleReference, [{ subject: first!.subject, scope: first!.scope, title: first!.title, severity: first!.severity, evidence: first!.evidence, facts: first!.facts }], 'event');
    expect((await findItem(t.ctx, ada.principal, key!)).item.state).toBe('open');
    await runDetectors(t.ctx, orgId, 'event');
    expect((await findItem(t.ctx, ada.principal, key!)).item.state).toBe('acted');
    expect((await record('ARC-3002')).decision).toBe('A claim follows the queue of ARC-3004.');
    // An admin runs the detectors now, as the nightly net runs them.
    const run = await t.json('/api/v1/admin/insights/run', { method: 'POST', headers: ada.headers });
    expect(run.status).toBe(202);
    expect((await t.ctx.db.query<{ payload: { by: string } }>('select payload from all_jobs where id = $1', [run.body['job']]))[0]!.payload.by).toBe('net');
  }, 30_000);
});
