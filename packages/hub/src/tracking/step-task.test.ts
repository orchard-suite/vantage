/** A step only a person can do is their task, never a question (VAN-3139): filed under the work in one act, finished with Done, and the work goes on. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { PageModel } from '../web/app-page.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import type { HttpError } from '../http.ts';
import type { DeskModel } from '../web/desk-model.ts';
import { actBody, type Act, type StageView } from '../web/desk-stage-model.ts';
import { findItem } from './access.ts';
import { hasFact } from './facts.ts';
import { cardOf } from './read.ts';
import { put } from './write.ts';
import { claim } from './work.ts';
import { fileStep } from './step-task.ts';
import { leftOf } from './left.ts';
import { beat } from './liveness.ts';

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop roadmap\nkind: { prefix: SR, name: Shop roadmap, base: roadmap-item, parts: [SW] }\nviews: []\n',
  'title: Tasks\nkind: { prefix: ST, name: Tasks, base: task }\nviews: []\n',
];

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'claude-code', host: 'laptop-1' });
  const { plaintext } = await createToken(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, kind: 'personal', name: 'vantage on laptop-1', agentId: agent.id });
  const runHeaders = { authorization: `Bearer ${plaintext}`, 'x-vantage-run': 'run-aaaa1111' };
  const session = { ...ada.principal, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp' as const, run: 'run-aaaa1111' };
  return { ada, browser, runHeaders, session };
});

async function seeded() {
  const t = await base();
  const { ada, browser, runHeaders, session } = t.made;
  const item = async (key: string) => (await findItem(t.ctx, ada.principal, key)).item;
  const desk = async (path: string): Promise<DeskModel> => {
    const m = (await (await t.app.request(path, { headers: { ...browser, [PAGE_HEADER]: '1' } })).json()) as PageModel;
    if (m.view.kind !== 'desk') throw new Error(`${path} drew ${m.view.kind}`);
    return m.view;
  };
  const stage = async (row: string): Promise<StageView | undefined> => {
    const at = (await desk(`/inbox?open=${encodeURIComponent(row)}`)).stage;
    return 'stage' in at ? at.stage : undefined;
  };
  const send = async (a: Act, note = '') => t.json(a.api, { method: 'POST', headers: { ...browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(actBody(a, note, [], 0)) });
  return { t, ada, session, runHeaders, item, desk, stage, send };
}

describe('a step a person must do', () => {
  test('an agent files it under the item in one act: a task owned by the person, part of the item, and the item waits on it', async () => {
    const { t, ada, session, item } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1');
    const filed = await fileStep(t.ctx, session, 'ADA-1', { title: 'Run the setup script elevated on the build host' }, 's1');
    // The claim opened a walk-in order, so the step is the next key after it.
    expect(filed.line).toBe('ADA-1 waits on ADA-3: Run the setup script elevated on the build host, a step for its person to do and mark done; it stays in open');
    const step = await item('ADA-3');
    expect([step.state, step.owner, step.links.find((l) => l.rel === 'part-of')?.target]).toEqual(['todo', { kind: 'user', id: ada.principal.userId }, (await item('ADA-1')).id]);
    const work = await item('ADA-1');
    expect(work.links.some((l) => l.rel === 'waits-on' && l.target === step.id)).toBe(true);
    expect(work.questions).toEqual([]);
    expect(await hasFact(t.ctx.db, work.id, 'blocked')).toBe(true);
    // The same step again changes nothing; the step's turn is its person's, never an agent's.
    expect((await fileStep(t.ctx, session, 'ADA-1', { title: 'Run the setup script elevated on the build host' }, 's2')).status).toBe('unchanged');
    expect((await cardOf(t.ctx, ada.principal, await findItem(t.ctx, ada.principal, 'ADA-3'))).turn).toContain('to do it and mark it done');
    // Words are a question's; a step needs words too, and done work takes no step.
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', { title: '  ' }, 's3'))).status).toBe(400);
  });

  test('the Inbox shows it under Do with one Done act that says what it frees; Done with a note closes it, keeps the note, frees the item, and wakes the run that waits', async () => {
    const { t, ada, session, runHeaders, item, desk, stage, send } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1', { words: 'build ADA-1', items: ['ADA-1'] });
    // The hand-out's order takes the next key (VAN-3172), so the step reads its own from the answer.
    const filed = await fileStep(t.ctx, session, 'ADA-1', { title: 'Delete the old snapshot by hand' }, 's1');
    const key = /waits on (ADA-\d+)/.exec(filed.line)![1]!;
    await t.json('/api/v1/runs/beat', { method: 'POST', headers: { ...runHeaders, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({}) });
    // The run's hand-out holds the step as its person's, and the item after it.
    const before = await leftOf(t.ctx, ada.principal, 'run-aaaa1111');
    expect(before.person.map((x) => x.key)).toEqual([key]);
    expect(before.after.map((x) => x.key)).toEqual(['ADA-1']);
    const d = await desk('/inbox?tab=do');
    const row = d.desk.rows.find((r) => r.id === `item:${key}`)!;
    expect([row.lane, row.form]).toEqual(['do', 'task']);
    expect(d.desk.counts.do).toBe(1);
    expect(d.desk.rows.filter((r) => r.lane === 'answer')).toEqual([]);
    const s = (await stage(`item:${key}`))!;
    expect(s.acts.map((a) => a.label)).toEqual(['Done']);
    expect(s.acts[0]!.needsNote).toBeUndefined();
    expect(s.acts[0]!.outcome?.before).toContain('frees ADA-1; the agent on ADA-1 hears it and goes on');
    expect((await send(s.acts[0]!, 'Deleted it; the disk has room now.')).status).toBe(200);
    const step = await item(key);
    expect(step.class).toBe('done');
    const notes = await t.ctx.db.query<{ note: string }>("select data ->> 'note' as note from item_events where item_id = $1 and type = 'moved'", [step.id]);
    expect(notes.map((n) => n.note)).toEqual(['Deleted it; the disk has room now.']);
    expect(await hasFact(t.ctx.db, (await item('ADA-1')).id, 'blocked')).toBe(false);
    expect((await desk('/inbox?tab=do')).desk.counts.do).toBe(0);
    // The run that holds the item hears it on its next beat, once, and its hand-out is its own again.
    const heard = await beat(t.ctx, session, undefined);
    expect(heard.done).toEqual([{ item: 'ADA-1', step: key, by: expect.any(String), text: 'Deleted it; the disk has room now.' }]);
    expect((await beat(t.ctx, session, undefined)).done).toBeUndefined();
    const after = await leftOf(t.ctx, ada.principal, 'run-aaaa1111');
    expect(after.next.map((x) => x.key)).toEqual(['ADA-1']);
    expect(after.person).toEqual([]);
  });

  test('a step is never proof of the work above it: done, it frees a roadmap item, and leaves it where it stands', async () => {
    const { t, ada, session, item } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SR', title: 'Open the shop', owner: 'me' }, 'p1');
    const state = (await item('ADA-1')).state;
    await fileStep(t.ctx, session, 'ADA-1', { title: 'Sign the lease in person' }, 's1');
    await t.json('/api/v1/items/ADA-2/move', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ to: 'done' }) });
    const sr = await item('ADA-1');
    expect([sr.state, sr.class]).toEqual([state, 'not-started']);
    expect(await hasFact(t.ctx.db, sr.id, 'blocked')).toBe(false);
  });

  test('a Done when line for a person is refused, and the refusal names the task beside the question, the run wait, and the check level', async () => {
    const { t, ada } = await seeded();
    const e = await refusal(put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', body: '## Done when\n\n- (person) Run the setup script\n' }, 'p1'));
    expect(e.message).toContain('file it as their task under the item, which waits on it (task)');
    expect(e.message).toContain('ask them a question');
    expect(e.message).toContain('waits-on run:');
    expect(e.message).toContain('check level');
  });
});
