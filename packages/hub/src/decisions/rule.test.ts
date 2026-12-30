/** A proposed record waits on its decision makers on their Desk, and one of them accepts or declines it in one act (VAN-3069). */
import { describe, expect, test } from 'bun:test';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { mine } from '../tracking/mine.ts';
import { ASK, RECORD, grant, seeded } from './test-kit.ts';
import { createDecision, updateDecision } from './write.ts';
import { ruleDecision } from './rule.ts';
import { createConversation } from '../sprout/store.ts';
import type { Decision } from './types.ts';
import { SEEN_HEADER } from '../web/app-paths.ts';
import { feedBound } from '../tracking/feed.ts';

async function hub() {
  const s = await seeded();
  const bob = await s.t.bearer('bob');
  await s.t.ctx.db.query("update users set display_name = 'Bob Example' where id = $1", [bob.principal.userId]);
  await grant(s.t, s.ws.id, bob.principal.userId, 'viewer');
  const base = await s.create();
  return { ...s, bob, base };
}

const waitingRefs = async (s: Awaited<ReturnType<typeof hub>>, p: Principal): Promise<string[]> => (await mine(s.t.ctx, p)).waiting.records.rows.map((r) => r.ref);

describe('proposed records in the Inbox', () => {
  test('wait on each decision maker who is a person on the hub, matched by name or email; else on the space owner', async () => {
    const s = await hub();
    const proposed = await s.create({ status: 'proposed', deciders: ['bob example'] });
    expect(await waitingRefs(s, s.bob.principal)).toEqual([proposed.ref]);
    // A decision maker matched, so the workspace's owner is not asked.
    expect(await waitingRefs(s, s.me.principal)).toEqual([]);
    // Agents and the CLI read the same rows over HTTP.
    const r = await s.t.json('/api/v1/items?list=mine', { headers: s.bob.headers });
    expect(((r.body['waiting'] as { records: { rows: { ref: string }[] } }).records.rows).map((x) => x.ref)).toEqual([proposed.ref]);
    // By email too.
    const byEmail = await s.create({ status: 'proposed', deciders: ['BOB@example.com'] });
    expect(await waitingRefs(s, s.bob.principal)).toEqual([byEmail.ref, proposed.ref]);
    // With no decision maker on the hub, it waits on the space owner.
    const nobody = await s.create({ status: 'proposed', deciders: ['nobody@example.com'] });
    expect(await waitingRefs(s, s.me.principal)).toEqual([nobody.ref]);
  });

  test('a decision maker declines with a note or accepts, and the record leaves the list; an agent and anyone else are refused', async () => {
    const s = await hub();
    const one = await s.create({ status: 'proposed', deciders: ['Bob Example'] });
    const two = await s.create({ status: 'proposed', deciders: ['Bob Example'] });
    const rule = (ref: string, body: unknown, headers = s.bob.headers) => s.t.json(`/api/v1/decisions/${ref}/rule`, { method: 'POST', headers, body: JSON.stringify(body) });

    expect((await rule(one.ref, { accept: true }, s.me.headers)).status).toBe(403);
    const laptop = await createAgent(s.t.ctx.db, { orgId: s.bob.principal.orgId, userId: s.bob.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const agent: Principal = { ...s.bob.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp' };
    await expect(ruleDecision(s.t.ctx, agent, one.ref, { accept: true })).rejects.toThrow(/stays with people/);
    expect((await rule(one.ref, { decline: '' })).status).toBe(400);

    const declined = await rule(one.ref, { decline: 'The old rule still holds.' });
    expect(declined.status).toBe(200);
    expect((declined.body['decision'] as Decision).status).toBe('declined');
    const history = (await s.t.json(`/api/v1/decisions/${one.ref}/history`, { headers: s.bob.headers })).body['revisions'] as { message: string }[];
    expect(history[0]!.message).toBe('declined: The old rule still holds.');
    expect(await waitingRefs(s, s.bob.principal)).toEqual([two.ref]);
    expect((await rule(one.ref, { accept: true })).status).toBe(409);

    expect(((await rule(two.ref, { accept: true })).body['decision'] as Decision).status).toBe('accepted');
    expect(await waitingRefs(s, s.bob.principal)).toEqual([]);
  });

  test('a record proposed from a Sprout chat, on the shared host or on a machine, tells that chat how it was ruled, with the reason', async () => {
    const s = await hub();
    const { db } = s.t.ctx;
    const me = s.me.principal;
    const chat = async (host: string) => (await createConversation(db, me, 'm', host)).id;
    const [shared, machine] = [await chat('shared'), await chat('box-1')];
    await db.query("insert into sprout_hosted (conversation_id, session) values ($1, 'ses_1') on conflict (conversation_id) do update set session = 'ses_1'", [machine]);
    await db.query(`insert into runs (org_id, id, user_id, started_at, last_at, seat) values ($1, 'run-1', $2, now(), now(), '{"session":"ses_1"}')`, [me.orgId, me.userId]);
    const laptop = await createAgent(db, { orgId: me.orgId, userId: me.userId, name: 'runner', client: 'runner', host: 'box-1' });
    const proposes = (as: Partial<Principal>) => createDecision(s.t.ctx, { ...me, surface: 'mcp', agent: { id: laptop.id, label: 'runner on box-1' }, ...as }, 'SHOP', { ...RECORD, deciders: ['Bob Example'], status: 'proposed' });
    const one = await proposes({ conversation: shared });
    const two = await proposes({ run: 'run-1' });
    const heard = async (id: string) => (await db.query<{ text: string }>('select text from sprout_queue where conversation_id = $1', [id])).map((r) => r.text);
    await ruleDecision(s.t.ctx, s.bob.principal, one.ref, { decline: 'The old rule still holds.' });
    expect(await heard(shared)).toEqual([`Vantage: ${one.ref} (${one.title}), which you proposed, was ruled: it is declined now. The ruling's note: The old rule still holds.\nGo on where you stopped.`]);
    expect(await heard(machine)).toEqual([]);
    await ruleDecision(s.t.ctx, s.bob.principal, two.ref, { accept: true });
    expect(await heard(machine)).toHaveLength(1);
    expect(await heard(shared)).toHaveLength(1);
  });

  test('a ruling pressed on a page read before the record was rewritten is not sent, and one read since is', async () => {
    const s = await hub();
    const one = await s.create({ status: 'proposed', deciders: ['Bob Example'] });
    const rule = (seen: number) => s.t.json(`/api/v1/decisions/${one.ref}/rule`, { method: 'POST', headers: { ...s.bob.headers, [SEEN_HEADER]: String(seen) }, body: JSON.stringify({ accept: true }) });
    const seen = await feedBound(s.t.ctx.db);
    await updateDecision(s.t.ctx, s.me.principal, one.ref, { decision: 'Three services write orders.' });
    const old = await rule(seen);
    expect([old.status, old.body['details']]).toEqual([409, { say: 'This decision changed since you opened this page, so your ruling was not sent.', moved: true }]);
    expect((await rule(await feedBound(s.t.ctx.db))).status).toBe(200);
  });

  test('a choice of its ask rules it: the deciding one accepts and keeps the question and answer as said, another declines with it as the reason; an agent may not propose without an ask, or ask in words that stop its person', async () => {
    const s = await hub();
    const one = await s.create({ status: 'proposed', deciders: ['Bob Example'] });
    const two = await s.create({ status: 'proposed', deciders: ['Bob Example'] });
    const bare = await s.create({ status: 'proposed', deciders: ['Bob Example'], ask: undefined });
    const rule = (ref: string, body: unknown) => s.t.json(`/api/v1/decisions/${ref}/rule`, { method: 'POST', headers: s.bob.headers, body: JSON.stringify(body) });
    expect((await rule(one.ref, { option: 'Maybe later' })).status).toBe(400);
    const yes = (await rule(one.ref, { option: 'yes, one writer', text: 'Do it.', question: null })).body['decision'] as Decision;
    expect(yes.status).toBe('accepted');
    expect(yes.said.at(-1)).toBe(`Asked: ${ASK.question} Answered: Yes, one writer. Do it.`);
    const no = (await rule(two.ref, { option: 'No, keep both' })).body['decision'] as Decision;
    expect(no.status).toBe('declined');
    const history = (await s.t.json(`/api/v1/decisions/${two.ref}/history`, { headers: s.bob.headers })).body['revisions'] as { message: string }[];
    expect(history[0]!.message).toBe('declined: Answered: No, keep both: Nothing moves; the two writers can drift again.');
    expect((await rule(bare.ref, { option: 'Yes, one writer' })).status).toBe(400);
    const laptop = await createAgent(s.t.ctx.db, { orgId: s.me.principal.orgId, userId: s.me.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-2' });
    const agent: Principal = { ...s.me.principal, agent: { id: laptop.id, label: 'claude-code on laptop-2' }, surface: 'mcp' };
    await expect(createDecision(s.t.ctx, agent, 'SHOP', { ...RECORD, ask: undefined, status: 'proposed' })).rejects.toThrow(/send what it asks them/);
    await expect(createDecision(s.t.ctx, agent, 'SHOP', { ...RECORD, ask: { ...ASK, question: 'Should SHOP-2001 own `orders.write`?' }, status: 'proposed' })).rejects.toThrow(/in its question, it names SHOP-2001 by key/);
  });

  test('a proposed successor supersedes only when accepted; a declined one leaves the old record standing', async () => {
    const s = await hub();
    const supersede = async (title: string) => {
      const r = await s.t.json(`/api/v1/decisions/${s.base.ref}/supersede`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ ...RECORD_OF(s.base), title, status: 'proposed', deciders: ['Bob Example'] }) });
      expect(r.status).toBe(201);
      return r.body as { old: Decision; new: Decision };
    };
    const a = await supersede('A pivot nobody wants');
    expect(a.old.status).toBe('accepted');
    expect((await mine(s.t.ctx, s.bob.principal)).waiting.records.rows[0]!.supersedes).toBe(s.base.ref);
    const rule = (ref: string, body: unknown) => s.t.json(`/api/v1/decisions/${ref}/rule`, { method: 'POST', headers: s.bob.headers, body: JSON.stringify(body) });
    expect((await rule(a.new.ref, { decline: 'Not now.' })).status).toBe(200);
    const read = async (ref: string) => (await s.t.json(`/api/v1/decisions/${ref}`, { headers: s.me.headers })).body['decision'] as Decision;
    expect((await read(s.base.ref)).status).toBe('accepted');

    const b = await supersede('The pivot we take');
    expect((await rule(b.new.ref, { accept: true })).status).toBe(200);
    const old = await read(s.base.ref);
    expect(old.status).toBe('superseded');
    expect(old.supersededBy?.ref).toBe(b.new.ref);
  });
});

const RECORD_OF = (d: Decision) => ({ ask: ASK, deciders: d.deciders, decidedOn: d.decidedOn, context: d.context, decision: d.decision, reverses: d.decision, consequences: d.consequences, alternatives: d.alternatives });
