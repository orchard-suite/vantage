/** The live run on an item (VAN-3065): a runtime reports it as it goes, a note reaches it through the broker, a question offers answers, and a failed run asks for a person. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { BUNDLE_POLICY, HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { rebuild } from './store.ts';
import { move, note, put } from './write.ts';
import { claim } from './work.ts';
import { answerQuestion, ask } from './questions.ts';
import { actOnRun, reportRun } from './live-run.ts';
import { NOTE_MAX } from './state.ts';
import { read } from '../text/read.ts';
import { itemAgents } from '../web/item-runs-data.ts';
import { grantStanding } from './standing-write.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';

/** Choices of the chat's question shape, each with a line (VAN-3142). */
const choose = (...labels: string[]) => ({ header: 'A question', why: 'The work waits on it.', asks: 'choice' as const, choices: labels.map((label, i) => ({ label, line: `Pick ${label}.`, ...(i === 0 ? { pick: true, because: 'It is the safer path.' } : {}) })) });


const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const row = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'brief-writer', client: 'token' });
  /** The runtime, signed in as the template's agent. */
  const runtime: Principal = { ...ada.principal, agent: { id: row.id, label: 'brief-writer' }, surface: 'mcp' };
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'A brief for Example Ltd', owner: 'me' }, 'p1');
  await move(t.ctx, ada.principal, 'ADA-1', { to: 'doing' }, 'm1');
  return { ada, row, runtime };
}, { env: { BROKER: 'http', BROKER_CONFIG: JSON.stringify({ url: 'https://events.example.com/in', secret: 'broker-token' }) } });

async function seeded() {
  const t = await base();
  const { ada, row, runtime } = t.made;
  const item = async () => (await findItem(t.ctx, ada.principal, 'ADA-1')).item;
  const broker = () => t.ctx.db.query<{ type: string; data: Record<string, unknown> }>("select type, data from event_outbox where type like 'vantage.item.%' order by created_at, id");
  return { t, ada, runtime, agentId: row.id, item, broker };
}

describe('the live run on an item', () => {
  test('a runtime reports its start, steps, and end; the item folds the newest run and the broker hears each', async () => {
    const { t, ada, runtime, item, broker } = await seeded();
    expect((await refusal(reportRun(t.ctx, ada.principal, 'ADA-1', { event: 'started', runtime: 'graft', trigger: 'person' }, 'r0'))).status).toBe(403);
    expect((await reportRun(t.ctx, runtime, 'ADA-1', { event: 'started', run: 'g-7', runtime: 'graft', agent: 'brief-writer', stage: 'work', trigger: 'person' }, 'r1')).line).toBe('run g-7 started on ADA-1, round 1, work');
    expect((await refusal(reportRun(t.ctx, runtime, 'ADA-1', { event: 'stepped', run: 'g-6', step: 'read the files', status: 'done' }, 'r2'))).status).toBe(409);
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'stepped', run: 'g-7', step: 'read the files', status: 'done' }, 'r3');
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'stepped', run: 'g-7', step: 'write the brief', status: 'started', links: ['https://graft.example.com/runs/7'] }, 'r4');
    expect((await item()).live).toMatchObject({ run: 'g-7', runtime: 'graft', round: 1, step: 'write the brief', status: 'started', steps: 2, outcome: null });
    const ended = await reportRun(t.ctx, runtime, 'ADA-1', { event: 'ended', run: 'g-7', outcome: 'failed', retry: true, summary: 'The model refused the customer file.', evidence: [{ line: 'A brief exists', proof: [] }], cost: { amount: 0.4, currency: 'USD', tokens: 1200 } }, 'r5');
    expect(ended.line).toBe('run g-7 on ADA-1 ended failed; it asks for a person');
    expect((await item()).live).toMatchObject({ outcome: 'failed', retry: true, acted: null });
    expect((await refusal(reportRun(t.ctx, runtime, 'ADA-1', { event: 'ended', run: 'g-7', outcome: 'done' }, 'r6'))).message).toContain('already ended failed');
    // A new round counts on from the last.
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'started', run: 'g-8', runtime: 'graft', trigger: 'person' }, 'r7');
    expect((await item()).live).toMatchObject({ run: 'g-8', round: 2, steps: 0 });
    const heard = (await broker()).filter((e) => e.type.startsWith('vantage.item.run-'));
    expect(heard.map((e) => [e.type, e.data['run']])).toEqual([['vantage.item.run-started', 'g-7'], ['vantage.item.run-stepped', 'g-7'], ['vantage.item.run-stepped', 'g-7'], ['vantage.item.run-ended', 'g-7'], ['vantage.item.run-started', 'g-8']]);
    expect(heard[3]!.data).toMatchObject({ outcome: 'failed', retry: true });
    const { folded, stored } = await rebuild(t.ctx.db, (await item()).id);
    expect(folded).toEqual(stored!);
    // An agent reads the rounds as text, newest first.
    const text = (await read(t.ctx, ada.principal, ['ADA-1#runs'])).text;
    expect(text).toContain('ADA-1 runs: 2 rounds, newest first');
    expect(text).toContain('round 1, run g-7 on graft, brief-writer, stage work, by person');
    expect(text).toContain('  started write the brief (https://graft.example.com/runs/7)');
    expect(text).toContain('cost 0.40 USD, 1200 tokens');
    expect(text).toContain('  evidence: A brief exists: none yet');
    expect(text.indexOf('run g-8')).toBeLessThan(text.indexOf('run g-7'));
  });

  test('a note to the run goes to the one working it, or waits for the next round; the broker carries its addressee', async () => {
    const { t, ada, runtime, broker } = await seeded();
    expect((await note(t.ctx, ada.principal, 'ADA-1', 'Use the new logo.', 'n1', undefined, 'run')).line).toBe('noted on ADA-1, for the next round');
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'started', run: 'g-7', runtime: 'graft', trigger: 'person' }, 'r1');
    expect((await note(t.ctx, ada.principal, 'ADA-1', 'And the blue one.', 'n2', undefined, 'run')).line).toBe('noted on ADA-1, to run g-7');
    await note(t.ctx, ada.principal, 'ADA-1', 'A plain note.', 'n3');
    expect((await broker()).filter((e) => e.type === 'vantage.item.noted').map((e) => e.data['to'] ?? null)).toEqual(['next', 'g-7', null]);
  });

  test('a question offers answers; a person picks one, which clears it and leaves the item where it was', async () => {
    const { t, ada, runtime, agentId, item, broker } = await seeded();
    // The owner hands the item to the template's agent, whose run holds it while it asks.
    await put(t.ctx, ada.principal, { item: 'ADA-1', delegate: agentId }, 'd1');
    const run = { ...runtime, run: 'g-7' };
    await claim(t.ctx, run, 'ADA-1', undefined, 'c1');
    const state = (await item()).state;
    expect((await refusal(ask(t.ctx, run, 'ADA-1', 'Which logo?', 'a0', choose('Blue')))).message).toContain('2 to 8 choices');
    expect((await ask(t.ctx, run, 'ADA-1', 'Which logo?', 'a1', choose('Blue', 'Green'))).line).toBe(`ADA-1 asks a person: Blue, Green; it stays in ${state} and waits on their answer`);
    expect((await item()).questions).toHaveLength(1);
    expect((await refusal(answerQuestion(t.ctx, run, 'ADA-1', { option: 'Blue' }, 'q0'))).status).toBe(403);
    expect((await refusal(answerQuestion(t.ctx, ada.principal, 'ADA-1', { option: 'Red' }, 'q1'))).message).toContain('offers Blue, Green');
    expect((await answerQuestion(t.ctx, ada.principal, 'ADA-1', { option: 'Green', text: 'The one from spring.' }, 'q2')).line).toBe(`ADA-1 answered: Green; it stays in ${state}`);
    expect((await item()).state).toBe(state);
    expect((await item()).questions).toEqual([]);
    const said = (await broker()).filter((e) => e.type === 'vantage.item.asked' || e.type === 'vantage.item.answered').map((e) => e.data);
    const asked = (await item()).questions;
    expect(said.at(-2)).toMatchObject({ choices: [{ label: 'Blue', line: 'Pick Blue.' }, { label: 'Green', line: 'Pick Green.' }], run: 'g-7' });
    expect(said.at(-1)).toMatchObject({ question: said.at(-2)!['question'], answer: 'Green', text: 'The one from spring.' });
    expect(asked).toEqual([]);
    expect((await refusal(answerQuestion(t.ctx, ada.principal, 'ADA-1', { text: 'again' }, 'q3'))).status).toBe(409);
  });

  test('a failed run asks for a person, who retries, refines, or withdraws it once; each goes onto the broker', async () => {
    const { t, ada, runtime, item, broker } = await seeded();
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'started', run: 'g-7', runtime: 'graft', trigger: 'person' }, 'r1');
    expect((await refusal(actOnRun(t.ctx, ada.principal, 'ADA-1', 'retry', undefined, 'x0'))).message).toContain('still works');
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'ended', run: 'g-7', outcome: 'failed', retry: true }, 'r2');
    expect((await refusal(actOnRun(t.ctx, runtime, 'ADA-1', 'retry', undefined, 'x1'))).status).toBe(403);
    expect((await refusal(actOnRun(t.ctx, ada.principal, 'ADA-1', 'refine', undefined, 'x2'))).status).toBe(400);
    expect((await refusal(actOnRun(t.ctx, ada.principal, 'ADA-1', 'refine', 'w'.repeat(NOTE_MAX + 1), 'x2l'))).message).toStartWith(`this refinement is ${NOTE_MAX + 1} characters`);
    expect((await actOnRun(t.ctx, ada.principal, 'ADA-1', 'refine', 'Cite the contract, not the email.', 'x3')).line).toBe('run g-7 on ADA-1 refined, and retried');
    expect((await item()).live).toMatchObject({ outcome: 'failed', acted: 'refine' });
    expect((await refusal(actOnRun(t.ctx, ada.principal, 'ADA-1', 'withdraw', undefined, 'x4'))).message).toContain('already refined');
    const out = (await broker()).filter((e) => e.type === 'vantage.item.noted' || e.type === 'vantage.item.run-acted').map((e) => [e.type, e.data['to'] ?? e.data['act']]);
    // Both are written in one act, so the broker holds them in no set order between them.
    expect(out.map((x) => x.join(' ')).sort()).toEqual(['vantage.item.noted next', 'vantage.item.run-acted refine']);
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'started', run: 'g-8', runtime: 'graft', trigger: 'person' }, 'r3');
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'ended', run: 'g-8', outcome: 'budget' }, 'r4');
    expect((await actOnRun(t.ctx, ada.principal, 'ADA-1', 'withdraw', undefined, 'x5')).line).toBe('run g-8 on ADA-1 withdrawn');
  });

  test("the item page reads its rounds, the question it waits on, and what its agent's delegation lets it do", async () => {
    const { t, ada, runtime, agentId } = await seeded();
    const wsId = (await t.ctx.db.query<{ id: string }>('select workspace_id as id from items where key = $1', ['ADA-1']))[0]!.id;
    await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'shop', name: 'shop', kind: 'team', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
    await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'shop');
    await grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'shop', policy: ['link', 'status'], never: ['close'], ends: `${new Date().getUTCFullYear() + 1}-06-30` });
    await put(t.ctx, ada.principal, { item: 'ADA-1', delegate: agentId }, 'd1');
    const run = { ...runtime, run: 'g-7' };
    await claim(t.ctx, run, 'ADA-1', undefined, 'c1');
    await reportRun(t.ctx, run, 'ADA-1', { event: 'started', runtime: 'graft', trigger: 'person' }, 'r1');
    await ask(t.ctx, run, 'ADA-1', 'Which logo?', 'a1', choose('Blue', 'Green'));
    const f = await findItem(t.ctx, ada.principal, 'ADA-1');
    const got = await itemAgents(t.ctx, ada.principal, f, true);
    expect(got.runs.rounds.map((r) => r.run)).toEqual(['g-7']);
    expect(got.runs.question).toMatchObject({ id: expect.any(String), header: 'A question', why: 'The work waits on it.', text: 'Which logo?', choices: [{ label: 'Blue', line: 'Pick Blue.', pick: true, because: 'It is the safer path.' }, { label: 'Green', line: 'Pick Green.' }], multi: false });
    expect(got.delegation).toMatchObject({ agent: 'brief-writer', may: ['link items', expect.stringContaining('status update')], mayNot: [expect.stringContaining('close an item')] });
    expect(got.delegation!.href).toBe(`/agents/${agentId}/delegations/1`);
  });
  test("a run's end names one of its files as its summary page, which opens in place and runs nothing (VAN-3113)", async () => {
    const { t, ada, runtime } = await seeded();
    const page = '<!doctype html><title>Summary</title><style>p{color:teal}</style><p>Done.</p><img src="data:image/webp;base64,UklGRg==">';
    const attach = async (name: string, type: string, body: string): Promise<string> => {
      expect((await t.app.request(`/api/v1/items/ADA-1/files?name=${name}`, { method: 'POST', headers: { ...ada.headers, 'content-type': type, 'idempotency-key': name }, body })).status).toBe(200);
      return (await t.ctx.db.query<{ id: string }>('select id from item_files where name = $1', [name]))[0]!.id;
    };
    const summary = await attach('summary.html', 'text/html', page);
    const log = await attach('build.log', 'text/plain', 'ok');
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'started', run: 'g-9', runtime: 'graft', trigger: 'person' }, 's1');
    expect((await refusal(reportRun(t.ctx, runtime, 'ADA-1', { event: 'ended', run: 'g-9', outcome: 'done', files: [log], report: summary }, 's2'))).message).toContain("not one of the run's files");
    await reportRun(t.ctx, runtime, 'ADA-1', { event: 'ended', run: 'g-9', outcome: 'done', summary: 'Built it.', files: [summary, log], report: summary }, 's3');
    const f = await findItem(t.ctx, ada.principal, 'ADA-1');
    const runs = (await itemAgents(t.ctx, ada.principal, f, true)).runs;
    expect(runs.rounds[0]!.end).toMatchObject({ summary: 'Built it.', report: summary });
    expect((await read(t.ctx, ada.principal, ['ADA-1#runs'])).text).toContain(`report: ${summary}, its summary page`);
    // It opens under the bundle policy: its own styles and packed pictures, no script, no reach.
    const opened = await t.app.request(`/api/v1/items/ADA-1/files/${summary}/view`, { headers: ada.headers });
    expect(opened.status).toBe(200);
    expect(opened.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(opened.headers.get('content-security-policy')).toBe(BUNDLE_POLICY);
    expect(opened.headers.get('content-disposition')).toStartWith('inline');
    expect(await opened.text()).toBe(page);
    // It still downloads.
    expect((await t.app.request(`/api/v1/items/ADA-1/files/${summary}`, { headers: ada.headers })).headers.get('content-disposition')).toStartWith('attachment');
    // Any other file a browser draws opens in place too, and none of them can run as a page: script in a picture is sandboxed, and text is plain whatever it was sent as.
    const view = async (id: string): Promise<Response> => t.app.request(`/api/v1/items/ADA-1/files/${id}/view`, { headers: ada.headers });
    const type = async (id: string): Promise<(string | null)[]> => {
      const h = (await view(id)).headers;
      return [h.get('content-type'), h.get('content-security-policy'), h.get('x-content-type-options')];
    };
    const evil = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    expect(await type(log)).toEqual(['text/plain; charset=utf-8', BUNDLE_POLICY, 'nosniff']);
    expect(await type(await attach('board.svg', 'image/svg+xml', evil))).toEqual(['image/svg+xml', BUNDLE_POLICY, 'nosniff']);
    expect(await type(await attach('plan.xml', 'application/xhtml+xml', evil))).toEqual(['text/plain; charset=utf-8', BUNDLE_POLICY, 'nosniff']);
    expect(await type(await attach('guide.pdf', 'application/pdf', '%PDF-1.4'))).toEqual(['application/pdf', "frame-ancestors 'self'", 'nosniff']);
    // A file a browser cannot draw, or text too long to hold in a page, only downloads.
    expect((await view(await attach('pack.zip', 'application/zip', 'PK'))).status).toBe(415);
    expect((await view(await attach('long.log', 'text/plain', 'x'.repeat(1024 * 1024 + 1)))).status).toBe(415);
  });
});
