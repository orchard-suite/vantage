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
    expect(out.revision?.clash).toBeNull();
    // It waits on the record's rulers, in their list and as a notice, and its text says so.
    expect(out.waitsOn?.rulers).toEqual(['cara@example.com']);
    const rows = (await mine(s.t.ctx, s.cara.principal)).waiting.records.rows;
    expect(rows.map((r) => r.ref)).toEqual([d.ref]);
    expect(rows[0]!.revision).toEqual({ why: 'The judge now checks the line', fields: ['decision', 'position'], clash: false });
    expect((await s.notices(s.cara.principal.userId)).map((n) => n.title)).toEqual([`A revision of ${d.ref} waits on you`]);
    expect(recordText(out)).toContain('why: The judge now checks the line');
  });

  test('it says why, or it is refused with how to propose; a change to the rule itself waits as a revision too', async () => {
    const s = await hub();
    const d = await s.accepted();
    await expect(updateDecision(s.t.ctx, s.bob.principal, d.ref, { decision: 'Something else.' })).rejects.toThrow(/send the same write again with a message that says why/);
    // A change to the rule itself is a change in place, short of a 180 (VAN-3087): it waits as a revision.
    expect((await updateDecision(s.t.ctx, s.bob.principal, d.ref, { position: { ...POSITION, binding: 'should' }, message: 'Soften it' })).revision?.fields).toEqual(['position']);
    // A ruling is never part of a revision: it is refused as before.
    await expect(updateDecision(s.t.ctx, s.bob.principal, d.ref, { status: 'deprecated', message: 'Old' })).rejects.toThrow(/and only they rule on it/);
  });

  test('one revision waits at a time: its proposer, or their agent named on it, replaces it; another writer is refused', async () => {
    const s = await hub();
    const d = await s.accepted();
    await updateDecision(s.t.ctx, s.bob.principal, d.ref, { decision: 'First.', message: 'One' });
    const again = await updateDecision(s.t.ctx, s.bob.principal, d.ref, { decision: 'Second.', message: 'Two' });
    expect(again.revision?.why).toBe('Two');
    await expect(updateDecision(s.t.ctx, s.eve.principal, d.ref, { decision: 'Third.', message: 'Three' })).rejects.toThrow(/already has a revision waiting, proposed by bob@example.com/);
    // An agent whose person does not rule proposes, and the revision names the agent.
    const agents = await updateDecision(s.t.ctx, await s.agentOf(s.bob), d.ref, { decision: 'Clearer.', message: 'Say it plainly' });
    expect(agents.revision?.via).toBe('claude-code on laptop-1');
    expect(agents.decision).toBe(d.decision);
  });
});

describe('ruling on a revision', () => {
  test('a ruler accepts it in place: same number, new revision, and the acceptance names them', async () => {
    const s = await hub();
    const d = await s.accepted();
    await updateDecision(s.t.ctx, s.bob.principal, d.ref, { position: { ...POSITION, checked_by: ['orders/one-writer'] }, message: 'The judge now checks the line' });
    // Someone who does not rule it cannot accept it.
    await expect(ruleDecision(s.t.ctx, s.eve.principal, d.ref, { accept: true })).rejects.toThrow(/and only they rule on it/);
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

  test('a record that changed since takes the revision as it reads now; a revision that changed the same lines goes back to its proposer', async () => {
    const s = await hub();
    const d = await s.accepted();
    const last = async () => (await s.t.ctx.db.query<{ message: string }>('select message from decision_revisions where decision_id = $1 order by created_at desc, id desc limit 1', [d.id]))[0]!.message;
    // The ruler changes another part of the record while the revision waits: accepting it keeps both changes.
    await updateDecision(s.t.ctx, s.bob.principal, d.ref, { decision: 'Only the Shop API writes orders, and the judge checks it.', message: 'The judge checks it' });
    await updateDecision(s.t.ctx, s.cara.principal, d.ref, { context: 'Two services wrote orders last year.' });
    const carried = await readDecision(s.t.ctx, s.cara.principal, d.ref);
    expect(carried.revision?.moved).toBe(true);
    expect(carried.revision?.clash).toBeNull();
    expect(carried.revision?.diff).not.toContain('- Two services wrote orders last year.');
    const out = await ruleDecision(s.t.ctx, s.cara.principal, d.ref, { accept: true });
    expect(out.context).toBe('Two services wrote orders last year.');
    expect(out.decision).toBe('Only the Shop API writes orders, and the judge checks it.');
    expect(await last()).toBe('revision by bob@example.com accepted, carried onto the record as it reads now (it said: The judge checks it)');
    // The ruler changes the lines a second revision changes: it waits on its proposer alone, and no ruler accepts it.
    await updateDecision(s.t.ctx, s.bob.principal, d.ref, { decision: 'Only the Shop API writes orders, and two judges check it.', message: 'Two judges' });
    await updateDecision(s.t.ctx, s.cara.principal, d.ref, { decision: 'The ruler changed it first.' });
    const clash = await readDecision(s.t.ctx, s.bob.principal, d.ref);
    expect(clash.revision?.clash).toContain('+ The ruler changed it first.');
    expect(clash.waitsOn?.rulers).toEqual(['bob@example.com']);
    expect((await mine(s.t.ctx, s.cara.principal)).waiting.records.rows).toEqual([]);
    expect((await mine(s.t.ctx, s.bob.principal)).waiting.records.rows.map((r) => r.revision?.clash)).toEqual([true]);
    expect((await s.notices(s.bob.principal.userId)).map((n) => n.title)).toEqual([`Your revision of ${d.ref} needs writing again`]);
    await expect(ruleDecision(s.t.ctx, s.cara.principal, d.ref, { accept: true })).rejects.toThrow(/changed the same lines/);
    // Its proposer, who rules nothing, drops it; the record stays as the ruler left it.
    const dropped = await ruleDecision(s.t.ctx, s.bob.principal, d.ref, { decline: 'The ruler said it better' });
    expect(dropped.revision).toBeNull();
    expect(dropped.decision).toBe('The ruler changed it first.');
    expect(await last()).toBe('revision dropped by its proposer: The ruler said it better');
    // A ruler's decline changes nothing and keeps the note.
    await updateDecision(s.t.ctx, s.bob.principal, d.ref, { decision: 'Something else.', message: 'Change it' });
    const declined = await ruleDecision(s.t.ctx, s.cara.principal, d.ref, { decline: 'That reverses it; write a successor' });
    expect(declined.revision).toBeNull();
    expect(declined.decision).toBe('The ruler changed it first.');
    expect(await last()).toBe('revision by bob@example.com declined: That reverses it; write a successor');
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
