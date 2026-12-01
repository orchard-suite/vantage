/** A writer who may not change an accepted record proposes a revision under its number, and a ruler accepts it in place (VAN-3087). */
import { describe, expect, test } from 'bun:test';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { mine } from '../tracking/mine.ts';
import { recordText } from '../text/record-text.ts';
import { grant, seeded } from './test-kit.ts';
import { ruleDecision } from './rule.ts';
import { setLayerPolicy } from './policy.ts';
import { readDecision } from './read.ts';
import { updateDecision } from './write.ts';
import { patch } from '../text/change.ts';
import { runAction } from '../mcp/item-tools.ts';

const POSITION = { line: 'Only the Shop API writes orders', binding: 'must', binds: ['systems'] };

async function hub() {
  const s = await seeded();
  const person = async (name: string, groups: string[] = []) => {
    const b = await s.t.bearer(name, { groups });
    await grant(s.t, s.ws.id, b.principal.userId, 'author');
    return b;
  };
  const bob = await person('bob');
  const eve = await person('eve');
  const cara = await person('cara', ['leads']);
  await setLayerPolicy(s.t.ctx.db, s.me.principal.orgId, `workspace:${s.ws.id}`, { rulers: ['team:leads'] }, s.me.principal.userId);
  const accepted = async () => {
    const d = await s.create({ status: 'proposed', position: POSITION });
    await updateDecision(s.t.ctx, cara.principal, d.ref, { status: 'accepted' });
    return readDecision(s.t.ctx, cara.principal, d.ref);
  };
  const agentOf = async (who: { principal: Principal }): Promise<Principal> => {
    const a = await createAgent(s.t.ctx.db, { orgId: who.principal.orgId, userId: who.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    return { ...who.principal, agent: { id: a.id, label: 'claude-code on laptop-1' }, surface: 'mcp' };
  };
  const notices = async (userId: string) => s.t.ctx.db.query<{ title: string; body: string }>('select title, body from notifications where user_id = $1', [userId]);
  return { ...s, bob, eve, cara, accepted, agentOf, notices };
}

describe('proposing a revision', () => {
  test('a change the writer may not make alone waits under the same number, and the record in force stays as accepted', async () => {
    const s = await hub();
    const d = await s.accepted();
    const out = await updateDecision(s.t.ctx, s.bob.principal, d.ref, { position: { ...POSITION, checked_by: ['orders/one-writer'] }, decision: 'Only the Shop API writes orders, and the judge checks it.', message: 'The judge now checks the line' });
    expect(out.ref).toBe(d.ref);
    expect(out.status).toBe('accepted');
    expect(out.position?.checked_by).toEqual([]);
    expect(out.decision).toBe(d.decision);
    expect(out.revision?.why).toBe('The judge now checks the line');
    expect(out.revision?.fields).toEqual(['decision', 'position']);
    expect(out.revision?.diff).toContain('+   checked_by:');
    expect(out.revision?.diff).toContain('- Only the Shop API writes orders.');
    expect(out.revision?.stale).toBe(false);
    // It waits on the record's rulers, in their list and as a notice, and its text says so.
    expect(out.waitsOn?.rulers).toEqual(['cara@example.com']);
    const rows = (await mine(s.t.ctx, s.cara.principal)).waiting.records.rows;
    expect(rows.map((r) => r.ref)).toEqual([d.ref]);
    expect(rows[0]!.revision).toEqual({ why: 'The judge now checks the line', fields: ['decision', 'position'] });
    expect((await s.notices(s.cara.principal.userId)).map((n) => n.title)).toEqual([`A revision of ${d.ref} waits on you`]);
    expect(recordText(out)).toContain('why: The judge now checks the line');
  });

  test('it says why, or it is refused with how to propose', async () => {
    const s = await hub();
    const d = await s.accepted();
    await expect(updateDecision(s.t.ctx, s.bob.principal, d.ref, { decision: 'Something else.' })).rejects.toThrow(/send the same write again with a message that says why/);
  });

  test('a change to the rule itself is refused toward a successor', async () => {
    const s = await hub();
    const d = await s.accepted();
    await expect(updateDecision(s.t.ctx, s.bob.principal, d.ref, { position: { ...POSITION, binding: 'should' }, message: 'Soften it' })).rejects.toThrow(/position.binding: that changes the rule itself.*vantage_decision_supersede/);
    await expect(updateDecision(s.t.ctx, s.bob.principal, d.ref, { position: null, message: 'Drop it' })).rejects.toThrow(/takes the position away/);
    // A ruling is never part of a revision: it is refused as before.
    await expect(updateDecision(s.t.ctx, s.bob.principal, d.ref, { status: 'deprecated', message: 'Old' })).rejects.toThrow(/is ruled by/);
  });

  test('one revision waits at a time: its proposer replaces it, another writer is refused', async () => {
    const s = await hub();
    const d = await s.accepted();
    await updateDecision(s.t.ctx, s.bob.principal, d.ref, { decision: 'First.', message: 'One' });
    const again = await updateDecision(s.t.ctx, s.bob.principal, d.ref, { decision: 'Second.', message: 'Two' });
    expect(again.revision?.why).toBe('Two');
    await expect(updateDecision(s.t.ctx, s.eve.principal, d.ref, { decision: 'Third.', message: 'Three' })).rejects.toThrow(/already has a revision waiting, proposed by bob@example.com/);
  });

  test('an agent whose person does not rule proposes, and the revision names the agent', async () => {
    const s = await hub();
    const d = await s.accepted();
    const out = await updateDecision(s.t.ctx, await s.agentOf(s.bob), d.ref, { decision: 'Clearer.', message: 'Say it plainly' });
    expect(out.revision?.via).toBe('claude-code on laptop-1');
    expect(out.decision).toBe(d.decision);
  });
});

describe('ruling on a revision', () => {
  test('a ruler accepts it in place: same number, new revision, and the acceptance names them', async () => {
    const s = await hub();
    const d = await s.accepted();
    await updateDecision(s.t.ctx, s.bob.principal, d.ref, { position: { ...POSITION, checked_by: ['orders/one-writer'] }, message: 'The judge now checks the line' });
    // Someone who does not rule it cannot accept it.
    await expect(ruleDecision(s.t.ctx, s.eve.principal, d.ref, { accept: true })).rejects.toThrow(/is ruled by/);
    const out = await ruleDecision(s.t.ctx, s.cara.principal, d.ref, { accept: true, note: 'Yes' });
    expect(out.ref).toBe(d.ref);
    expect(out.id).toBe(d.id);
    expect(out.status).toBe('accepted');
    expect(out.position?.checked_by).toEqual(['orders/one-writer']);
    expect(out.revision).toBeNull();
    expect(out.supersededBy).toBeNull();
    expect(out.accepted?.by).toBe('cara');
    const history = await s.t.ctx.db.query<{ message: string }>('select message from decision_revisions where decision_id = $1 order by created_at desc, id desc limit 1', [d.id]);
    expect(history[0]!.message).toBe('revision by bob@example.com accepted: Yes (it said: The judge now checks the line)');
    expect((await mine(s.t.ctx, s.cara.principal)).waiting.records.rows).toEqual([]);
  });

  test('a decline changes nothing and keeps the note', async () => {
    const s = await hub();
    const d = await s.accepted();
    await updateDecision(s.t.ctx, s.bob.principal, d.ref, { decision: 'Something else.', message: 'Change it' });
    const out = await ruleDecision(s.t.ctx, s.cara.principal, d.ref, { decline: 'That reverses it; write a successor' });
    expect(out.revision).toBeNull();
    expect(out.decision).toBe(d.decision);
    expect(out.status).toBe('accepted');
    const history = await s.t.ctx.db.query<{ message: string }>('select message from decision_revisions where decision_id = $1 order by created_at desc, id desc limit 1', [d.id]);
    expect(history[0]!.message).toBe('revision by bob@example.com declined: That reverses it; write a successor');
  });

  test('a revision made against an older record is stale and cannot be accepted', async () => {
    const s = await hub();
    const d = await s.accepted();
    await updateDecision(s.t.ctx, s.bob.principal, d.ref, { decision: 'Something else.', message: 'Change it' });
    await updateDecision(s.t.ctx, s.cara.principal, d.ref, { decision: 'The ruler changed it first.' });
    expect((await readDecision(s.t.ctx, s.cara.principal, d.ref)).revision?.stale).toBe(true);
    await expect(ruleDecision(s.t.ctx, s.cara.principal, d.ref, { accept: true })).rejects.toThrow(/changed since bob@example.com proposed this revision/);
  });

  test('through the text verbs: a patch the writer may not make alone answers that it waits, and vantage_item rules on it', async () => {
    const s = await hub();
    const d = await s.accepted();
    const [r] = await patch(s.t.ctx, await s.agentOf(s.bob), [{ address: d.ref, old: 'Only the Shop API writes orders.', new: 'Only the Shop API writes orders, through its one queue.' }], { surface: 'mcp', message: 'Name the queue' });
    expect(r!.status).toBe('saved');
    expect(r!.message).toContain(`proposed a revision of ${d.ref} (decision): you may not change it alone, so it waits on cara@example.com`);
    expect(r!.link).toContain(`/decisions/${d.ref}`);
    expect((await readDecision(s.t.ctx, s.cara.principal, d.ref)).decision).toBe(d.decision);
    await expect(runAction(s.t.ctx, s.cara.principal, { item: d.ref, move: 'declined' })).rejects.toThrow(/says why: note/);
    const ruled = await runAction(s.t.ctx, s.cara.principal, { item: d.ref, accept: true });
    expect(ruled.line).toContain(`${d.ref} accepted; it is accepted`);
    expect((await readDecision(s.t.ctx, s.cara.principal, d.ref)).decision).toBe('Only the Shop API writes orders, through its one queue.');
  });
});
