/** A step only a person can do is a card on the work it blocks, never an item of its own (VAN-3188): one press ends it, and the work goes on. */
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
import { cardOf } from './read.ts';
import { link, put } from './write.ts';
import { retireStepTasks } from './step-cards.ts';
import { claim } from './work.ts';
import { withdrawQuestion } from './questions.ts';
import { fileStep } from './step-ask.ts';
import { fileRecordConflict } from '../conflicts/records.ts';
import { memoryDrop } from '../drop/index.ts';
import { storeSecret, sweepDrops } from './step-secret.ts';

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
  test('an agent hands it out as a card on the item, and files no item for it', async () => {
    const { t, ada, session, item } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1');
    const count = async () => Number((await t.ctx.db.query<{ n: string }>('select count(*) as n from item_rows'))[0]!.n);
    const before = await count();
    const filed = await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Run the setup script elevated on the build host', body: 'Open a shell as an admin and run it.', needs: 'hands' }] }, 's1');
    expect(filed.line).toContain('they are one card on ADA-1, a button for each, with no item of their own');
    expect(await count()).toBe(before);
    const work = await item('ADA-1');
    expect(work.questions.map((q) => [q.step, q.asks, q.to, q.choices?.map((c) => c.label)])).toEqual([[true, 'yours', [{ kind: 'user', id: ada.principal.userId }], ['I did it']]]);
    expect(work.questions[0]!.text).toBe('**Run the setup script elevated on the build host**\n\nOpen a shell as an admin and run it.');
    expect(work.links.some((l) => l.rel === 'waits-on')).toBe(false);
    expect((await cardOf(t.ctx, ada.principal, await findItem(t.ctx, ada.principal, 'ADA-1'))).turn).toContain('to do its step');
    // The same step again changes nothing; a step needs words.
    expect((await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Run the setup script elevated on the build host', body: 'Open a shell as an admin and run it.', needs: 'hands' }] }, 's2')).status).toBe('unchanged');
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: '  ', needs: 'hands' }] }, 's3'))).status).toBe(400);
  });

  test('a step that names what its rulers are already asked in their Inbox is refused with the link, so a ruling is never a chore beside its own page', async () => {
    const { t, ada, session } = await seeded();
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    expect((await t.json(`/api/v1/workspaces/${ws}/registries`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ prefix: 'ARC', name: 'Architecture' }) })).status).toBe(201);
    const record = { category: 3, deciders: ['maintainers@example.com'], decidedOn: '2026-11-01', title: 'Reports get a copy of orders', context: 'Why.', decision: 'Orders are copied to the reports store each night.', consequences: 'What follows.', alternatives: [] };
    expect((await t.json('/api/v1/registries/ARC/decisions', { method: 'POST', headers: ada.headers, body: JSON.stringify(record) })).status).toBe(201);
    const head = { records: ['ARC-3001'], passages: [{ record: 'ARC-3001', quote: record.decision }], pick: { way: 'amend', old: record.decision, new: 'Reports read orders from the Shop API.', confidence: 'leaning' } };
    await fileRecordConflict(t.ctx, ada.principal, `---\n${JSON.stringify(head)}\n---\n\n## Why\n\nThe copy fails.\n\n## Evidence\n\nTwo outages.\n\n## Pick\n\nNo copy.\n\n## Against\n\nIt is built.\n`, 'api');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1');
    // By its address, whatever the step says it needs; by its record, when the step says the act is the hub's own.
    const byAddress = await refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Close the challenge at conflicts/1', needs: 'hands' }] }, 's1'));
    expect(byAddress.status).toBe(409);
    expect(byAddress.message).toContain('http://hub.test/conflicts/1');
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Rule on the open challenge to ARC-3001', needs: 'act' }] }, 's2'))).message).toContain('http://hub.test/conflicts/1');
    // A step of their own hands that only mentions the record is theirs to do.
    expect((await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Sign in to the reports store ARC-3001 names, for ADA-1', needs: 'sign-in' }] }, 's3')).status).not.toBe('unchanged');
  });

  test('a secret typed for a step goes to the store for the asker alone, and nothing the hub keeps holds its value', async () => {
    const { t, ada, session, item } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1');
    const step = { steps: [{ title: "Give the build host's deploy token", needs: 'secret' as const }] };
    // A hub with no store asks for none.
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', step, 's1'))).status).toBe(409);
    const drop = memoryDrop();
    const ctx = { ...t.ctx, drop };
    await fileStep(ctx, session, 'ADA-1', step, 's2');
    const asked = (await item('ADA-1')).questions[0]!;
    const value = 'tok-4f9a-never-kept';
    // An agent never sends one; a person types it.
    expect((await refusal(storeSecret(ctx, session, 'ADA-1', { question: asked.id, value }, 'v1'))).status).toBe(403);
    expect(drop.held.size).toBe(0);
    await storeSecret(ctx, ada.principal, 'ADA-1', { question: asked.id, value }, 'v2');
    expect([...drop.held.values()].map((d) => [d.value, d.reader])).toEqual([[value, 'oid-ada']]);
    expect((await item('ADA-1')).questions).toEqual([]);
    const said = await t.ctx.db.query<{ text: string }>("select data ->> 'text' as text from item_events where type = 'answered'");
    expect(said[0]!.text).toContain('memory://drop/drop-');
    for (const table of ['item_events', 'audit', 'secret_drops', 'notifications']) expect(Number((await t.ctx.db.query<{ n: string }>(`select count(*) as n from ${table} t where t::text like $1`, [`%${value}%`]))[0]!.n)).toBe(0);
    // When its time ends, the secret and its reader's access go.
    expect(await sweepDrops(ctx, ada.principal.orgId)).toBe(0);
    await t.ctx.db.query('update secret_drops set expires_at = now()');
    expect(await sweepDrops(ctx, ada.principal.orgId)).toBe(1);
    expect(drop.held.size).toBe(0);
  });

  test('the Inbox shows it under Do as a card of the work, and "I did it" with a note clears it', async () => {
    const { t, ada, session, runHeaders, item, desk, stage } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1', { words: 'build ADA-1', items: ['ADA-1'] });
    await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Delete the old snapshot by hand', needs: 'hands' }] }, 's1');
    await t.json('/api/v1/runs/beat', { method: 'POST', headers: { ...runHeaders, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({}) });
    const d = await desk('/inbox?tab=do');
    const row = d.desk.rows.find((r) => r.id === 'item:ADA-1')!;
    expect([row.lane, row.form]).toEqual(['do', 'question']);
    expect([d.desk.counts.do, d.desk.counts.answer]).toEqual([1, 0]);
    const s = (await stage('item:ADA-1'))!;
    if (s.form !== 'question') throw new Error(`the step drew as ${s.form}`);
    expect([s.ask, s.card.choices.map((c) => c.label)]).toEqual(['This step is yours to do.', ['I did it']]);
    const said = await t.json(s.card.api, { method: 'POST', headers: { ...t.made.browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ option: 'I did it', text: 'Deleted it; the disk has room now.' }) });
    expect(said.status).toBe(200);
    expect((await item('ADA-1')).questions).toEqual([]);
    expect((await desk('/inbox?tab=do')).desk.counts.do).toBe(0);
  });

  test('a job hands every step at once as one card, a button for each; a step after its person did the first ones says why it is late', async () => {
    const { t, ada, session, runHeaders, item, stage } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1', { words: 'build ADA-1', items: ['ADA-1'] });
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Sign in to the registry' }] }, 's0'))).message).toContain('says why only the person can do it');
    await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Sign in to the registry', needs: 'sign-in' }, { title: 'Publish the status edition', needs: 'act', act: 'status' }] }, 's1');
    await t.json('/api/v1/runs/beat', { method: 'POST', headers: { ...runHeaders, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({}) });
    const s = (await stage('item:ADA-1'))!;
    if (s.form !== 'question') throw new Error(`the steps drew as ${s.form}`);
    expect(s.card.steps?.map((x) => [x.text, x.needs, x.act?.act])).toEqual([
      ['**Sign in to the registry**', 'sign-in', undefined],
      ['**Publish the status edition**', 'act', 'status'],
    ]);
    // Each step ends by its own button; the card stays for the rest.
    const first = s.card.steps![0]!;
    expect((await t.json(s.card.api, { method: 'POST', headers: { ...t.made.browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ question: first.id, option: 'I did it' }) })).status).toBe(200);
    expect((await item('ADA-1')).questions.map((q) => q.text)).toEqual(['**Publish the status edition**']);
    // The same run comes back for one more: it says why it could not be known at the start, and the card shows it.
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Approve the firewall rule', needs: 'hands' }] }, 's2'))).message).toContain('say why this one could not be known then');
    await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Approve the firewall rule', needs: 'hands' }], late: 'The registry asked for it after the sign-in.' }, 's3');
    expect((await item('ADA-1')).questions.find((q) => q.text.includes('firewall'))?.late).toBe('The registry asked for it after the sign-in.');
    // The side that asked takes one step back by its title, the only name it ever saw; a wrong title is refused with the titles to pick from.
    expect((await refusal(withdrawQuestion(t.ctx, session, 'ADA-1', { note: 'Replaced.', question: 'Sign in' }, 'w0'))).message).toContain('"Publish the status edition"');
    expect((await withdrawQuestion(t.ctx, session, 'ADA-1', { note: 'Replaced by a new step.', question: 'publish the status edition' }, 'w1')).line).toBe('ADA-1 withdrew its step "Publish the status edition"; it stays in open');
    expect((await item('ADA-1')).questions.map((q) => q.text)).toEqual(['**Approve the firewall rule**']);
  });

  test('a Done when line for a person is refused, and the refusal names the step beside the question, the run wait, and the check level', async () => {
    const { t, ada } = await seeded();
    const e = await refusal(put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', body: '## Done when\n\n- (person) Run the setup script\n' }, 'p1'));
    expect(e.message).toContain('hand it to them as a step on the item (task)');
    expect(e.message).toContain('ask them a question');
    expect(e.message).toContain('waits-on run:');
    expect(e.message).toContain('check level');
  });

  test('an open step task from before becomes a card on its work in one pass, the work stops waiting on it, and the task is discarded', async () => {
    const { t, ada, session, item } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', owner: 'me' }, 'p1');
    const made = await put(t.ctx, session, { kind: 'ST', title: 'Swap the disk', owner: 'me', parent: 'ADA-1', body: 'Use bay two.' }, 'p2');
    await link(t.ctx, ada.principal, 'ADA-1', { rel: 'waits-on', target: made.key }, 'l1');
    // A task a person made for themselves is their own work, and stays.
    const own = await put(t.ctx, ada.principal, { kind: 'ST', title: 'Buy a spare disk', owner: 'me', parent: 'ADA-1' }, 'p3');
    await link(t.ctx, ada.principal, 'ADA-1', { rel: 'waits-on', target: own.key }, 'l2');
    expect(await retireStepTasks(t.ctx.db)).toBe(1);
    const work = await item('ADA-1');
    expect(work.questions.map((q) => [q.step, q.text, q.to])).toEqual([[true, '**Swap the disk**\n\nUse bay two.', [{ kind: 'user', id: ada.principal.userId }]]]);
    expect(work.links.filter((l) => l.rel === 'waits-on').map((l) => l.target)).toEqual([(await item(own.key)).id]);
    expect((await t.ctx.db.query<{ discarded: unknown }>('select discarded from item_rows where key = $1', [made.key]))[0]!.discarded).toBeTruthy();
    expect(await retireStepTasks(t.ctx.db)).toBe(0);
  });
});
