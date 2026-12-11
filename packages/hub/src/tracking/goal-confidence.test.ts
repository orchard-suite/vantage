/** A goal's confidence (VAN-3161 point 3): only its owner says it, by hand; a `confidence` event folds into the goal's state; the history keeps each one; and the card, the text, and the goals views show it. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { HttpError } from '../http.ts';
import { read as readText } from '../text/read.ts';
import { goalsModel } from '../web/goal-view.ts';
import type { Principal } from '../auth/principal.ts';
import { get } from './read.ts';
import { put } from './write.ts';
import { findItem } from './access.ts';
import { setConfidence } from './confidence.ts';
import { confidenceOf, confidenceText } from './goal-owner.ts';
import { goalsView } from './goals-view.ts';
import { logOf, rebuild } from './store.ts';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Department goals\nkind: { prefix: DEPT, name: Department goals, base: goal }\nviews: []\n' }) })).status).toBe(201);
  await put(t.ctx, ada.principal, { kind: 'DEPT', title: 'Sign vendors', owner: 'me', labels: { year: 2027, baseline: 0, target: 100 } }, 'g1');
  return { t, ada, ws };
}

const goal = async (t: Awaited<ReturnType<typeof seeded>>['t'], p: Principal, key: string) => {
  const [c] = await get(t.ctx, p, [key]);
  if (!c || !('card' in c) || !c.card.goal) throw new Error(`no goal card for ${key}`);
  return c.card.goal;
};

describe("a goal's confidence", () => {
  test('in words, with the day it was said and the first line of why', () => {
    expect(confidenceText({ level: 'medium', at: '2027-03-02T10:00:00.000Z', note: 'The vendor slipped a week.\nMore below.' })).toBe('confidence medium, set 2027-03-02: The vendor slipped a week.');
    expect(confidenceText({ level: 'high', at: '2027-03-02T10:00:00.000Z' })).toBe('confidence high, set 2027-03-02');
    expect(confidenceOf({ confidence: 'sure', 'confidence_at': '2027-03-02T10:00:00.000Z' })).toBeUndefined();
  });

  test('its owner says it in one act; a confidence event folds into the goal, and the history keeps each one', async () => {
    const { t, ada, ws } = await seeded();
    const a = ada.principal;
    expect((await goal(t, a, 'ADA-1')).confidence).toBeUndefined();
    // High needs no reason; medium and low say what is in the way.
    expect((await setConfidence(t.ctx, a, 'ADA-1', { level: 'high' }, 'c1')).line).toBe('ADA-1 confidence high');
    expect((await refusal(setConfidence(t.ctx, a, 'ADA-1', { level: 'low', note: '  ' }, 'c2'))).message).toBe('a low confidence says what is in the way, in its note');
    expect((await setConfidence(t.ctx, a, 'ADA-1', { level: 'medium', note: 'The vendor slipped a week.' }, 'c3')).line).toBe('ADA-1 confidence medium: The vendor slipped a week.');
    const f = await findItem(t.ctx, a, 'ADA-1');
    expect(f.item.labels['confidence']).toBe('medium');
    expect(new Date(String(f.item.labels['confidence_at'])).toISOString()).toBe(String(f.item.labels['confidence_at']));
    // The fold of the whole log answers what the store holds, and the log keeps both.
    const { folded, stored } = await rebuild(t.ctx.db, f.item.id);
    expect(folded?.labels).toEqual(stored!.labels);
    const said = (await logOf(t.ctx.db, f.item.id)).map((e) => e.data).filter((d) => d.type === 'confidence');
    expect(said).toEqual([{ type: 'confidence', level: 'high' }, { type: 'confidence', level: 'medium', note: 'The vendor slipped a week.' }]);
    // The card, the text, and the goals view show it and when it was set.
    const g = await goal(t, a, 'ADA-1');
    const day = String(f.item.labels['confidence_at']).slice(0, 10);
    expect(g.confidence).toEqual({ level: 'medium', at: String(f.item.labels['confidence_at']), note: 'The vendor slipped a week.' });
    expect((await readText(t.ctx, a, ['ADA-1'])).text).toContain(`confidence medium, set ${day}: The vendor slipped a week.`);
    const history = JSON.stringify((await t.json('/api/v1/items/ADA-1/history', { headers: ada.headers })).body);
    expect(history).toContain('said confidence is high');
    expect(history).toContain('said confidence is medium: The vendor slipped a week.');
    const view = goalsModel(await goalsView(t.ctx, a, ws.slug, 2027), 'Department');
    const rows = view.body.kind === 'person' ? [...view.body.department, ...view.body.personal] : view.body.kind === 'space' ? view.body.rows : [];
    expect(rows.find((r) => r.key === 'ADA-1')?.confidence).toEqual({ level: 'medium', day });
  });

  test('an agent, a job, or someone else is refused; so is a patch of the label, and anything but a goal', async () => {
    const { t, ada, ws } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Nobody owns it', owner: null, labels: { year: 2027 } }, 'g2');
    const agent: Principal = { ...a, agent: { id: 'ag1', label: 'vantage on laptop-1' } };
    const job: Principal = { ...a, background: { kind: 'routine', ref: 'r1' } };
    for (const p of [agent, job]) {
      const e = await refusal(setConfidence(t.ctx, p, 'ADA-1', { level: 'low', note: 'The numbers look thin.' }, `x-${p.agent ? 'agent' : 'job'}`));
      expect(e.status).toBe(403);
      expect(e.message).toContain("only ADA-1's owner says how sure they are of it, by their own hand; an agent or a job never does");
    }
    const other: Principal = { ...a, userId: 'someone-else', teamIds: [] };
    expect((await refusal(setConfidence(t.ctx, other, 'ADA-1', { level: 'high' }, 'o1'))).message).toBe("only ADA-1's owner says how sure they are of it");
    expect((await refusal(setConfidence(t.ctx, a, 'ADA-2', { level: 'high' }, 'o2'))).message).toContain('has no owner');
    expect((await refusal(put(t.ctx, a, { item: 'ADA-1', labels: { confidence: 'high' } }, 'o3'))).message).toContain("confidence is its owner's own word");
    expect((await goal(t, a, 'ADA-1')).confidence).toBeUndefined();
    // Over HTTP: the owner's own token through an outside app is an agent for them, and is refused; their own hand lands.
    const send = (headers: Record<string, string>, key: string, body: unknown) => t.json('/api/v1/items/ADA-1/confidence', { method: 'POST', headers: { ...headers, 'idempotency-key': key }, body: JSON.stringify(body) });
    const viaJob = await t.actingFor('goals-job-identity', { oid: 'ada-oid', email: 'ada@example.com' });
    expect((await send(viaJob, 'h1', { level: 'low', note: 'Thin.' })).status).toBe(403);
    expect((await send(ada.headers, 'h2', { level: 'sure' })).status).toBe(400);
    expect((await send(ada.headers, 'h3', { level: 'low', note: 'Two vendors went quiet.' })).body['status']).toBe('done');
    expect((await goal(t, a, 'ADA-1')).confidence).toMatchObject({ level: 'low', note: 'Two vendors went quiet.' });
    expect(ws.slug).toBeTruthy();
  });
});
