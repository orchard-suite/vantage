/** A step only a person can do is a card on the work it blocks, never an item of its own (VAN-3188): one press ends it, and the work goes on. */
import { describe, expect, test } from 'bun:test';
import { TEST_MODULE_ROLE, world } from '../testing.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { PageModel } from '../web/app-page.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import type { HttpError } from '../http.ts';
import type { DeskModel } from '../web/desk-model.ts';
import { actBody, type Act, type StageView } from '../web/desk-stage-model.ts';
import { findItem } from './access.ts';
import { cardOf } from './read.ts';
import { link, put, release } from './write.ts';
import { retireStepTasks } from './step-cards.ts';
import { claim } from './work.ts';
import { withdrawQuestion } from './questions.ts';
import { fileStep } from './step-ask.ts';
import { stepPass, steps, THINGS_EVENT } from './step-wake.ts';
import { read } from '../text/read.ts';
import { fileRecordConflict } from '../conflicts/records.ts';
import { memoryDrop } from '../drop/index.ts';
import { storeSecret, sweepDrops } from './step-secret.ts';

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop roadmap\nkind: { prefix: SR, name: Shop roadmap, base: roadmap-item, parts: [SW] }\nviews: []\n',
  'title: Tasks\nkind: { prefix: ST, name: Tasks, base: task }\nviews: []\n',
];

/** Why no machine can see a step, on the steps here that are not about a check. */
const UNSEEN = 'Only the build host shows it.';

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
  test('a step sends its person somewhere in Vantage and never says where', async () => {
    const { t, ada, session, item } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Sort the inbox', body: '## Done when\n- The test mail is gone.', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1');
    const step = (body: string) => ({ steps: [{ title: 'Set up one test mail', needs: 'sign-in' as const, because: 'Only they change that list.', body, blocks: 1, unseen: UNSEEN, verify: 'Run the sort and see the mail gone.' }] });
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', step('In Vantage, add one entry to the delete list.'), 's1'))).message).toContain('help/places');
    await fileStep(t.ctx, session, 'ADA-1', step('In Vantage, open your mail card and add one entry to Always delete.'), 's2');
    expect((await item('ADA-1')).questions[0]!.text).toContain('open [your mail card](http://hub.test/settings/sprout/mail) and add one entry to [Always delete](http://hub.test/settings/sprout/mail#c-delete)');
    expect((await read(t.ctx, session, ['help/places'])).text).toContain('(http://hub.test/settings/sprout/mail#c-delete)');
  });

  test('an agent hands it out as a card on the item, and files no item for it', async () => {
    const { t, ada, session, item } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', body: '## Done when\n- The build host builds.', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1');
    const count = async () => Number((await t.ctx.db.query<{ n: string }>('select count(*) as n from item_rows'))[0]!.n);
    const before = await count();
    const filed = await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Run the setup script elevated on the build host', body: 'Open a shell as an admin and run it.', needs: 'body', because: 'Only a person at the build host can do it.', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' }] }, 's1');
    expect(filed.line).toContain('they are one card on ADA-1, a row for each, with no item of their own');
    expect(await count()).toBe(before);
    const work = await item('ADA-1');
    expect(work.questions.map((q) => [q.step, q.asks, q.to, q.choices?.map((c) => c.label)])).toEqual([[true, 'yours', [{ kind: 'user', id: ada.principal.userId }], ['I did it', 'Not needed']]]);
    expect(work.questions[0]!.text).toBe('**Run the setup script elevated on the build host**\n\nOpen a shell as an admin and run it.');
    expect(work.links.some((l) => l.rel === 'waits-on')).toBe(false);
    const card = await cardOf(t.ctx, ada.principal, await findItem(t.ctx, ada.principal, 'ADA-1'));
    expect(card.turn).toContain('to do its step');
    // The card an agent reads carries the step whole, so an agent asked about the item can say what it wants.
    expect(card.asks).toEqual([`step "${work.questions[0]!.header}": **Run the setup script elevated on the build host**\n\nOpen a shell as an admin and run it.`]);
    // The same step again changes nothing; a step needs words.
    expect((await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Run the setup script elevated on the build host', body: 'Open a shell as an admin and run it.', needs: 'body', because: 'Only a person at the build host can do it.', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' }] }, 's2')).status).toBe('unchanged');
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: '  ', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' }] }, 's3'))).status).toBe(400);
    // A step its person does away from the card says where and how: a card that is only its heading leaves them nothing to do.
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Change two lines of your settings', needs: 'body', because: 'Only a person at the build host can do it.', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' }] }, 's4'))).message).toContain('where to do the act and how');
  });

  test('a step that names what its rulers are already asked in their Inbox is refused with the link, so a ruling is never a chore beside its own page', async () => {
    const { t, ada, session } = await seeded();
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    expect((await t.json(`/api/v1/workspaces/${ws}/registries`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ prefix: 'ARC', name: 'Architecture' }) })).status).toBe(201);
    const record = { category: 3, deciders: ['maintainers@example.com'], decidedOn: '2026-11-01', title: 'Reports get a copy of orders', context: 'Why.', decision: 'Orders are copied to the reports store each night.', consequences: 'What follows.', alternatives: [] };
    expect((await t.json('/api/v1/registries/ARC/decisions', { method: 'POST', headers: ada.headers, body: JSON.stringify(record) })).status).toBe(201);
    const head = { records: ['ARC-3001'], passages: [{ record: 'ARC-3001', quote: record.decision }], pick: { way: 'amend', old: record.decision, new: 'Reports read orders from the Shop API.', confidence: 'leaning' } };
    await fileRecordConflict(t.ctx, ada.principal, `---\n${JSON.stringify(head)}\n---\n\n## Why\n\nThe copy fails.\n\n## Evidence\n\nTwo outages.\n\n## Pick\n\nNo copy.\n\n## Against\n\nIt is built.\n`, 'api');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', body: '## Done when\n- The build host builds.', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1');
    // By its address, whatever the step says it needs; by its record, when the step says the act is the hub's own.
    const byAddress = await refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Close the challenge at conflicts/1', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' }] }, 's1'));
    expect(byAddress.status).toBe(409);
    expect(byAddress.message).toContain('http://hub.test/conflicts/1');
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Rule on the open challenge to ARC-3001', needs: 'act', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' }] }, 's2'))).message).toContain('http://hub.test/conflicts/1');
    // A step of their own hands that only mentions the record is theirs to do.
    expect((await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Sign in to the reports store ARC-3001 names, for ADA-1', needs: 'sign-in', because: 'No tool signs in there as them.', body: 'Sign in with your own account, then do it there.', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' }] }, 's3')).status).not.toBe('unchanged');
  });

  test('a secret typed for a step goes to the store for the asker alone, and nothing the hub keeps holds its value', async () => {
    const { t, ada, session, item } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', body: '## Done when\n- The build host builds.', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1');
    const step = { steps: [{ title: "Give the build host's deploy token", needs: 'secret' as const, blocks: 1 }] };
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
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', body: '## Done when\n- The build host builds.', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1', { words: 'build ADA-1', items: ['ADA-1'] });
    await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Delete the old snapshot by hand', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' }] }, 's1');
    await t.json('/api/v1/runs/beat', { method: 'POST', headers: { ...runHeaders, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({}) });
    const d = await desk('/inbox?tab=do');
    const row = d.desk.rows.find((r) => r.id === 'item:ADA-1')!;
    expect([row.lane, row.form]).toEqual(['do', 'question']);
    expect([d.desk.counts.do, d.desk.counts.answer]).toEqual([1, 0]);
    const s = (await stage('item:ADA-1'))!;
    if (s.form !== 'question') throw new Error(`the step drew as ${s.form}`);
    expect([s.ask, s.card.choices.map((c) => c.label)]).toEqual(['This step is yours to do.', ['I did it', 'Not needed']]);
    const said = await t.json(s.card.api, { method: 'POST', headers: { ...t.made.browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ option: 'I did it', text: 'Deleted it; the disk has room now.' }) });
    expect(said.status).toBe(200);
    expect((await item('ADA-1')).questions).toEqual([]);
    expect((await desk('/inbox?tab=do')).desk.counts.do).toBe(0);
  });

  test('a job hands every step at once as one card, a button for each; a step after its person did the first ones says why it is late', async () => {
    const { t, ada, session, runHeaders, item, stage } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', body: '## Done when\n- The build host builds.', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1', { words: 'build ADA-1', items: ['ADA-1'] });
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Sign in to the registry' }] }, 's0'))).message).toContain('says which presence only the person can give');
    await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Sign in to the registry', needs: 'sign-in', because: 'No tool signs in there as them.', body: 'Sign in with your own account, then do it there.', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' }, { title: 'Publish the status edition', needs: 'act', blocks: 1, act: 'status' }] }, 's1');
    await t.json('/api/v1/runs/beat', { method: 'POST', headers: { ...runHeaders, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({}) });
    const s = (await stage('item:ADA-1'))!;
    if (s.form !== 'question') throw new Error(`the steps drew as ${s.form}`);
    expect(s.card.steps?.map((x) => [x.text, x.needs, x.act?.act])).toEqual([
      ['**Sign in to the registry**\n\nSign in with your own account, then do it there.', 'sign-in', undefined],
      ['**Publish the status edition**', 'act', 'status'],
    ]);
    // Each step ends by its own button; the card stays for the rest.
    const first = s.card.steps![0]!;
    expect((await t.json(s.card.api, { method: 'POST', headers: { ...t.made.browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ question: first.id, option: 'I did it' }) })).status).toBe(200);
    expect((await item('ADA-1')).questions.map((q) => q.text)).toEqual(['**Publish the status edition**']);
    // The same run comes back for one more: it says why it could not be known at the start, and the card shows it.
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Approve the firewall rule', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' }] }, 's2'))).message).toContain('say why this one could not be known then');
    await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Approve the firewall rule', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' }], late: 'The registry asked for it after the sign-in.' }, 's3');
    expect((await item('ADA-1')).questions.find((q) => q.text.includes('firewall'))?.late).toBe('The registry asked for it after the sign-in.');
    // The side that asked takes one step back by its title, the only name it ever saw; a wrong title is refused with the titles to pick from.
    expect((await refusal(withdrawQuestion(t.ctx, session, 'ADA-1', { note: 'Replaced.', question: 'Sign in' }, 'w0'))).message).toContain('"Publish the status edition"');
    expect((await withdrawQuestion(t.ctx, session, 'ADA-1', { note: 'Replaced by a new step.', question: 'publish the status edition' }, 'w1')).line).toBe('ADA-1 withdrew its step "Publish the status edition"; it stays in open');
    expect((await item('ADA-1')).questions.map((q) => q.text)).toEqual(['**Approve the firewall rule**\n\nAt the build host, by hand.']);
  });

  test('a step the hub can see is never asked: one done already never reaches its person, a look ends one done later, and a look that says the same is kept once, and a check reads past the first page of a long text', async () => {
    const { t, ada, session, item, stage } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', body: '## Done when\n- The build host builds.', owner: 'me' }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Order the spare disk', body: '## Done when\n- The build host builds.', owner: 'me' }, 'p2');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1');
    // A step says how the hub can tell, or why no machine can: one with neither would ask a person what nobody checked.
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'File the order for the spare disk', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1 }] }, 's0'))).message).toContain('says how the hub can tell it is done');
    const filed = await fileStep(t.ctx, session, 'ADA-1', { steps: [
      { title: 'File the order for the spare disk', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, check: { hub: 'ADA-2', has: 'Order the spare disk', found: 'The order for the spare disk is filed.' } },
      { title: 'Say when the spare disk arrives', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, check: { hub: 'ADA-2', has: 'The spare disk arrived', found: 'The spare disk arrived.' } },
    ] }, 's1');
    expect(filed.line).toContain('found one already done, so it never asks: The order for the spare disk is filed.');
    expect((await item('ADA-1')).questions.map((q) => q.text)).toEqual(['**Say when the spare disk arrives**\n\nAt the build host, by hand.']);
    const s = (await stage('item:ADA-1'))!;
    if (s.form !== 'question') throw new Error(`the steps drew as ${s.form}`);
    expect(s.card.steps?.map((x) => x.look)).toEqual([{ state: 'not-yet' }]);
    expect(s.card.found).toEqual(['The order for the spare disk is filed.']);
    const look = async () => (await t.json('/api/v1/items/ADA-1/steps/look', { method: 'POST', headers: t.made.browser, body: JSON.stringify({ now: true }) })).body['found'];
    expect(await look()).toEqual([]);
    expect(await look()).toEqual([]);
    expect((await t.ctx.db.query("select 1 from item_events where type = 'checked' and not (data ->> 'pass')::boolean")).length).toBe(1);
    await put(t.ctx, ada.principal, { item: 'ADA-2', title: 'The spare disk arrived' }, 'p3');
    expect(await look()).toEqual(['The spare disk arrived.']);
    expect((await item('ADA-1')).questions).toEqual([]);
    const last = await t.ctx.db.query<{ data: Record<string, unknown>; by: string }>("select data, actor_kind as by from item_events where type = 'answered' order by position desc limit 1");
    expect(last[0]).toMatchObject({ data: { answer: 'The hub found it done', text: 'The spare disk arrived.' }, by: 'system' });
    // A step written before today's rules for words takes its proof when it is sent again as it stands: it is never asked a second time, and its run is not asked why it is late.
    await fileStep(t.ctx, session, 'ADA-1', { late: 'The host was swapped after the first steps.', steps: [{ title: 'Read the host log', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' }] }, 's2');
    const old = '**Read ADA-2 at https://host.example/logs**\n\nAt the build host, by hand.';
    await t.ctx.db.query("update item_rows set questions = jsonb_set(questions #- '{0,unseen}', '{0,text}', to_jsonb($1::text)) where key = 'ADA-1'", [old]);
    const again = await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Read ADA-2 at https://host.example/logs', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' }] }, 's3');
    expect(again.line).toContain('now says how the hub can tell');
    expect((await item('ADA-1')).questions.map((q) => [q.text, q.unseen])).toEqual([[old, UNSEEN]]);
    // A check reads the whole text, never only a read's first page or up to a line of its own that opens with dashes: words past either are still there, so a step that waits on their going is asked.
    await put(t.ctx, ada.principal, { item: 'ADA-2', body: `${'One line of the order.\n'.repeat(1500)}--- the old order ---\nThe old supplier is named here.` }, 'p4');
    const long = await fileStep(t.ctx, session, 'ADA-1', { late: 'The supplier changed after the first steps.', steps: [{ title: 'Take the old supplier off the order', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, check: { hub: 'ADA-2', lacks: 'The old supplier is named here', found: 'The old supplier is off the order.' } }] }, 's4');
    expect(long.line).not.toContain('already done');
    expect((await item('ADA-1')).questions.map((q) => q.text)).toContain('**Take the old supplier off the order**\n\nAt the build host, by hand.');
  });

  test('a step ends with nobody at its card: an event that names what its check watches looks now, the pass after a save looks at the rest, and each end is counted', async () => {
    const { t, ada, session, item } = await seeded();
    const org = ada.principal.orgId;
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', body: '## Done when\n- The build host builds.', owner: 'me' }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Order the spare disk', body: '## Done when\n- The build host builds.', owner: 'me' }, 'p2');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1');
    await fileStep(t.ctx, session, 'ADA-1', { steps: [
      { title: 'Put the disk key in the vault', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, check: { hub: 'ADA-2', has: 'The disk key is in', found: 'The disk key is in the vault.', watch: ['https://vault.example/secrets/disk-key'] } },
      { title: 'Bolt the rack', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, check: { hub: 'ADA-2', has: 'The rack is bolted', found: 'The rack is bolted.' } },
    ] }, 's1');
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json('/api/v1/apps', { method: 'POST', headers: ada.headers, body: JSON.stringify({ clientId: 'estate-forwarder', name: 'Forwarder', workspace: ws.slug, kinds: ['SW'] }) })).status).toBe(200);
    const forwarder = await t.connector('estate-forwarder', { roles: [TEST_MODULE_ROLE] });
    const changed = async (id: string, thing: string) => (await t.json('/api/v1/events', { method: 'POST', headers: { ...forwarder, 'content-type': 'application/cloudevents+json' }, body: JSON.stringify({ specversion: '1.0', id, source: 'app:estate-forwarder', type: THINGS_EVENT, time: '2026-12-01T10:00:00Z', datacontenttype: 'application/json', data: { things: [thing] } }) })).body;
    // An event is only a hint: the thing changed, the check does not pass yet, and the step stays.
    await put(t.ctx, ada.principal, { item: 'ADA-2', title: 'Order the spare disk today' }, 'p3');
    expect(await changed('e1', 'https://vault.example/secrets/disk-key/v1')).toMatchObject({ event: 'heard', steps: 1, found: 0 });
    expect(await changed('e2', 'https://vault.example/secrets/another')).toMatchObject({ steps: 0, found: 0 });
    await put(t.ctx, ada.principal, { item: 'ADA-2', title: 'The disk key is in' }, 'p4');
    expect(await changed('e3', 'https://vault.example/secrets/disk-key/v2')).toMatchObject({ steps: 1, found: 1 });
    expect((await item('ADA-1')).questions.map((q) => q.text)).toEqual(['**Bolt the rack**\n\nAt the build host, by hand.']);
    // A save on the hub wakes the pass for its organization, and the pass ends the step nobody opened.
    await put(t.ctx, ada.principal, { item: 'ADA-2', title: 'The rack is bolted' }, 'p5');
    await t.ctx.db.query("delete from jobs where kind = 'step-look'");
    const bound = async () => Number((await t.ctx.db.query<{ p: string }>('select max(position)::text as p from item_events'))[0]!.p);
    await steps.fold(t.ctx.db, 0, await bound());
    expect((await t.ctx.db.query("select 1 from jobs where kind = 'step-look' and org_id = $1", [org])).length).toBe(1);
    await stepPass(t.ctx, org, 'saved');
    expect((await item('ADA-1')).questions).toEqual([]);
    // The model keeps how each step ended, once however often a stretch is folded, and built again it holds the same.
    await steps.fold(t.ctx.db, 0, await bound());
    await steps.rebuild(t.ctx.db, await bound());
    expect(await t.ctx.db.query('select how, via, woke, user_id from step_ends order by position')).toEqual([{ how: 'found', via: 'hub', woke: 'event', user_id: ada.principal.userId }, { how: 'found', via: 'hub', woke: 'saved', user_id: ada.principal.userId }]);

    // A step the hub cannot read keeps the report on its row, once however often it is delivered, and the run that asked is told to try.
    await fileStep(t.ctx, session, 'ADA-1', { late: 'The vendor asked for a new key after the first steps.', steps: [{ title: 'Rotate the disk key', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.', watch: ['https://vault.example/secrets/disk-key'] }] }, 's2');
    expect(await changed('e4', 'https://vault.example/secrets/disk-key/v3')).toMatchObject({ steps: 1, found: 0, kept: 1 });
    expect(await changed('e4', 'https://vault.example/secrets/disk-key/v3')).toMatchObject({ steps: 1, kept: 0 });
    expect((await item('ADA-1')).questions[0]!.heard).toMatchObject({ by: 'Forwarder', thing: 'https://vault.example/secrets/disk-key/v3' });
    expect((await t.ctx.db.query("select 1 from item_events where type = 'noted' and data ->> 'to' = 'run-aaaa1111' and data ->> 'text' like '%\"done\": true%'")).length).toBe(1);
    // With its run gone, the session that waits is woken to try, and its wait holds: a try that fails is still woken by the answer.
    await release(t.ctx, session, 'ADA-1', undefined, 'r1');
    // A report that names the thing under a label, or with an escape in it, still names the thing.
    expect(await changed('e5', 'https://vault.example/secrets%2Fdisk-key?label=prod')).toMatchObject({ kept: 1 });
    expect(await item('ADA-1')).toMatchObject({ waiter: { run: 'run-aaaa1111' }, resume: { run: 'run-aaaa1111', woke: true } });
    // Only the side that asked ends it on its own try, and it is counted as its own sight after a report.
    const bea = await t.bearer('bea');
    expect((await refusal(withdrawQuestion(t.ctx, bea.principal, 'ADA-1', { question: 'Rotate the disk key', note: 'It works.', done: true }, 'w0'))).status).toBeGreaterThanOrEqual(403);
    await withdrawQuestion(t.ctx, session, 'ADA-1', { question: 'Rotate the disk key', note: 'The backup signed in with the new key.', done: true }, 'w1');
    expect((await item('ADA-1')).questions).toEqual([]);
    await steps.fold(t.ctx.db, 0, await bound());
    expect((await t.ctx.db.query('select how, via, woke from step_ends order by position desc limit 1'))[0]).toEqual({ how: 'tried', via: 'agent', woke: 'event' });
  });

  test('a check reads nothing its asker cannot: an address they cannot read is refused when the step is sent', async () => {
    const { t, ada } = await seeded();
    // Ada reads the shop's own space; Bo, who is no member of it, does not.
    const bo = await t.bearer('bo');
    const own = ((await t.json('/api/v1/workspaces', { headers: bo.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${own.slug}/documents`, { method: 'POST', headers: bo.headers, body: JSON.stringify({ yaml: 'title: Stock work\nkind: { prefix: SK, name: Stock work, base: work-item }\nviews: []\n' }) })).status).toBe(201);
    const made = await put(t.ctx, bo.principal, { kind: 'SK', title: 'Count the stock room', body: '## Done when\n- The build host builds.', owner: 'me' }, 'p1');
    const address = `${ada.principal.subject}/shop-work`;
    expect((await read(t.ctx, ada.principal, [address])).isError).toBeFalsy();
    const e = await refusal(fileStep(t.ctx, bo.principal, made.key, { steps: [{ title: 'Agree the shop work type', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, check: { hub: address, has: 'Shop work', found: 'The shop work type is agreed.' } }] }, 's1'));
    expect(e.message).toContain('which the hub cannot read as you');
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
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', body: '## Done when\n- The build host builds.', owner: 'me' }, 'p1');
    const made = await put(t.ctx, session, { kind: 'ST', title: 'Swap the disk', owner: 'me', parent: 'ADA-1', body: 'Use bay two.' }, 'p2');
    await link(t.ctx, ada.principal, 'ADA-1', { rel: 'waits-on', target: made.key }, 'l1');
    // A task a person made for themselves is their own work, and stays.
    const own = await put(t.ctx, ada.principal, { kind: 'ST', title: 'Buy a spare disk', body: '## Done when\n- The build host builds.', owner: 'me', parent: 'ADA-1' }, 'p3');
    await link(t.ctx, ada.principal, 'ADA-1', { rel: 'waits-on', target: own.key }, 'l2');
    expect(await retireStepTasks(t.ctx.db)).toBe(1);
    const work = await item('ADA-1');
    expect(work.questions.map((q) => [q.step, q.text, q.to])).toEqual([[true, '**Swap the disk**\n\nUse bay two.', [{ kind: 'user', id: ada.principal.userId }]]]);
    expect(work.links.filter((l) => l.rel === 'waits-on').map((l) => l.target)).toEqual([(await item(own.key)).id]);
    expect((await t.ctx.db.query<{ discarded: unknown }>('select discarded from item_rows where key = $1', [made.key]))[0]!.discarded).toBeTruthy();
    expect(await retireStepTasks(t.ctx.db)).toBe(0);
  });
});
