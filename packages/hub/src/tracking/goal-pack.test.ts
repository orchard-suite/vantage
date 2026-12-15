/** A checkpoint kept on a goal and a person's pack (VAN-3161): who keeps a round and how, what the goal's log holds, the pack in text, who reads it, and that none of it reaches the catalog. */
import { describe, expect, test } from 'bun:test';
import { world, type TestApp } from '../testing.ts';
import { HttpError } from '../http.ts';
import type { Principal } from '../auth/principal.ts';
import { hubRowsOf } from '../catalog/hub-rows.ts';
import { read as readText } from '../text/read.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { findItem } from './access.ts';
import { keepCheckpoint } from './checkpoint.ts';
import { setConfidence } from './confidence.ts';
import { packOf } from './goal-pack.ts';
import { measure } from './measure.ts';
import { changes } from './read.ts';
import { logOf, rebuild } from './store.ts';
import { put } from './write.ts';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

type T = TestApp;

async function kind(t: T, headers: Record<string, string>, slug: string, yaml: string): Promise<void> {
  expect((await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
}

const CHECKPOINTS = `[
  { id: mid-year, name: Mid-year review, due: { month: 6 }, system: the review system,
    goal: [ { id: status, name: Status, reads: percent, map: [ { from: 100, says: Completed }, { from: 0, says: In Progress } ] }, { id: comment, name: Comment, drafted: true, ask: 'What you did, and what it changed.', max: 200 } ],
    person: [ { id: overall, name: Overall percent, reads: percent }, { id: story, name: Narrative, drafted: true } ] },
  { id: check-in, name: Weekly check-in, every: week, goal: [ { id: confidence, name: Confidence, reads: confidence } ] } ]`;

/** Ada keeps a department goal in a team workspace and one of her own; Bob is her manager; Cy writes in the team workspace and is not. */
const goals = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  await t.bearer('cy');
  const mine = (await workspaceAt(t.ctx, ada.principal, '~', 'author')).slug;
  const team = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Checkout Team' }) })).body as { slug: string }).slug;
  await kind(t, ada.headers, team, `title: Department goals\nkind: { prefix: DEPT, name: Department goals, base: goal, goals: { checkpoints: ${CHECKPOINTS.replace(/\n\s*/g, ' ')} } }\nviews: []\n`);
  await kind(t, ada.headers, mine, 'title: My goals\nkind: { prefix: PER, name: My goals, base: goal }\nviews: []\n');
  expect((await t.json(`/api/v1/workspaces/${team}/members`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'cy@example.com', role: 'author' }] }) })).status).toBe(200);
  await t.ctx.db.query('insert into person_managers (org_id, user_id, manager_id) values ($1, $2, $3)', [ada.principal.orgId, ada.principal.userId, bob.principal.userId]);
  const a = ada.principal;
  await put(t.ctx, a, { kind: 'DEPT', title: 'Ship faster', owner: 'me', labels: { year: 2027, weight: 60, baseline: 0, target: 100 } }, 'd1');
  await put(t.ctx, a, { kind: 'PER', title: 'Learn Go', owner: 'me', labels: { year: 2027, weight: 40, baseline: 0, target: 10 } }, 'p1');
  await measure(t.ctx, a, 'DEPT-1', { value: 100, note: 'Every service ships daily.' }, 'm1');
  await measure(t.ctx, a, 'ADA-1', { value: 5, note: 'Half the course.' }, 'm2');
  // Each reaches the hub again, so it sees who manages whom and who joined the team.
  return { ada, a, bob: (await t.bearer('bob')).principal, cy: (await t.bearer('cy')).principal, mine, team };
});

async function seeded() {
  const t = await goals();
  return { t, ...t.made };
}

const OWN = 'Shipping went from weekly to daily.';

describe("a goal keeps a round of a checkpoint (VAN-3161)", () => {
  test("the owner writes a drafted field and sends the round; an agent they asked writes for them; a job's draft never takes the place of their words", async () => {
    const { t, a } = await seeded();
    const agent: Principal = { ...a, agent: { id: 'ag1', label: 'vantage on laptop-1' } };
    const job: Principal = { ...a, background: { kind: 'routine', ref: 'r1' } };
    // A job drafts first; the owner then writes the field, and the next draft leaves it.
    expect((await keepCheckpoint(t.ctx, job, 'DEPT-1', { checkpoint: 'mid-year', fields: { comment: 'A draft from the notes.' } }, 'k1')).line).toBe('DEPT-1 drafted Mid-year review for 2027: comment');
    expect((await keepCheckpoint(t.ctx, a, 'DEPT-1', { checkpoint: 'mid-year', fields: { comment: OWN } }, 'k2')).line).toBe('DEPT-1 kept Mid-year review for 2027: comment');
    const again = await keepCheckpoint(t.ctx, job, 'DEPT-1', { checkpoint: 'mid-year', fields: { comment: 'A newer draft.' } }, 'k3');
    expect([again.status, again.line]).toEqual(['unchanged', 'unchanged: DEPT-1 Mid-year review for 2027: comment stands as its owner wrote it']);
    expect((await keepCheckpoint(t.ctx, a, 'DEPT-1', { checkpoint: 'mid-year', fields: { comment: OWN } }, 'k4')).status).toBe('unchanged');
    // An agent the owner asked writes as them; only the owner marks the round sent.
    expect((await keepCheckpoint(t.ctx, agent, 'ADA-1', { checkpoint: 'mid-year', fields: { comment: 'Halfway through the course.' } }, 'k5')).line).toBe('ADA-1 kept Mid-year review for 2027: comment');
    for (const p of [agent, job]) {
      const e = await refusal(keepCheckpoint(t.ctx, p, 'DEPT-1', { checkpoint: 'mid-year', sent: true }, `s-${p.agent ? 'agent' : 'job'}`));
      expect([e.status, e.message]).toEqual([403, "only DEPT-1's owner marks Mid-year review sent, by their own hand: sending it on is theirs to do"]);
    }
    expect((await keepCheckpoint(t.ctx, a, 'DEPT-1', { checkpoint: 'mid-year', sent: true }, 'k6')).line).toBe('DEPT-1 sent Mid-year review for 2027');
    expect((await keepCheckpoint(t.ctx, a, 'DEPT-1', { checkpoint: 'mid-year', sent: true }, 'k7')).line).toBe('unchanged: DEPT-1 Mid-year review for 2027: it is sent already, and nothing changed since');
    // The log keeps each one, the sent one with every field as it stood, and the goal's state is what it was.
    const f = await findItem(t.ctx, a, 'DEPT-1');
    const kept = (await logOf(t.ctx.db, f.item.id)).map((e) => e.data).filter((d) => d.type === 'checkpoint');
    const base = { type: 'checkpoint' as const, userId: a.userId, checkpoint: 'mid-year', occurrence: '2027' };
    expect(kept).toEqual([
      { ...base, fields: { comment: 'A draft from the notes.' }, draft: true },
      { ...base, fields: { comment: OWN } },
      { ...base, fields: { status: 'Completed', comment: OWN }, sent: true },
    ]);
    const { folded, stored } = await rebuild(t.ctx.db, f.item.id);
    expect(folded?.labels).toEqual(stored!.labels);
    expect(folded?.state).toBe(stored!.state);
  });

  test('a computed field is never written, and a field, a checkpoint, or a round it does not have is refused by name', async () => {
    const { t, a } = await seeded();
    const say = async (input: Parameters<typeof keepCheckpoint>[3], ref = 'DEPT-1'): Promise<string> => (await refusal(keepCheckpoint(t.ctx, a, ref, input, undefined))).message;
    expect(await say({ checkpoint: 'mid-year', fields: { status: 'Completed' } })).toBe("Status reads the goal's percent and is never written; change the goal and it follows");
    expect(await say({ checkpoint: 'mid-year', fields: { learned: 'A lot.' } })).toBe('Mid-year review has no field learned for a goal; its drafted fields are comment');
    expect(await say({ checkpoint: 'year-end', fields: { comment: 'x' } })).toBe("DEPT-1's review has no checkpoint year-end; it has mid-year (Mid-year review), check-in (Weekly check-in)");
    expect(await say({ checkpoint: 'mid-year', occurrence: '2027-03-01', fields: { comment: 'x' } })).toBe('a round of Mid-year review is its year, such as 2027');
    expect(await say({ checkpoint: 'check-in', occurrence: '2027-03-03' })).toContain('a round of Weekly check-in is the Monday of its week');
    expect(await say({ checkpoint: 'mid-year', fields: { comment: 'x'.repeat(201) } })).toContain('Comment is at most 200 characters, the most the review system takes');
    expect(await say({ checkpoint: 'mid-year' })).toBe('name a field of Mid-year review to keep (comment), or send sent: true');
    // The department's checkpoints lead the person's whole review, so their own goal keeps the same round.
    expect((await keepCheckpoint(t.ctx, a, 'ADA-1', { checkpoint: 'mid-year', fields: { comment: 'Halfway.' } }, 'k1')).status).toBe('done');
    // A goal a team owns, or nobody, keeps none; nor does anyone but its owner.
    await put(t.ctx, a, { kind: 'DEPT', title: 'Nobody owns it', owner: null, labels: { year: 2027 } }, 'd2');
    expect(await say({ checkpoint: 'mid-year', fields: { comment: 'x' } }, 'DEPT-2')).toBe("DEPT-2 has no owner, and a checkpoint is its owner's review; give it one first");
  });
});

describe("a person's pack (VAN-3161)", () => {
  test('reads as text at their workspace: their own fields, then each goal with its computed and drafted fields, and one goal in full', async () => {
    const { t, a, mine } = await seeded();
    await keepCheckpoint(t.ctx, { ...a, background: { kind: 'routine', ref: 'r1' } }, 'ADA-1', { checkpoint: 'mid-year', fields: { comment: 'Halfway through the course.' } }, 'k1');
    await keepCheckpoint(t.ctx, a, 'DEPT-1', { checkpoint: 'mid-year', fields: { comment: OWN }, sent: true }, 'k2');
    const text = (await readText(t.ctx, a, [`${mine}#goals.mid-year:2027`])).text;
    expect(text).toContain('my Mid-year review for 2027, opens 2027-06-16, due 2027-06-30, to copy into the review system: 2 goals, 1 sent');
    expect(text).toContain('For the whole review:\n  Overall percent: 80%\n  Narrative: not written yet');
    expect(text).toMatch(/DEPT-1 {2}Ship faster {2}in \S+ {2}weight 60 {2}sent \d{4}-\d{2}-\d{2}\n {2}Status: Completed\n {2}Comment \(written \d{4}-\d{2}-\d{2}, 35 of 200 characters\):\n {4}Shipping went from weekly to daily\./);
    expect(text).toMatch(/ADA-1 {2}Learn Go {2}in \S+ {2}weight 40 {2}not sent\n {2}Status: In Progress\n {2}Comment \(a draft \d{4}-\d{2}-\d{2}, 27 of 200 characters\):\n {4}Halfway through the course\./);
    expect(text).toContain(`keep a field: vantage_item {"actions":[{"item":"DEPT-1","checkpoint":{"id":"mid-year","round":"2027","fields":{"comment":"..."}}}]}`);
    expect(text).toContain(`this round: ${mine}#goals.mid-year:2027. Other checkpoints: ${mine}#goals.check-in`);
    expect((await readText(t.ctx, a, ['~#goals:2027'])).text).toContain(`each checkpoint's pack, every field ready to copy: ${mine}#goals.mid-year, ${mine}#goals.check-in`);
    // The record moved since it was sent, so the pack says what was sent beside what it reads now.
    await measure(t.ctx, a, 'DEPT-1', { value: 90, note: 'One service fell back.' }, 'm3');
    const one = (await readText(t.ctx, a, ['DEPT-1#checkpoint.mid-year:2027'])).text;
    expect(one).toMatch(/^.*DEPT-1 Mid-year review for 2027, due 2027-06-30, to copy into the review system: sent \d{4}-\d{2}-\d{2}\n {2}Status: In Progress \(sent as Completed\)\n {2}Comment/m);
    // A weekly round is its Monday, due that Friday, and reads the owner's confidence.
    await setConfidence(t.ctx, a, 'ADA-1', { level: 'medium', note: 'The course moved a week.' }, 'c1');
    const week = (await readText(t.ctx, a, [`${mine}#goals.check-in:2027-03-01`])).text;
    expect(week).toContain('my Weekly check-in for 2027-03-01, due 2027-03-05: 2 goals, 0 sent');
    expect(week).toMatch(/ADA-1 .*\n {2}Confidence: medium/);
    expect(week).toMatch(/DEPT-1 .*\n {2}Confidence: nothing to read yet/);
    expect((await refusal(packOf(t.ctx, a, mine, 'check-in', '2027-03-03'))).message).toContain(`a round of Weekly check-in is the Monday of its week: ${mine}#goals.check-in:`);
  });

  test('the person and their manager read it, and nobody else: not a teammate who opens the goal, and not an admin', async () => {
    const { t, a, bob, cy, mine } = await seeded();
    await keepCheckpoint(t.ctx, a, 'DEPT-1', { checkpoint: 'mid-year', fields: { comment: OWN } }, 'k1');
    await keepCheckpoint(t.ctx, a, 'ADA-1', { checkpoint: 'mid-year', fields: { comment: 'Halfway through the course.' } }, 'k2');
    // Their manager reads the pack, read only: the goals they may open, and the rest counted.
    const theirs = await packOf(t.ctx, bob, mine, 'mid-year', '2027');
    expect([theirs.readOnly, theirs.goals.map((g) => g.key), theirs.closed]).toEqual([true, ['ADA-1'], 1]);
    const text = (await readText(t.ctx, bob, [`${mine}#goals.mid-year:2027`])).text;
    expect(text).toContain("'s Mid-year review for 2027, opens 2027-06-16, due 2027-06-30, to copy into the review system: 1 goal, 0 sent; you read it as their manager and change nothing");
    expect(text).toContain('Halfway through the course.');
    expect(text).toContain('1 more of their goals you may not open');
    expect(text).not.toContain('keep a field');
    expect((await readText(t.ctx, bob, ['ADA-1#checkpoint.mid-year:2027'])).text).toContain('Halfway through the course.');
    expect((await refusal(keepCheckpoint(t.ctx, bob, 'ADA-1', { checkpoint: 'mid-year', fields: { comment: 'Mine now.' } }, 'b1'))).status).toBe(403);
    // A teammate opens the goal and writes in its workspace, and still reads none of its checkpoint, anywhere.
    const admin: Principal = { ...cy, system: 'platform' };
    for (const p of [cy, admin]) {
      expect((await refusal(packOf(t.ctx, p, mine, 'mid-year', '2027'))).status).toBe(404);
      const part = await readText(t.ctx, p, ['DEPT-1#checkpoint.mid-year:2027']);
      expect(part.isError).toBe(true);
      expect(part.text).toContain("DEPT-1's checkpoints are read by its owner and their manager, and nobody else");
      expect(part.text).not.toContain(OWN);
      expect((await readText(t.ctx, p, ['DEPT-1#history'])).text).not.toContain('Mid-year');
      expect((await readText(t.ctx, p, ['DEPT-1#history'])).text).not.toContain('mid-year');
      expect(JSON.stringify((await changes(t.ctx, p, {})).changes)).not.toContain('checkpoint');
      expect((await refusal(keepCheckpoint(t.ctx, p, 'DEPT-1', { checkpoint: 'mid-year', fields: { comment: 'Not mine.' } }, undefined))).message).toBe("only DEPT-1's owner keeps its checkpoint; their manager reads the pack and changes nothing");
    }
    // The owner's own history names the round and its fields, and never the words.
    const mineHistory = (await readText(t.ctx, a, ['DEPT-1#history'])).text;
    expect(mineHistory).toContain('kept mid-year for 2027: comment');
    expect(mineHistory).not.toContain(OWN);
    expect((await changes(t.ctx, a, {})).changes.filter((c) => c.type === 'checkpoint').map((c) => c.item)).toEqual(['DEPT-1', 'ADA-1']);
  });

  test('no field of a pack is pushed to the catalog', async () => {
    const { t, a } = await seeded();
    await keepCheckpoint(t.ctx, a, 'DEPT-1', { checkpoint: 'mid-year', fields: { comment: OWN }, sent: true }, 'k1');
    const rows = JSON.stringify(await hubRowsOf(t.ctx.db, a.orgId, 'hub', { members: true }));
    expect(rows.length).toBeGreaterThan(2);
    for (const word of [OWN, 'mid-year', 'Mid-year', 'checkpoint', 'Completed']) expect(rows).not.toContain(word);
  });
});
