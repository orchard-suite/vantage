/** A stale-reference card (VAN-3072): the hub makes an exact fix itself and the card is news (VAN-3195). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { findItem } from '../tracking/access.ts';
import { bodyOf } from '../tracking/read.ts';
import type { Decision } from '../decisions/types.ts';
import type { ModelProvider } from '../revise/provider.ts';
import { runDetectors } from './run.ts';
import { raiseFindings } from './raise.ts';
import { staleRefs } from './facts.ts';
import { staleFinding, staleReference } from './detectors/stale-reference.ts';
import { mine } from '../tracking/mine.ts';
import { roomFor, spotsOf } from '../decisions/hub-reading.ts';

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
  expect((await t.json('/api/v1/decisions/ARC-3001/supersede', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...BASE, title: 'The queue offers delegated work', decision: 'An agent picks up delegated work.', reverses: 'An agent picks up what a role may hold.', decidedOn: '2026-11-01' }) })).status).toBe(201);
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

  test('a card left open from before is the hub\'s turn and never on its owner\'s Inbox, is fixed by the next run and ends; an admin runs the detectors on demand', async () => {
    const { t, ada, record } = await seeded();
    const orgId = ada.principal.orgId;
    const [first] = (await staleRefs(t.ctx.db, orgId)).map(staleFinding);
    const [key] = await raiseFindings(t.ctx, orgId, staleReference, [{ subject: first!.subject, scope: first!.scope, title: first!.title, severity: first!.severity, evidence: first!.evidence, facts: first!.facts }], 'event');
    expect((await findItem(t.ctx, ada.principal, key!)).item.state).toBe('open');
    expect((await mine(t.ctx, ada.principal)).waiting.insights).toEqual([]);
    await runDetectors(t.ctx, orgId, 'event');
    expect((await findItem(t.ctx, ada.principal, key!)).item.state).toBe('acted');
    expect((await record('ARC-3002')).decision).toBe('A claim follows the queue of ARC-3004.');
    // An admin runs the detectors now, as the nightly net runs them.
    const run = await t.json('/api/v1/admin/insights/run', { method: 'POST', headers: ada.headers });
    expect(run.status).toBe(202);
    expect((await t.ctx.db.query<{ payload: { by: string } }>('select payload from all_jobs where id = $1', [run.body['job']]))[0]!.payload.by).toBe('net');
  }, 30_000);

  test("a retired word of prose never reaches a person: the nightly run rewrites the use that means the retired idea and no quoted word, keeps the use that means something else, takes no rewrite that changes more than the name or that a second read fails, never rewords a Decision its person is quoted for, and reads no use twice", async () => {
    const { t, ada, record } = await seeded();
    const orgId = ada.principal.orgId;
    const post = async (title: string, decision: string, more: object = {}): Promise<void> => {
      expect((await t.json('/api/v1/registries/ARC/decisions', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...BASE, title, decision, decidedOn: '2026-11-05', updatedOn: '2026-11-05', ...more }) })).status).toBe(201);
    };
    await post('Orders wait', 'An order waits on the Shelf until it ships. A buyer once said "the Shelf is slow".');
    await post('Stock sits high', 'Tins go on a Shelf Brothers rack in the stock room.');
    await post('The Shelf is the Rack', 'The page is the Rack.', { retires: [{ name: 'Shelf', use: 'Rack' }] });
    const stale = (await staleRefs(t.ctx.db, orgId)).map(staleFinding).filter((f) => f.read);
    expect(stale.map((f) => f.subject)).toEqual(['ARC-3005 says Shelf', 'ARC-3006 says Shelf']);
    const keep = { paragraphs: [{ n: 1, verdict: 'keep', why: 'It names a maker of racks, not the page' }] };
    let answer: (prompt: string) => unknown = (prompt) => (prompt.includes('Tins') ? keep : { paragraphs: [{ n: 1, verdict: 'rewrite', text: 'Orders ship from the Rack when the Rack is ready, said nobody.', why: 'It means the page.' }] });
    let calls = 0;
    // The second read gets each rewrite as it was and as it is now.
    let check: () => unknown = () => ({ paragraphs: [{ n: 1, pass: true, why: 'It reads right.' }] });
    const ai: ModelProvider = { defaultModel: 'claude-test', models: async () => ['claude-test'], ask: async (r) => ({ input: (calls++, r.prompt.includes('<before>') ? check() : answer(r.prompt)), usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } }) };
    const ctx = { ...t.ctx, ai };
    // After an event it waits for the nightly read, unfiled; a rewrite that changes more than the name is not taken, and still nobody is asked.
    expect(await raiseFindings(ctx, orgId, staleReference, stale, 'event')).toEqual([]);
    const [kept, ...none] = await raiseFindings(ctx, orgId, staleReference, stale, 'net');
    expect(none).toEqual([]);
    expect((await record('ARC-3005')).decision).toContain('waits on the Shelf');
    // A use that means something else is kept: the record stays as it was, and the card is news that ended.
    expect((await record('ARC-3006')).decision).toBe('Tins go on a Shelf Brothers rack in the stock room.');
    expect((await findItem(t.ctx, ada.principal, kept!)).item.state).toBe('acted');
    expect(await bodyOf(t.ctx, (await findItem(t.ctx, ada.principal, kept!)).item)).toContain('The hub read where ARC-3006 says "Shelf" and kept it: It names a maker of racks, not the page.');
    answer = (prompt) => {
      expect(prompt).toContain('<retired name="Shelf" say="Rack" by="ARC-3007">');
      expect(prompt).not.toContain('Tins');
      return { paragraphs: [{ n: 1, verdict: 'rewrite', text: 'An order waits on the Rack until it ships. A buyer once said "the Shelf is slow".', why: 'It means the page.' }] };
    };
    const [key] = await raiseFindings(ctx, orgId, staleReference, stale, 'net');
    expect((await record('ARC-3005')).decision).toBe('An order waits on the Rack until it ships. A buyer once said "the Shelf is slow".');
    const card = (await findItem(t.ctx, ada.principal, key!)).item;
    expect(card.state).toBe('acted');
    expect(await bodyOf(t.ctx, card)).toContain('ARC-3005 now says Rack where it said "Shelf", in 1 paragraph, as ARC-3007 decided.');
    expect((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from notifications where kind = 'insight'"))[0]!.n).toBe(0);
    // What is left sits in a person's quoted words: the hub keeps it by its own rule, with no model call, and never reads it again.
    const left = (await staleRefs(t.ctx.db, orgId)).map(staleFinding).filter((f) => f.read);
    calls = 0;
    expect(await raiseFindings(ctx, orgId, staleReference, left, 'net')).toEqual([]);
    expect(calls).toBe(0);
    // A rewrite the second read fails stays as it was, and a Decision its person is quoted for is kept with no model call: both end as news.
    await post('Returns wait', 'A return waits by the Shelf door.');
    await post('The till stays', 'The till is by the Shelf.', { said: ['The till is by the Shelf.'] });
    const more = (await staleRefs(t.ctx.db, orgId)).map(staleFinding).filter((f) => f.read && /^ARC-300[89] /.test(f.subject));
    answer = () => ({ paragraphs: [{ n: 1, verdict: 'rewrite', text: 'A return waits by the Rack door.', why: 'It means the page.' }] });
    check = () => ({ paragraphs: [{ n: 1, pass: false, why: 'It names an old door, which tells history' }] });
    const ended = await raiseFindings(ctx, orgId, staleReference, more, 'net');
    expect(ended.length).toBe(2);
    expect(calls).toBe(2);
    expect((await record('ARC-3008')).decision).toBe('A return waits by the Shelf door.');
    expect((await record('ARC-3009')).decision).toBe('The till is by the Shelf.');
    expect(await bodyOf(t.ctx, (await findItem(t.ctx, ada.principal, ended[0]!)).item)).toContain('kept it: It names an old door, which tells history.');
  }, 30_000);

  test('a long list with no blank line is read one item at a time, with room for the answer to write each out, and a fenced block is never read', () => {
    const item = (n: number, word: string): string => `${n}. **Step ${n}.** The buyer opens the ${word} and waits. `.padEnd(900, 'x');
    const list = [item(1, 'Shelf'), item(2, 'till'), '   - under it, the Shelf again', item(3, 'till')].join('\n');
    const context = `${list}\n\n\`\`\`\nrun Shelf\n\nagain Shelf\n\`\`\``;
    const spots = spotsOf({ title: 'Orders', context, decision: '', design: '', consequences: '', said: [] }, 'Shelf');
    expect(spots.map((s) => s.text.slice(0, 12))).toEqual(['1. **Step 1.', '- under it, ']);
    // 18,000 characters is some 4,500 tokens: an answer with less room is cut off, and the fix never lands.
    expect(roomFor(1, 18_000)).toBeGreaterThan(4_500);
  });
});
