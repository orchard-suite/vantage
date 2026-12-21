/** Who rules a record comes from its ruling policy, and one gate checks every path that rules (VAN-2016). */
import { describe, expect, test } from 'bun:test';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { mine } from '../tracking/mine.ts';
import { grant, seeded } from './test-kit.ts';
import { ruleDecision } from './rule.ts';
import { setLayerPolicy } from './policy.ts';
import { type Policy } from './policy-schema.ts';
import { createDecision, supersedeDecision, updateDecision } from './write.ts';
import { readDecision } from './read.ts';
import { RECORD } from './test-kit.ts';
import { readDesk } from '../desk/read.ts';

async function hub() {
  const s = await seeded();
  const person = async (name: string, groups: string[] = []) => {
    const b = await s.t.bearer(name, { groups });
    await grant(s.t, s.ws.id, b.principal.userId, 'author');
    return b;
  };
  const bob = await person('bob');
  const cara = await person('cara', ['leads']);
  const dan = await person('dan', ['leads']);
  const policy = (x: Policy, layer: `workspace:${string}` | 'estate' = `workspace:${s.ws.id}`) => setLayerPolicy(s.t.ctx.db, s.me.principal.orgId, layer, x, s.me.principal.userId);
  const rule = (ref: string, body: unknown, who: { headers: Record<string, string> }) => s.t.json(`/api/v1/decisions/${ref}/rule`, { method: 'POST', headers: who.headers, body: JSON.stringify(body) });
  const waiting = async (p: Principal) => (await mine(s.t.ctx, p)).waiting.records.rows.map((r) => r.ref);
  const agentOf = async (who: { principal: Principal }): Promise<Principal> => {
    const a = await createAgent(s.t.ctx.db, { orgId: who.principal.orgId, userId: who.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    return { ...who.principal, agent: { id: a.id, label: 'claude-code on laptop-1' }, surface: 'mcp' };
  };
  return { ...s, bob, cara, dan, policy, rule, waiting, agentOf };
}

describe('the gate on a write', () => {
  test('an author who does not rule the record cannot accept it by writing its status, or by naming themselves its owner', async () => {
    const s = await hub();
    await s.policy({ rulers: ['team:leads'] });
    const p = await s.create({ status: 'proposed' });
    const patch = (body: unknown, who = s.bob) => s.t.json(`/api/v1/decisions/${p.ref}`, { method: 'PATCH', headers: who.headers, body: JSON.stringify(body) });
    const refused = await patch({ status: 'accepted' });
    expect(refused.status).toBe(403);
    expect(String(refused.body['error'])).toContain('waits on cara@example.com, dan@example.com, and only they rule on it (the policy at workspace:');
    // A new record born accepted is refused the same way.
    const born = await s.t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers: s.bob.headers, body: JSON.stringify({ ...RECORD, status: 'accepted' }) });
    expect(born.status).toBe(403);
    // A ruler records their own decision by writing it.
    expect((await patch({ status: 'accepted' }, s.cara)).status).toBe(200);
    // Changing what an accepted record decided, or retiring it, is a ruling too.
    expect((await patch({ decision: 'Something else.' })).status).toBe(403);
    expect((await patch({ context: 'More of why.' })).status).toBe(200);
    expect((await patch({ status: 'deprecated' })).status).toBe(403);
  });

  test('with no policy, a proposal waits on the person it names to decide it, never its writer or its owner, and only they send it on', async () => {
    const s = await hub();
    const patch = (ref: string, body: unknown, who: { headers: Record<string, string> }) => s.t.json(`/api/v1/decisions/${ref}`, { method: 'PATCH', headers: who.headers, body: JSON.stringify(body) });
    const p = await s.create({ status: 'proposed', deciders: ['bob'], owner: 'author@example.com' });
    // Its writer, who also owns it, does not rule it while it names someone else to decide it.
    expect(await s.waiting(s.me.principal)).not.toContain(p.ref);
    expect(await s.waiting(s.bob.principal)).toContain(p.ref);
    expect((await patch(p.ref, { status: 'accepted' }, s.cara)).status).toBe(403);
    // Naming yourself the owner, or naming who decides it, is a ruling: only someone who rules it now may move it.
    expect((await patch(p.ref, { owner: 'cara@example.com' }, s.cara)).status).toBe(403);
    expect((await patch(p.ref, { deciders: ['cara@example.com'] }, s.cara)).status).toBe(403);
    // The person it waits on sends it to the one who decides it, and it waits on them alone.
    expect((await patch(p.ref, { deciders: ['cara@example.com'] }, s.bob)).status).toBe(200);
    expect(await s.waiting(s.bob.principal)).not.toContain(p.ref);
    expect((await patch(p.ref, { status: 'accepted' }, s.cara)).status).toBe(200);
    // A record that names nobody to decide it waits on its owner, as before.
    const q = await s.create({ status: 'proposed', owner: 'bob@example.com' });
    expect(await s.waiting(s.bob.principal)).toContain(q.ref);
  });

  test('a batch that waits on one person is one Inbox row, and one act rules each ticked record through its own gate', async () => {
    const s = await hub();
    const batch = 'Criticality per program';
    const a = await s.create({ status: 'proposed', deciders: ['bob'], batch });
    const b = await s.create({ status: 'proposed', deciders: ['bob'], batch });
    const c = await s.create({ status: 'proposed', deciders: ['bob'], batch });
    const elsewhere = await s.create({ status: 'proposed', deciders: ['cara'], batch });
    const desk = (await readDesk(s.t.ctx, s.bob.principal, (x) => x)).desk;
    expect(desk.rows.filter((r) => r.form === 'batch' || r.form === 'record').map((r) => [r.form, r.records])).toEqual([['batch', [a.ref, b.ref, c.ref]]]);
    // One press sends two ticked rows on; a row that waits on someone else is never the reader's to rule.
    const sent = await s.t.json('/api/v1/registries/SHOP/batch/rule', { method: 'POST', headers: s.bob.headers, body: JSON.stringify({ batch, refs: [a.ref, b.ref, elsewhere.ref], send: 'dan@example.com' }) });
    expect(sent.body).toMatchObject({ state: 'done', done: [a.ref, b.ref], refused: [] });
    expect(await s.waiting(s.dan.principal)).toEqual(expect.arrayContaining([a.ref, b.ref]));
    // Accept takes every row that still waits on the reader, each as its own ruling.
    const ruled = await s.t.json('/api/v1/registries/SHOP/batch/rule', { method: 'POST', headers: s.bob.headers, body: JSON.stringify({ batch, accept: true }) });
    expect(ruled.body).toMatchObject({ state: 'done', done: [c.ref] });
    expect((await readDecision(s.t.ctx, s.me.principal, c.ref)).status).toBe('accepted');
    expect((await readDecision(s.t.ctx, s.me.principal, elsewhere.ref)).status).toBe('proposed');
  });

  test('an admin who does not rule writes it ruled for its rulers, and the history says so; never through an agent', async () => {
    const s = await hub();
    await s.policy({ rulers: ['team:leads'] });
    const admin = await s.t.bearer('root', { admin: true });
    const r = await s.t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers: admin.headers, body: JSON.stringify({ ...RECORD, status: 'accepted' }) });
    expect(r.status).toBe(201);
    const id = (r.body['decision'] as { id: string }).id;
    const rev = await s.t.ctx.db.query<{ message: string }>('select message from decision_revisions where decision_id = $1', [id]);
    expect(rev[0]!.message).toBe('created (by an admin, for cara@example.com, dan@example.com)');
    const p = await s.create({ status: 'proposed' });
    await expect(updateDecision(s.t.ctx, await s.agentOf(admin), p.ref, { status: 'accepted' })).rejects.toThrow(/and only they rule on it/);
  });

  test('a successor written accepted supersedes only for a ruler', async () => {
    const s = await hub();
    await s.policy({ rulers: ['team:leads'] });
    const base = await s.create({ status: 'proposed' });
    await updateDecision(s.t.ctx, s.cara.principal, base.ref, { status: 'accepted' });
    await expect(supersedeDecision(s.t.ctx, s.bob.principal, base.ref, { ...RECORD, status: 'accepted', reverses: RECORD.decision })).rejects.toThrow(/and only they rule on it/);
    const { old } = await supersedeDecision(s.t.ctx, s.dan.principal, base.ref, { ...RECORD, status: 'accepted', reverses: RECORD.decision });
    expect(old.status).toBe('superseded');
  });
});

describe('rulers by policy', () => {
  test('a team rules as its members, and the record waits on each of them', async () => {
    const s = await hub();
    await s.policy({ rulers: ['team:leads'] });
    const p = await s.create({ status: 'proposed', deciders: ['bob'] });
    expect(await s.waiting(s.cara.principal)).toEqual([p.ref]);
    expect(await s.waiting(s.bob.principal)).toEqual([]);
    expect((await s.rule(p.ref, { accept: true }, s.bob)).status).toBe(403);
    expect((await s.rule(p.ref, { accept: true }, s.dan)).status).toBe(200);
  });

  test('needs two: each accept is an approval of the revision, an edit clears them, and one decline declines', async () => {
    const s = await hub();
    await s.policy({ rulers: ['team:leads', 'person:bob@example.com'], needs: 2 });
    const p = await s.create({ status: 'proposed' });
    const write = await s.t.json(`/api/v1/decisions/${p.ref}`, { method: 'PATCH', headers: s.bob.headers, body: JSON.stringify({ status: 'accepted' }) });
    expect(String(write.body['error'])).toContain('needs 2 rulers to accept the same revision');
    expect((await s.rule(p.ref, { accept: true }, s.cara)).status).toBe(200);
    expect((await readDecision(s.t.ctx, s.me.principal, p.ref)).status).toBe('proposed');
    // Cara approved this revision; it no longer waits on her, and a second accept from her is refused.
    expect(await s.waiting(s.cara.principal)).toEqual([]);
    expect((await s.rule(p.ref, { accept: true }, s.cara)).status).toBe(409);
    // An edit makes a new revision: Cara's approval stops counting, and it waits on her again.
    await updateDecision(s.t.ctx, s.me.principal, p.ref, { context: 'Sharper.' });
    expect(await s.waiting(s.cara.principal)).toEqual([p.ref]);
    expect((await s.rule(p.ref, { accept: true }, s.dan)).status).toBe(200);
    expect((await readDecision(s.t.ctx, s.me.principal, p.ref)).status).toBe('proposed');
    expect((await s.rule(p.ref, { accept: true }, s.cara)).status).toBe(200);
    expect((await readDecision(s.t.ctx, s.me.principal, p.ref)).status).toBe('accepted');

    const q = await s.create({ status: 'proposed' });
    expect((await s.rule(q.ref, { accept: true }, s.cara)).status).toBe(200);
    expect((await s.rule(q.ref, { decline: 'Not now.' }, s.bob)).status).toBe(200);
    expect((await readDecision(s.t.ctx, s.me.principal, q.ref)).status).toBe('declined');
  });

  test('separate keeps the writer of a proposal out of its ruling', async () => {
    const s = await hub();
    await s.policy({ rulers: ['team:leads'], separate: true });
    const p = (await s.t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers: s.cara.headers, body: JSON.stringify({ ...RECORD, status: 'proposed' }) })).body['decision'] as { ref: string };
    expect(await s.waiting(s.cara.principal)).toEqual([]);
    expect(String((await s.rule(p.ref, { accept: true }, s.cara)).body['error'])).toContain('(separate)');
    expect((await s.rule(p.ref, { accept: true }, s.dan)).status).toBe(200);
  });

  test('a record that sets a line takes the lines policy', async () => {
    const s = await hub();
    await s.policy({ rulers: ['team:leads'], lines: { rulers: ['person:bob@example.com'] } });
    const line = await s.create({ status: 'proposed', position: { line: 'Orders go through the Shop API.', binding: 'must', binds: ['people'] } });
    const plain = await s.create({ status: 'proposed' });
    expect(await s.waiting(s.bob.principal)).toEqual([line.ref]);
    expect(await s.waiting(s.cara.principal)).toEqual([plain.ref]);
  });

  test('a locked layer holds for every layer under it', async () => {
    const s = await hub();
    await s.policy({ rulers: ['person:bob@example.com'], locked: true }, 'estate');
    await s.policy({ rulers: ['team:leads'] });
    const p = await s.create({ status: 'proposed' });
    expect(await s.waiting(s.bob.principal)).toEqual([p.ref]);
    expect(await s.waiting(s.cara.principal)).toEqual([]);
  });

  test('a deputy rules for a ruler until their date, and the history says so', async () => {
    const s = await hub();
    await s.policy({ rulers: ['person:bob@example.com'] });
    const p = await s.create({ status: 'proposed' });
    await s.t.ctx.db.query("insert into deputies (org_id, user_id, deputy_id, until) values ($1, $2, $3, current_date + 3)", [s.me.principal.orgId, s.bob.principal.userId, s.cara.principal.userId]);
    expect(await s.waiting(s.cara.principal)).toEqual([p.ref]);
    expect((await s.rule(p.ref, { accept: true }, s.cara)).status).toBe(200);
    const rev = await s.t.ctx.db.query<{ message: string }>('select message from decision_revisions where decision_id = $1 order by created_at desc limit 1', [p.id]);
    expect(rev[0]!.message).toContain('(by a deputy, for bob@example.com)');
    await s.t.ctx.db.query('update deputies set until = current_date - 1');
    const q = await s.create({ status: 'proposed' });
    expect(await s.waiting(s.cara.principal)).not.toContain(q.ref);
  });

  test('a proposal that waits past its escalation also waits on the layer above', async () => {
    const s = await hub();
    await s.policy({ rulers: ['person:dan@example.com'] }, 'estate');
    await s.policy({ rulers: ['person:bob@example.com'], escalate_days: 5 });
    const p = await s.create({ status: 'proposed' });
    expect(await s.waiting(s.dan.principal)).toEqual([]);
    await s.t.ctx.db.query("update decision_revisions set created_at = now() - interval '6 days' where decision_id = $1", [p.id]);
    expect(await s.waiting(s.dan.principal)).toEqual([p.ref]);
    expect(await s.waiting(s.bob.principal)).toEqual([p.ref]);
  });
});

describe('agents', () => {
  test('the rule act is open to an agent only where the policy says agents: true; writing its person\'s decision is open wherever they rule', async () => {
    const s = await hub();
    await s.policy({ rulers: ['person:bob@example.com'] });
    const p = await s.create({ status: 'proposed' });
    const agent = await s.agentOf(s.bob);
    await expect(ruleDecision(s.t.ctx, agent, p.ref, { accept: true })).rejects.toThrow(/agents: true/);
    await s.policy({ rulers: ['person:bob@example.com'], agents: true });
    expect((await ruleDecision(s.t.ctx, agent, p.ref, { accept: true })).status).toBe('accepted');
    // A record an agent wrote binds only with its person's words (VAN-0015): the agent that rules sends them as its note, and they stay on the record.
    const written = await createDecision(s.t.ctx, agent, 'SHOP', { ...RECORD, title: 'Refunds are kept', status: 'proposed', decision: 'Keep refunds.' });
    await expect(ruleDecision(s.t.ctx, agent, written.ref, { accept: true })).rejects.toThrow(/rule it with note: what your person said/);
    expect((await ruleDecision(s.t.ctx, agent, written.ref, { accept: true, note: 'yes, keep the refunds' })).said).toEqual(['yes, keep the refunds']);
    // Recording the person's own decision by a write stays open to their agent in a session.
    await s.policy({ rulers: ['person:bob@example.com'] });
    const q = await s.create({ status: 'proposed' });
    expect((await updateDecision(s.t.ctx, agent, q.ref, { status: 'accepted' })).status).toBe('accepted');
    // An agent never rules for someone who does not rule.
    const r = await s.create({ status: 'proposed' });
    await expect(updateDecision(s.t.ctx, await s.agentOf(s.cara), r.ref, { status: 'accepted' })).rejects.toThrow(/waits on bob@example.com, and only they rule on it/);
  });

  test('in a background run under a standing delegation an agent rules only with agents: true and rule in its policy; in a session it records its person\'s decision', async () => {
    const s = await hub();
    await s.t.ctx.db.query("insert into scopes (org_id, id, name, kind, facets, profile, origin) values ($1, 'shop', 'Shop', 'program', '{}', '{}', 'hub')", [s.me.principal.orgId]);
    await s.t.ctx.db.query("update workspaces set scope = 'shop' where id = $1", [s.ws.id]);
    await s.policy({ rulers: ['person:bob@example.com'], agents: true });
    const session = await s.agentOf(s.bob);
    const agent: Principal = { ...session, background: { kind: 'delegation', ref: '1' } };
    const grantWith = async (policy: string[]) =>
      s.t.ctx.db.query(
        `insert into standing_delegations (id, org_id, number, agent_id, agent_user, granted_by, scope, policy, quiet_days, ends, granted_at, position)
         values ($1, $2, $3, $4, $5, $5, 'shop', $6, 30, current_date + 10, now(), $7)`,
        [`sd-${policy.join('-')}`, s.me.principal.orgId, policy.length, agent.agent!.id, s.bob.principal.userId, JSON.stringify(policy), policy.length],
      );
    await grantWith(['file']);
    const p = await s.create({ status: 'proposed' });
    await expect(updateDecision(s.t.ctx, agent, p.ref, { status: 'accepted' })).rejects.toThrow(/delegation lists rule/);
    // The same agent in a session its person started writes the person's decision accepted (VAN-2020).
    const own = await s.create({ status: 'proposed' });
    expect((await updateDecision(s.t.ctx, session, own.ref, { status: 'accepted' })).status).toBe('accepted');
    await s.t.ctx.db.query('update standing_delegations set policy = $1', [JSON.stringify(['file', 'rule'])]);
    expect((await ruleDecision(s.t.ctx, agent, p.ref, { accept: true })).status).toBe('accepted');
  });
});
