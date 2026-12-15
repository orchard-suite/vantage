/** Two-part goal progress through the hub (VAN-3105): only the owner attests, by hand; a measure never stops the rollup; both parts roll up and show in the card and #measure. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { HttpError } from '../http.ts';
import { read as readText } from '../text/read.ts';
import { get } from './read.ts';
import { link, put } from './write.ts';
import { measure } from './measure.ts';
import { attest } from './attest.ts';
import { goalsView } from './goals-view.ts';
import type { Principal } from '../auth/principal.ts';
import { NOTE_MAX } from './state.ts';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Department goals\nkind: { prefix: DEPT, name: Department goals, base: goal }\nviews: []\n' }) })).status).toBe(201);
  return { ada, ws };
});

async function seeded() {
  const t = await base();
  const { ada, ws } = t.made;
  return { t, ada, ws };
}

const goal = async (t: Awaited<ReturnType<typeof seeded>>['t'], p: Principal, key: string) => {
  const [c] = await get(t.ctx, p, [key]);
  if (!c || !('card' in c) || !c.card.goal) throw new Error(`no goal card for ${key}`);
  return c.card.goal;
};

describe('attesting a goal', () => {
  test("its owner attests with points and a note naming the work; the total is the two parts added, held at the target, and new work still counts", async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Sign vendors', owner: 'me', labels: { year: 2027, baseline: 0, target: 100 } }, 'g1');
    await measure(t.ctx, a, 'ADA-1', { value: 65, note: 'Sixty-five signed in the record.' }, 'm1');
    expect((await refusal(measure(t.ctx, a, 'ADA-1', { value: 66, note: 'w'.repeat(NOTE_MAX + 1) }, 'm0'))).message).toStartWith(`this note is ${NOTE_MAX + 1} characters; a measure's note`);
    expect((await refusal(attest(t.ctx, a, 'ADA-1', { points: 5, note: 'w'.repeat(NOTE_MAX + 2) }, 'a0'))).message).toStartWith(`this note is ${NOTE_MAX + 2} characters; an attestation's note`);
    expect((await attest(t.ctx, a, 'ADA-1', { points: 15, note: 'The two vendors closed by phone in March.' }, 'a1')).line).toBe('ADA-1 attested +15 points for: The two vendors closed by phone in March.; 15 points attested in all');
    let g = await goal(t, a, 'ADA-1');
    expect([g.attributed, g.attested, g.progress, g.basis]).toEqual([0.65, 0.15, 0.8, 'measure']);
    await measure(t.ctx, a, 'ADA-1', { value: 75, note: 'Ten more, not the two attested.' }, 'm2');
    g = await goal(t, a, 'ADA-1');
    expect(g.progress).toBeCloseTo(0.9, 9);
    await attest(t.ctx, a, 'ADA-1', { points: 40, note: 'Overstated, then taken back below.' }, 'a2');
    g = await goal(t, a, 'ADA-1');
    expect(g.progress).toBe(1);
    expect(g.attested).toBeCloseTo(0.25, 9);
    expect(g.attestations).toMatchObject({ count: 2, points: 55 });
    await attest(t.ctx, a, 'ADA-1', { points: -40, note: 'Taking back the overstatement.' }, 'a3');
    expect((await goal(t, a, 'ADA-1')).attestations.points).toBe(15);
    const m = (await readText(t.ctx, a, ['ADA-1#measure'])).text;
    expect(m).toContain('now: 90% (75% attributed by measure, 15% attested)');
    expect(m).toContain('attested +15 points');
    expect(m).toContain('The two vendors closed by phone in March.');
    expect(m).toContain('measured 75');
    expect(m).toMatch(/history, attributed \+ attested, on today's tree: .*75% \+ 15%/);
    expect((await readText(t.ctx, a, ['ADA-1#notes'])).text).toContain('Attested +15 points: The two vendors closed by phone in March.');
    expect((await readText(t.ctx, a, ['ADA-1'])).text).toContain('3 attestations by its owner, 15 points in all');
  });

  test("the owner's own token through an outside app is an agent for them: it measures, and is refused an attestation; through a registered module it is their own hand", async () => {
    const { t, ada, ws } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'DEPT', title: 'Sign vendors', owner: 'me', labels: { year: 2027 } }, 'g1');
    const viaJob = await t.actingFor('goals-job-identity', { oid: 'ada-oid', email: 'ada@example.com' });
    const send = (headers: Record<string, string>, path: string, key: string, body: unknown) => t.json(`/api/v1/items/ADA-1/${path}`, { method: 'POST', headers: { ...headers, 'idempotency-key': key }, body: JSON.stringify(body) });
    expect((await send(viaJob, 'measure', 'j1', { value: 40, note: 'Four vendors signed, from the journal.' })).body['status']).toBe('done');
    const refused = await send(viaJob, 'attest', 'j2', { points: 10, note: 'Closed by phone.' });
    expect(refused.status).toBe(403);
    expect(JSON.stringify(refused.body)).toContain("only ADA-1's owner attests, by their own hand");
    const agents = await t.ctx.db.query<{ name: string; client: string; user_id: string }>('select name, client, user_id from agents');
    expect(agents).toEqual([{ name: 'an app (goals-job-identity)', client: 'goals-job-identity', user_id: ada.principal.userId }]);
    const history = JSON.stringify((await t.json('/api/v1/items/ADA-1/history', { headers: ada.headers })).body);
    expect(history).toContain('an app (goals-job-identity)');
    await t.json('/api/v1/apps', { method: 'POST', headers: ada.headers, body: JSON.stringify({ clientId: 'forms-client', name: 'Forms', workspace: ws.slug, kinds: ['DEPT'] }) });
    const viaModule = await t.actingFor('forms-client', { oid: 'ada-oid', email: 'ada@example.com' });
    expect((await send(viaModule, 'attest', 'f1', { points: 10, note: 'Closed by phone.' })).body['status']).toBe('done');
    expect((await t.ctx.db.query('select id from agents')).length).toBe(1);
  });

  test('an agent, a job, an automation token, or someone else is refused, and a patch of attested is too', async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Sign vendors', owner: 'me', labels: { year: 2027 } }, 'g1');
    await put(t.ctx, a, { kind: 'DEPT', title: 'Nobody owns it', owner: null, labels: { year: 2027 } }, 'g2');
    const agent: Principal = { ...a, agent: { id: 'ag1', label: 'vantage on laptop-1' } };
    const job: Principal = { ...a, background: { kind: 'routine', ref: 'r1' } };
    for (const p of [agent, job]) {
      const e = await refusal(attest(t.ctx, p, 'ADA-1', { points: 10, note: 'Work.' }, `x-${p.agent ? 'agent' : 'job'}`));
      expect(e.status).toBe(403);
      expect(e.message).toContain("only ADA-1's owner attests, by their own hand");
      expect(e.message).toContain('"measure"');
    }
    expect((await refusal(attest(t.ctx, a, 'ADA-2', { points: 10, note: 'Work.' }, 'x2'))).message).toContain('has no owner');
    expect((await refusal(attest(t.ctx, a, 'ADA-1', { points: 0, note: 'Work.' }, 'x3'))).message).toContain('not 0');
    expect((await refusal(attest(t.ctx, a, 'ADA-1', { points: 5, note: '  ' }, 'x4'))).message).toContain('names the work it covers');
    expect((await refusal(put(t.ctx, a, { item: 'ADA-1', labels: { attested: 50 } }, 'x5'))).message).toContain("set only by its owner's attestation");
    // Over HTTP the owner's attestation lands, and its readings name the part.
    const send = (headers: Record<string, string>, key: string) => t.json('/api/v1/items/ADA-1/attest', { method: 'POST', headers: { ...headers, 'idempotency-key': key }, body: JSON.stringify({ points: 10, note: 'Closed by phone.' }) });
    expect((await send(ada.headers, 'h1')).body['status']).toBe('done');
    const rows = (await t.json('/api/v1/items/ADA-1/measure', { headers: ada.headers })).body['rows'] as { part: string; value: number; note: string }[];
    expect(rows.map((r) => [r.part, r.value, r.note])).toEqual([['attested', 10, 'Closed by phone.']]);
  });

  test("someone who writes the goal's space but does not own it is refused", async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Sign vendors', owner: 'me', labels: { year: 2027 } }, 'g1');
    const other: Principal = { ...a, userId: 'someone-else', teamIds: [] };
    expect((await refusal(attest(t.ctx, other, 'ADA-1', { points: 10, note: 'Work.' }, 'o1'))).message).toContain("only ADA-1's owner attests;");
  });
});

describe('a parent with two parts', () => {
  test("a measure on a parent sets only its owner's own part, the rollup goes on, and each part rolls up at each link's share", async () => {
    const { t, ada, ws } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Run the department well', owner: 'me', labels: { year: 2027, baseline: 0, target: 10 } }, 'd1');
    await put(t.ctx, a, { kind: 'DEPT', title: 'Ship faster', owner: 'me', labels: { year: 2027, baseline: 0, target: 10 } }, 'c1');
    await put(t.ctx, a, { kind: 'DEPT', title: 'Spend less', owner: 'me', labels: { year: 2027, baseline: 0, target: 10 } }, 'c2');
    await link(t.ctx, a, 'ADA-2', { rel: 'part-of', target: 'ADA-1' }, 'l1');
    await link(t.ctx, a, 'ADA-3', { rel: 'part-of', target: 'ADA-1' }, 'l2');
    await measure(t.ctx, a, 'ADA-2', { value: 10 }, 'm1');
    await measure(t.ctx, a, 'ADA-3', { value: 5 }, 'm2');
    await attest(t.ctx, a, 'ADA-3', { points: 30, note: 'Contracts the record cannot see.' }, 'a1');
    // No shares: the owner's own work counts the same as each child, and nothing measures it yet.
    let g = await goal(t, a, 'ADA-1');
    expect(g.basis).toBe('children');
    expect(g.attributed).toBeCloseTo(0.5, 9);
    expect(g.attested).toBeCloseTo(0.1, 9);
    expect(g.own).toEqual({});
    // The owner measures their own work: the rollup goes on beside it.
    await measure(t.ctx, a, 'ADA-1', { value: 9, note: 'Hiring and budget, from the journal.' }, 'm3');
    g = await goal(t, a, 'ADA-1');
    expect(g.attributed).toBeCloseTo((0.9 + 1 + 0.5) / 3, 9);
    expect(g.own).toEqual({ progress: 0.9 });
    // Shares set: the owner's at 20 and the links at 40 each, each part at its share.
    await put(t.ctx, a, { item: 'ADA-1', labels: { own: 20 } }, 's0');
    await link(t.ctx, a, 'ADA-2', { rel: 'part-of', target: 'ADA-1', share: 40 }, 's1');
    await link(t.ctx, a, 'ADA-3', { rel: 'part-of', target: 'ADA-1', share: 40 }, 's2');
    g = await goal(t, a, 'ADA-1');
    expect(g.attributed).toBeCloseTo(0.2 * 0.9 + 0.4 * 1 + 0.4 * 0.5, 9);
    expect(g.attested).toBeCloseTo(0.4 * 0.3, 9);
    expect(g.weights).toBeUndefined();
    expect(g.children.rows.map((c) => [c.key, c.attributed, c.attested])).toEqual([['ADA-2', 1, 0], ['ADA-3', 0.5, expect.closeTo(0.3, 9)]]);
    const row = (await goalsView(t.ctx, a, ws.slug, 2027)).goals.find((r) => r.key === 'ADA-1')!;
    expect(row.goal.attested).toBeCloseTo(0.12, 9);
    expect((await readText(t.ctx, a, ['ADA-1'])).text).toContain("its owner's own work 90% at a share of 20");
  });
});
