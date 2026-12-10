/** A stale-reference card as a person meets it (VAN-3072): plain words, grouped on the Desk, two acts on its page, and the same facts and acts for an agent as text. */
import { describe, expect, test } from 'bun:test';
import { itemPage, pageModel, testApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { findItem } from '../tracking/access.ts';
import { bodyOf } from '../tracking/read.ts';
import type { Decision } from '../decisions/types.ts';
import { runDetectors } from './run.ts';
import { raiseFindings } from './raise.ts';
import { staleRefs } from './facts.ts';
import { staleFinding, staleReference } from './detectors/stale-reference.ts';
import { KEPT } from './settle.ts';

const BASE = { category: 3, deciders: ['maintainers@example.com'], context: 'Why it was needed.', consequences: 'What follows.', alternatives: [] };

/** ARC-3002 and ARC-3003 cite ARC-3001, which ARC-3004 replaced, in a workspace that serves the team Payments. */
async function seeded() {
  const t = await testApp();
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
  const settle = (key: string, body: unknown) => t.json(`/api/v1/insights/${key}/settle`, { method: 'POST', headers: ada.headers, body: JSON.stringify(body) });
  const record = async (ref: string): Promise<Decision> => (await t.json(`/api/v1/decisions/${ref}`, { headers: ada.headers })).body['decision'] as Decision;
  /** The Inbox's Upkeep tab, as the app reads it: stale links are upkeep (VAN-5044 point 3). */
  const desk = async () => (await pageModel(t, '/inbox?tab=upkeep', ada.headers, 'desk')).view;
  return { t, ada, ws, desk, settle, record };
}

describe('stale-reference cards for a person', () => {
  test('one Desk row per workspace opens them one by one; the page reads in plain words with the two acts; each act ends its card', async () => {
    const { t, ada, ws, desk, settle, record } = await seeded();
    expect((await runDetectors(t.ctx, ada.principal.orgId, 'event')).raised).toEqual(['ADA-1', 'ADA-2']);

    const home = await desk();
    expect(home.desk.rows.find((r) => r.id === 'stale:ADA-1')?.title).toBe('2 records link to things that changed since they were written.');
    expect(JSON.stringify(home)).not.toContain('your turn: dismiss');

    const card = await itemPage(t, `/w/${ws}/work/ADA-1`, ada.headers);
    const body = card.body?.kind === 'insight' ? card.body : undefined;
    expect(JSON.stringify(card)).toContain('ARC-3002 still points to ARC-3001, which ARC-3004 replaced');
    expect(body?.lead?.html).toContain('Point it to <a');
    expect(body?.lead?.html).toContain('or keep it if the mention is history.');
    const acts = body?.acts?.kind === 'stale' ? body.acts : undefined;
    expect([acts?.subject, acts?.next?.href, acts?.next?.at, acts?.next?.of]).toEqual(['ARC-3002 cites ARC-3001', `/w/${ws}/work/ADA-2`, 1, 2]);
    expect(JSON.stringify(card.side.whence)).toContain('Payments, a team');
    const shown = JSON.stringify({ body, side: card.side });
    for (const hidden of ['stale-reference', 'Fingerprint', 'fingerprint', '"edits"', 'Facts', 'vantage_patch', 'Detector']) expect(shown).not.toContain(hidden);

    // An agent reads the same card as text: its facts and both acts, through the verbs it has.
    const bot = await agent(t, ada.headers);
    const text = await bot.call('vantage_read', { addresses: ['ADA-1'] });
    expect(text).toContain('- why: superseded');
    expect(text).toContain('{"edits":[{"address":"ARC-3002","old":"ARC-3001","new":"ARC-3004","all":true}],"minor":true}');
    expect(text).toContain('"item":"ADA-1","move":"dismissed"');

    // Update the link: the one edit, as a wording fix, and the card ends.
    const before = await record('ARC-3002');
    expect((await settle('ADA-1', { update: true })).body['line']).toBe('ARC-3002 updated; ADA-1 ended');
    const after = await record('ARC-3002');
    expect(after.decision).toBe('A claim follows the queue of ARC-3004.');
    expect(after.updatedOn).toBe(before.updatedOn);
    expect((await findItem(t.ctx, ada.principal, 'ADA-1')).item.state).toBe('acted');

    // The one card left shows on its own row, with its acts.
    const one = JSON.stringify(await desk());
    expect(one).not.toContain('old links in records');
    expect(one).toContain('ARC-3003 still points to ARC-3001, which ARC-3004 replaced');
    expect(one).toContain('/api/v1/insights/ADA-2/settle');

    // Keep as is, with no reason: dismissed, and not raised again while the record says the same.
    expect((await settle('ADA-2', { keep: '' })).status).toBe(200);
    const kept = await findItem(t.ctx, ada.principal, 'ADA-2');
    expect(kept.item.state).toBe('dismissed');
    expect((await t.ctx.db.query<{ note: string }>("select data ->> 'note' as note from item_events where item_id = $1 and type = 'moved'", [kept.item.id]))[0]!.note).toBe(KEPT);
    expect((await runDetectors(t.ctx, ada.principal.orgId, 'event')).raised).toEqual([]);
    expect((await settle('ADA-2', { update: true })).status).toBe(409);
    await t.ctx.db.close();
  }, 30_000);

  test('an open card takes the words its detector says now; an admin runs the detectors on demand', async () => {
    const { t, ada } = await seeded();
    const orgId = ada.principal.orgId;
    const [first] = (await staleRefs(t.ctx.db, orgId)).map(staleFinding);
    const [key] = await raiseFindings(t.ctx, orgId, staleReference, [{ subject: first!.subject, scope: first!.scope, title: 'ARC-3002 cites ARC-3001, which ARC-3004 superseded', severity: first!.severity, evidence: first!.evidence, facts: first!.facts }], 'event');
    await runDetectors(t.ctx, orgId, 'event');
    const card = (await findItem(t.ctx, ada.principal, key!)).item;
    expect(card.title).toBe('ARC-3002 still points to ARC-3001, which ARC-3004 replaced');
    expect((await bodyOf(t.ctx, card)).startsWith('Point it to ARC-3004, or keep it if the mention is history.')).toBe(true);
    // An admin runs the detectors now, as the nightly net runs them.
    const run = await t.json('/api/v1/admin/insights/run', { method: 'POST', headers: ada.headers });
    expect(run.status).toBe(202);
    expect((await t.ctx.db.query<{ payload: { by: string } }>('select payload from all_jobs where id = $1', [run.body['job']]))[0]!.payload.by).toBe('net');
    await t.ctx.db.close();
  }, 30_000);
});
