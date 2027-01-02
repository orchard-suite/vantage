/** The triage agent (VAN-3134): installed into a space, it does the whole triage; where it is not, nothing of triage shows. */
import { tell } from '../templates/fixture.ts';
import { describe, expect, test } from 'bun:test';
import { headVersionOf } from '../testing.ts';
import { jobsWorld, ran } from './fixture.ts';
import { endsPass } from './ends.ts';
import { changeInstall, holdWorkspace, installJob, removeInstall, switchInstall } from './install-write.ts';
import { changeRule, makeRule } from './rules.ts';
import { metered } from './view.ts';
import { liveInstalls } from './install.ts';
import { check, jobPass } from './fire.ts';
import { waitingOnMe } from '../tracking/mine.ts';
import { find } from '../tracking/read.ts';
import { findItem } from '../tracking/access.ts';
import { NOT_SOLVED, SOLVED } from '../tracking/hub-questions.ts';
import { helpGaps } from '../insights/help-gaps.ts';
import { helpGap } from '../insights/detectors/help-gap.ts';
import { runDetectors } from '../insights/run.ts';
import { put } from '../tracking/write.ts';
import { replaceScopes } from '../scopes/repo.ts';

const REQUESTS = 'title: Shop requests\nkind: { prefix: REQ, name: Shop requests, base: request }\nviews: []\n';
const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: agentic-work }\nviews: []\n';
const TRIAGE = { name: 'triage', title: 'Triage', version: 1, owner: 'lead@example.com', runs: 'workspace', tools: 'items: machine', model: 'claude-model', tested: 'passed' };

const requests = jobsWorld(async (t, { ada }) => {
  for (const yaml of [REQUESTS, WORK]) expect((await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'payments', name: 'Payments', kind: 'team', facets: [], profile: {}, topics: {} }]);
});

async function shop() {
  const s = await requests();
  await tell(s.t.ctx, s.ada.principal.orgId, TRIAGE);
  const as = (headers: Record<string, string>) => (method: string, path: string, body?: unknown) => s.t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const bob = as(s.bob.headers);
  const card = async (key: string) => (await bob('GET', `/items/${key}`)).body['card'] as { state: string; moves: string[]; turn?: string; labels: Record<string, unknown> };
  const waits = async () => (await waitingOnMe(s.t.ctx, s.bob.principal, 20)).why;
  const org = s.ada.principal.orgId;
  return { ...s, as, bob, principal: s.bob.principal, card, waits, org };
}

/** The template's agent, signed in by its installs token for one install. */
async function agentOf(s: Awaited<ReturnType<typeof shop>>, install: string) {
  const minted = await s.t.json('/api/v1/tokens', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ name: 'triage', kind: 'automation', workspace: 'installs', role: 'author', agent: 'triage' }) });
  expect(minted.status).toBe(201);
  return s.as({ authorization: `Bearer ${minted.body['token'] as string}`, 'x-vantage-install': install });
}

describe('the triage agent', () => {
  test('where none is installed, nothing of triage shows, and a person accepts straight from new', async () => {
    const s = await shop();
    await s.bob('PUT', '/items', { kind: 'REQ', title: 'A price feed for the shop', owner: 'me' });
    const c = await s.card('REQ-1');
    expect(c.moves.join('; ')).not.toContain('triage');
    expect(c.moves.join('; ')).toContain('accept → accepted');
    expect((await s.waits())['REQ-1']).toEqual(['accept', 'resolve', 'duplicate', 'decline']);
    const refused = await s.bob('POST', '/items/REQ-1/move', { to: 'triaging' });
    expect(refused.status).toBe(409);
    expect(refused.body['error']).toContain('VAN-3134');
    // Accepting names the work it became (VAN-3155).
    expect((await s.bob('POST', '/items/REQ-1/move', { to: 'accepted', note: 'It fits the shop roadmap.' })).body['error']).toContain('the work it became');
    const work = (await s.bob('PUT', '/items', { kind: 'SW', title: 'Feed prices to the shop' })).body['key'] as string;
    expect((await s.bob('POST', `/items/${work}/links`, { rel: 'came-from', target: 'REQ-1' })).status).toBe(200);
    expect((await s.bob('POST', '/items/REQ-1/move', { to: 'accepted', note: 'It fits the shop roadmap.' })).status).toBe(200);
    expect((await s.card('REQ-1')).state).toBe('accepted');
  });

  test('a person sends a request with one press; it waits on the agent, which triages it, and no person may', async () => {
    const s = await shop();
    const triage = await installJob(s.t.ctx, s.ada.principal, { workspace: 'shop-floor', template: 'triage', trigger: { on: 'triage' } });
    await switchInstall(s.t.ctx, s.ada.principal, triage.id, true);
    await jobPass(s.t.ctx, s.org);
    await s.bob('PUT', '/items', { kind: 'REQ', title: 'A price feed for the shop', owner: 'me' });
    expect((await s.card('REQ-1')).moves).toContain('triage → triaging');
    expect((await s.waits())['REQ-1']).toContain('triage');
    expect((await s.bob('POST', '/items/REQ-1/move', { to: 'triaging' })).status).toBe(200);
    const sent = await s.card('REQ-1');
    expect(sent.turn).toContain('the triage agent');
    expect(await s.waits()).not.toHaveProperty('REQ-1');
    // The press fires the agent.
    expect((await jobPass(s.t.ctx, s.org)).checks).toBe(1);
    const [queued] = await s.t.ctx.db.query<{ payload: Record<string, unknown> }>("select payload from jobs where kind = 'job-check' and state = 'queued' and payload ? 'items'");
    expect(await check(s.t.ctx, queued!.payload, s.org)).toMatchObject({ install: triage.id });
    const [fire] = await s.t.ctx.db.query<{ event: { data: { trigger: unknown } } }>('select event from job_fires');
    expect(fire!.event.data.trigger).toMatchObject({ on: 'item', items: 1, first: 'REQ-1' });
    // Only the agent makes the triage move.
    const bobs = await s.bob('POST', '/items/REQ-1/move', { to: 'triaged' });
    expect(bobs.status).toBe(409);
    expect(bobs.body['error']).toContain('is for job');
    const agent = await agentOf(s, triage.id);
    const put = await agent('PUT', '/items', { item: 'REQ-1', scope: 'payments', labels: { size: 'small', priority: 'high' } });
    expect(put.body['line']).toBe('saved REQ-1 (labels, scope)');
    // It says what kind of ask it is before it leaves triage.
    expect((await agent('POST', '/items/REQ-1/move', { to: 'triaged', note: 'No type yet.' })).status).toBe(409);
    await agent('PUT', '/items', { item: 'REQ-1', labels: { type: 'change' } });
    const moved = await agent('POST', '/items/REQ-1/move', { to: 'triaged', note: 'One feed, read once a day; prices are the payments team\'s.' });
    expect(moved.status).toBe(200);
    expect(await s.card('REQ-1')).toMatchObject({ state: 'triaged', labels: { size: 'small', type: 'change', priority: 'high' } });
  });

  test('the agent asks its asker and stops; the answer sends the request to it again, still in triaging (VAN-3137)', async () => {
    const s = await shop();
    const triage = await installJob(s.t.ctx, s.ada.principal, { workspace: 'shop-floor', template: 'triage', trigger: { on: 'triage' } });
    await switchInstall(s.t.ctx, s.ada.principal, triage.id, true);
    await jobPass(s.t.ctx, s.org);
    await s.bob('PUT', '/items', { kind: 'REQ', title: 'A price feed for the shop', owner: 'me' });
    await s.bob('POST', '/items/REQ-1/move', { to: 'triaging' });
    expect((await jobPass(s.t.ctx, s.org)).checks).toBe(1);
    await s.t.ctx.db.query("delete from jobs where kind = 'job-check'");
    const agent = await agentOf(s, triage.id);
    const asked = await agent('POST', '/items/REQ-1/move', { ask: '**Which prices does the feed carry?** Sale prices, or the list price too.', asks: 'yours', header: 'A question', why: 'The work waits on it.', words: true });
    expect(asked.body['line']).toBe('REQ-1 asks a person; it stays in triaging and waits on their answer');
    // It waits on its asker now, and the pass sends the agent nothing.
    expect((await s.waits())['REQ-1']).toEqual(['answer its question']);
    expect((await jobPass(s.t.ctx, s.org)).checks).toBe(0);
    expect((await s.bob('POST', '/items/REQ-1/answer', { text: 'Both.' })).status).toBe(200);
    expect((await s.card('REQ-1')).state).toBe('triaging');
    expect((await jobPass(s.t.ctx, s.org)).checks).toBe(1);
  });

  test('a request by mail holds a made-up value, or one its words lack is refused, hidden, or never cleared (VAN-3163)', async () => {
    const s = await shop();
    const yaml = `title: Shop requests
kind:
  prefix: REQ
  name: Shop requests
  base: request
  labels: [{ name: store, type: choice, required: true, choices: [north, south] }, { name: till_number, type: number }, { name: approver, type: text }]
  types: [{ name: broken-till, nature: problem, asks: [store, till_number] }, { name: access, nature: change, asks: [store, approver], approvers: ["label:approver"] }]
views: []
`;
    expect((await s.t.json('/api/v1/workspaces/shop-floor/documents/shop-requests', { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ yaml, expectedVersion: await headVersionOf(s.t, 'shop-floor', 'shop-requests') }) })).status).toBe(200);
    const triage = await installJob(s.t.ctx, s.ada.principal, { workspace: 'shop-floor', template: 'triage', trigger: { on: 'triage' } });
    await switchInstall(s.t.ctx, s.ada.principal, triage.id, true);
    const agent = await agentOf(s, triage.id);
    const mail = async (title: string) => (await put(s.t.ctx, s.principal, { kind: 'REQ', title, body: 'The till at the north store is stuck.', copied: true, mailed: true }, title)).key!;
    const look = async (key: string) => ((await s.bob('GET', `/items/${key}`)).body['card'] as { look?: { name: string }[] }).look?.map((b) => b.name);
    const listed = async () => (await find(s.t.ctx, s.principal, { kinds: ['REQ'], fact: 'needs-look' })).rows.map((r) => [r.key, r.queue?.look]);

    // What the mail did not say is blank, a label every other filing must name too.
    const till = await mail('The till is stuck');
    expect((await s.card(till)).labels).toEqual({});
    expect(await listed()).toEqual([]);
    await agent('PUT', '/items', { item: till, labels: { type: 'broken-till', store: 'north' } });
    expect(await look(till)).toEqual(['till_number']);
    expect(await listed()).toEqual([[till, ['Till number']]]);
    expect(JSON.stringify((await s.bob('GET', `/text/read?address=${till}`)).body)).toContain('blank: till_number (Till number)');

    // Mail that names nobody to approve it takes its type all the same; a name nobody has is still refused.
    const key = await mail('A key to the store');
    expect((await agent('PUT', '/items', { item: key, labels: { type: 'access', store: 'north' } })).status).toBe(201);
    expect(await look(key)).toEqual(['approver']);
    expect((await s.bob('PUT', '/items', { item: key, labels: { approver: 'nobody@example.com' } })).status).toBe(400);

    // A person fills the last blank, and it needs no look.
    await s.bob('PUT', '/items', { item: till, labels: { till_number: 0 } });
    expect(await look(till)).toBeUndefined();
    expect((await listed()).map(([k]) => k)).toEqual([key]);
    // Whoever picked the type on a form left a field out on purpose.
    const form = (await s.bob('PUT', '/items', { kind: 'REQ', title: 'Another till', labels: { type: 'broken-till', store: 'south' } })).body['key'] as string;
    expect(await look(form)).toBeUndefined();
  });

  test("a triage run reads, never writes, the spaces its asker opens, and never one they cannot or a restricted one (VAN-3189)", async () => {
    const s = await shop();
    const triage = await installJob(s.t.ctx, s.ada.principal, { workspace: 'shop-floor', template: 'triage', trigger: { on: 'triage' } });
    await switchInstall(s.t.ctx, s.ada.principal, triage.id, true);
    await jobPass(s.t.ctx, s.org);
    await s.bob('PUT', '/items', { kind: 'REQ', title: 'A price feed for the shop', owner: 'me' });
    await s.bob('POST', '/items/REQ-1/move', { to: 'triaging' });
    await jobPass(s.t.ctx, s.org);
    const [queued] = await s.t.ctx.db.query<{ payload: Record<string, unknown> }>("select payload from jobs where kind = 'job-check' and state = 'queued' and payload ? 'items'");
    await check(s.t.ctx, queued!.payload, s.org);
    const [fire] = await s.t.ctx.db.query<{ run: string }>('select run from job_fires');
    const space = async (slug: string, bobRole: string | null, level?: string) => {
      expect((await s.t.json('/api/v1/workspaces', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ name: slug, slug }) })).status).toBe(201);
      if (bobRole) await s.t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) select $1, w.org_id, w.id, $2, 'user', g.subject_id from workspaces w, grants g where w.slug = $3 and g.id = 'g-bob'", [`g-${slug}`, bobRole, slug]);
      if (level) await s.t.ctx.db.query('update workspaces set level = $1 where slug = $2', [level, slug]);
    };
    await space('payments-records', 'author');
    await space('ledger', null);
    await space('vault', 'author', 'restricted');
    const minted = await s.t.json('/api/v1/tokens', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ name: 'triage', kind: 'automation', workspace: 'installs', role: 'author', agent: 'triage' }) });
    const token = minted.body['token'] as string;
    const run = s.as({ authorization: `Bearer ${token}`, 'x-vantage-install': triage.id, 'x-vantage-run': fire!.run });
    expect((await run('GET', '/workspaces/payments-records/documents')).status).toBe(200);
    expect((await run('POST', '/workspaces/payments-records/documents', { yaml: 'title: Notes\nviews: []\n' })).status).toBe(403);
    expect((await run('GET', '/workspaces/ledger/documents')).status).not.toBe(200);
    expect((await run('GET', '/workspaces/vault/documents')).status).not.toBe(200);
    // Outside a triage run the same token reaches its install's space alone.
    const plain = s.as({ authorization: `Bearer ${token}`, 'x-vantage-install': triage.id });
    expect((await plain('GET', '/workspaces/payments-records/documents')).status).not.toBe(200);
  });

  test('an install that triages by itself is sent each new request, and turned off it gives them back', async () => {
    const s = await shop();
    const triage = await installJob(s.t.ctx, s.ada.principal, { workspace: 'shop-floor', template: 'triage', trigger: { on: 'triage', itself: true } });
    await switchInstall(s.t.ctx, s.ada.principal, triage.id, true);
    expect(await jobPass(s.t.ctx, s.org)).toEqual({ read: 0, checks: 0 });
    // A request filed after the install queues the pass, and the first pass sends it.
    await s.t.ctx.db.query("delete from jobs where kind = 'job-pass'");
    await s.bob('PUT', '/items', { kind: 'REQ', title: 'Show the sale price', owner: 'me' });
    expect(await s.t.ctx.db.query("select 1 from jobs where kind = 'job-pass' and state = 'queued'")).toHaveLength(1);
    expect((await jobPass(s.t.ctx, s.org)).checks).toBe(1);
    expect((await s.card('REQ-1')).state).toBe('triaging');
    expect(await s.waits()).not.toHaveProperty('REQ-1');
    // One another space sends on is new here, so it goes to triage as if it were filed here.
    const ada = s.as(s.ada.headers);
    await ada('POST', '/workspaces', { name: 'Depot' });
    await ada('POST', '/workspaces/depot/documents', { yaml: 'title: Depot requests\nkind: { prefix: DEP, name: Depot requests, base: request }\nviews: []\n' });
    await s.bob('PUT', '/items', { kind: 'DEP', title: 'Show the price without tax' });
    await jobPass(s.t.ctx, s.org);
    expect((await ada('PUT', '/items', { item: 'DEP-1', kind: 'shop-floor' })).body['key']).toBe('REQ-2');
    await jobPass(s.t.ctx, s.org);
    expect((await s.card('REQ-2')).state).toBe('triaging');
    await switchInstall(s.t.ctx, s.ada.principal, triage.id, false);
    const back = await s.card('REQ-1');
    expect(back.state).toBe('new');
    expect(back.moves.join('; ')).not.toContain('triage');
    const [note] = await s.t.ctx.db.query<{ note: string }>("select data->>'note' as note from item_events where type = 'moved' order by position desc limit 1");
    expect(note!.note).toBe('The triage agent was turned off, so this comes back to be worked here.');
    // Removed, the same: what waits on it comes back.
    await switchInstall(s.t.ctx, s.ada.principal, triage.id, true);
    await s.bob('POST', '/items/REQ-1/move', { to: 'triaging' });
    await removeInstall(s.t.ctx, s.ada.principal, triage.id);
    expect((await s.card('REQ-1')).state).toBe('new');
  });

  test("the hub's own answer rests on words no help page has, goes out twice, closes the request, or leaves the page it lacked unsaid (VAN-3155)", async () => {
    const s = await shop();
    const ada = s.as(s.ada.headers);
    const yaml = `title: Shop requests
kind:
  prefix: REQ
  name: Shop requests
  base: request
  types: [{ name: how-to, nature: question, answers: true }, { name: policy, nature: question }]
views: []
`;
    expect((await ada('PUT', '/workspaces/shop-floor/documents/shop-requests', { yaml: yaml.replace('nature: question, answers', 'nature: problem, answers'), expectedVersion: await headVersionOf(s.t, 'shop-floor', 'shop-requests') })).status).toBe(400);
    expect((await ada('PUT', '/workspaces/shop-floor/documents/shop-requests', { yaml, expectedVersion: await headVersionOf(s.t, 'shop-floor', 'shop-requests') })).status).toBe(200);
    const help = ((await ada('POST', '/workspaces/shop-floor/documents', { yaml: 'title: Shop help\nviews:\n  - { id: refunds, kind: doc, title: Refunds, file: pages/refunds.md }\n', pages: { 'pages/refunds.md': '# Refunds\n\nA refund takes **five working days** to reach a card.\n' } })).body['document'] as { slug: string }).slug;
    const team = ((await ada('POST', '/workspaces/shop-floor/documents', { yaml: 'title: Team notes\nviews:\n  - { id: till, kind: doc, title: Till, file: pages/till.md }\n', pages: { 'pages/till.md': '# Till\n\nThe till opens with the blue key behind the desk.\n' } })).body['document'] as { slug: string }).slug;
    expect((await ada('PATCH', '/workspaces/shop-floor', { settings: { help } })).status).toBe(200);
    const triage = await installJob(s.t.ctx, s.ada.principal, { workspace: 'shop-floor', template: 'triage', trigger: { on: 'triage', itself: true } });
    await switchInstall(s.t.ctx, s.ada.principal, triage.id, true);
    await jobPass(s.t.ctx, s.org);
    const cy = s.as(s.cy.headers);
    const file = async (title: string) => (await cy('PUT', '/items', { kind: 'REQ', title, labels: { type: 'how-to' } })).body['key'] as string;
    const key = await file('When does my refund reach my card?');
    await jobPass(s.t.ctx, s.org);
    expect((await s.card(key)).state).toBe('triaging');
    const agent = await agentOf(s, triage.id);
    const page = `shop-floor/${help}/pages/refunds.md`;
    const answer = (k: string, text: string, from: { page: string; quote: string }) => agent('POST', `/items/${k}/notes`, { text, answerFrom: [from] });
    const good = { page, quote: 'A refund takes five working days to reach a card.' };

    // Nothing the help pages do not say goes out: not the team's page, and not words the agent made up.
    expect((await answer(key, 'Use the blue key.', { page: `shop-floor/${team}/pages/till.md`, quote: 'The till opens with the blue key' })).status).toBe(400);
    expect((await answer(key, 'Two days.', { page, quote: 'A refund takes two working days' })).status).toBe(400);
    expect((await ada('POST', `/items/${key}/notes`, { text: 'Five days.', answerFrom: [good] })).status).toBe(400);
    await agent('PUT', '/items', { item: key, labels: { type: 'policy' } });
    expect((await answer(key, 'Five days.', good)).status).toBe(403);
    await agent('PUT', '/items', { item: key, labels: { type: 'how-to' } });

    const sent = await answer(key, 'Your refund reaches your card in five working days.', good);
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const open = await s.card(key);
    expect(open.state).toBe('new');
    // Its team takes it meanwhile: the request waits on them, and the ask whether it solved it holds nothing.
    expect(open.turn).not.toContain('cy@');
    expect((await find(s.t.ctx, s.principal, { kinds: ['REQ'], fact: 'waiting' })).rows).toEqual([]);
    const publics = async (k: string) => (await s.t.ctx.db.query<{ text: string }>("select e.data ->> 'text' as text from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'noted' and e.data ->> 'audience' = 'public' order by e.position", [k])).map((r) => r.text);
    expect(await publics(key)).toHaveLength(1);
    expect((await publics(key))[0]).toContain(`/${help}`);
    // It waits for a person or its asker's yes: the agent is not sent it again.
    expect((await answer(key, 'Your refund reaches your card in five working days.', good)).status).toBe(409);
    await jobPass(s.t.ctx, s.org);
    expect((await s.card(key)).state).toBe('new');
    expect((await cy('POST', `/items/${key}/answer`, { option: SOLVED })).status).toBe(200);
    expect((await s.card(key)).state).toBe('resolved');

    // The one it could not answer, and the one it answered wrong, each name the page to write once a person answers.
    const gaps = async () => (await helpGaps(s.t.ctx.db, s.org, new Date())).map((g) => g.asked.map((a) => a.key));
    const lost = await file('Where is the key for the old till?');
    const again = await file('Where is the key for the till?');
    const wrong = await file('Do gift cards expire?');
    await jobPass(s.t.ctx, s.org);
    for (const k of [lost, again]) expect((await agent('POST', `/items/${k}/move`, { to: 'new', note: 'No help page answers it.' })).status).toBe(200);
    expect((await answer(wrong, 'Five days.', good)).status).toBe(200);
    expect((await cy('POST', `/items/${wrong}/answer`, { option: NOT_SOLVED })).status).toBe(200);
    expect((await s.card(wrong)).state).toBe('new');
    // The asker hears of each answer once, and a no reaches the team that now owes them one.
    const heard = async (who: { principal: { userId: string } }, like: string) => (await s.t.ctx.db.query<{ title: string }>('select title from notifications where user_id = $1 and title like $2 order by created_at', [who.principal.userId, like])).map((n) => n.title);
    expect(await heard(s.cy, '%')).toEqual(['REQ-1 has an answer: When does my refund reach my card?', 'REQ-4 has an answer: Do gift cards expire?']);
    expect(await heard(s.ada, 'The asker answered%')).toEqual(['The asker answered on REQ-4: Do gift cards expire?']);
    expect(await gaps()).toEqual([]);
    for (const k of [lost, again, wrong]) expect((await s.bob('POST', `/items/${k}/notes`, { text: 'Ask at the front desk.', audience: 'public' })).status).toBe(200);
    expect(await gaps()).toEqual([[lost, again], [wrong]]);
    await runDetectors(s.t.ctx, s.org, 'event', [helpGap]);
    const raised = await s.t.ctx.db.query<{ title: string; slug: string }>("select i.title, w.slug from items i join workspaces w on w.id = i.workspace_id where i.labels ->> 'detector' = 'help-gap' order by i.key");
    expect(raised).toEqual([{ title: 'Help page to write: Where is the key for the old till?', slug: 'shop-floor' }, { title: 'Help page to write: Do gift cards expire?', slug: 'shop-floor' }]);
    // A person who sends the page shows the question has one.
    await s.bob('POST', `/items/${wrong}/notes`, { text: `It is on [Refunds](/w/${page}).`, audience: 'public' });
    expect(await gaps()).toEqual([[lost, again]]);
  });

  test('turned on, set to triage by itself, or let run again, it takes the requests already waiting, and leaves one it handed back (VAN-3134)', async () => {
    const s = await shop();
    const { db } = s.t.ctx;
    const file = (as: typeof s.bob, title: string) => as('PUT', '/items', { kind: 'REQ', title, owner: 'me' });
    const states = async () => (await db.query<{ state: string }>('select state from items order by created_at')).map((r) => r.state);
    /** Runs the look at what waited, as the worker would, and answers where each request sits. */
    const looked = async () => {
      const [q] = await db.query<{ payload: Record<string, unknown> }>("delete from jobs where kind = 'job-check' and state = 'queued' and payload ? 'waiting' returning payload");
      if (q) await check(s.t.ctx, q.payload, s.org);
      return states();
    };
    await file(s.bob, 'A price feed for the shop');
    await file(s.bob, 'Tags on shelf pages');
    const triage = await installJob(s.t.ctx, s.ada.principal, { workspace: 'shop-floor', template: 'triage', trigger: { on: 'triage' } });
    const flip = (on: boolean) => switchInstall(s.t.ctx, s.ada.principal, triage.id, on);
    // Waiting for a press, it takes only what was asked from outside the team.
    await flip(true);
    expect(await looked()).toEqual(['new', 'new']);
    await db.query("update item_rows set asker_id = $1 where key = 'REQ-2'", [s.cy.principal.userId]);
    await flip(false);
    await flip(true);
    expect(await looked()).toEqual(['new', 'triaging']);
    // Set to triage by itself, it takes the rest, and its run is on the way with no pass to read the events.
    await changeInstall(s.t.ctx, s.ada.principal, triage.id, { trigger: { on: 'triage', itself: true } });
    expect(await looked()).toEqual(['triaging', 'triaging']);
    expect(await db.query("select 1 from jobs where kind = 'job-check' and state = 'queued' and payload ? 'items'")).toHaveLength(1);
    // The agent hands one back. Off, the hub gives back the other; on, only that one goes again.
    const agent = await agentOf(s, triage.id);
    expect((await agent('POST', '/items/REQ-1/move', { to: 'new', note: 'Which prices it means is not said.' })).status).toBe(200);
    await flip(false);
    expect(await states()).toEqual(['new', 'new']);
    await flip(true);
    expect(await looked()).toEqual(['new', 'triaging']);
    // A look that comes after the space's jobs were stopped takes nothing, and comes again when they run.
    await file(s.bob, 'Show the sale price');
    await holdWorkspace(s.t.ctx, s.ada.principal, 'shop-floor', true);
    await flip(true);
    expect(await looked()).toEqual(['new', 'triaging', 'new']);
    await holdWorkspace(s.t.ctx, s.ada.principal, 'shop-floor', false);
    expect(await looked()).toEqual(['new', 'triaging', 'triaging']);
  });

  /** Two requests with the agent, and what its queued check, its runs, and their ends do to them. */
  async function twoWait() {
    const s = await shop();
    const triage = await installJob(s.t.ctx, s.ada.principal, { workspace: 'shop-floor', template: 'triage', trigger: { on: 'triage' } });
    await switchInstall(s.t.ctx, s.ada.principal, triage.id, true);
    await jobPass(s.t.ctx, s.org);
    for (const title of ['A price feed for the shop', 'Tags on shelf pages']) await s.bob('PUT', '/items', { kind: 'REQ', title, owner: 'me' });
    for (const key of ['REQ-1', 'REQ-2']) await s.bob('POST', `/items/${key}/move`, { to: 'triaging' });
    await jobPass(s.t.ctx, s.org);
    const minted = await s.t.json('/api/v1/tokens', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ name: 'triage', kind: 'automation', workspace: 'installs', role: 'author', agent: 'triage' }) });
    const queued = async () => (await s.t.ctx.db.query<{ payload: Record<string, unknown> }>("select payload from jobs where kind = 'job-check' and state = 'queued' and payload ? 'items'"))[0]?.payload;
    /** Runs the queued check as the worker would. */
    const fire = async () => {
      const payload = await queued();
      expect(payload).toBeDefined();
      await s.t.ctx.db.query("delete from jobs where kind = 'job-check'");
      return check(s.t.ctx, payload!, s.org);
    };
    const as = (run: string) => s.as({ authorization: `Bearer ${minted.body['token'] as string}`, 'x-vantage-install': triage.id, 'x-vantage-run': run });
    const end = async (run: string, state: 'done' | 'failed') => {
      await ran(s.t.ctx.db, { install: triage.id, run, state, cost: 0.1 });
      await endsPass(s.t.ctx, s.org);
    };
    const states = async () => [(await s.card('REQ-1')).state, (await s.card('REQ-2')).state];
    const lastNote = async (key: string) => (await s.t.ctx.db.query<{ note: string }>("select e.data->>'note' as note from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'moved' order by e.position desc limit 1", [key]))[0]!.note;
    return { ...s, triage, queued, fire, as, end, states, lastNote };
  }

  test('a request its run left behind goes to a new run, and back to people once two runs got to it and left it', async () => {
    const s = await twoWait();
    // The first run ends on a refused write, having sorted nothing.
    await s.end((await s.fire()).run!, 'failed');
    expect(await s.states()).toEqual(['triaging', 'triaging']);
    // The second passes over REQ-1 and sorts REQ-2.
    const second = (await s.fire()).run!;
    expect((await s.as(second)('POST', '/items/REQ-2/move', { to: 'new', note: 'Which shelf pages it means is not said.' })).status).toBe(200);
    expect(await s.states()).toEqual(['triaging', 'new']);
    await s.end(second, 'done');
    expect(await s.states()).toEqual(['new', 'new']);
    expect(await s.lastNote('REQ-1')).toBe('The triage agent tried this 2 times and could not sort it, so this comes back to be worked here.');
    expect(await s.lastNote('REQ-2')).toBe('Which shelf pages it means is not said.');
    expect(await s.queued()).toBeUndefined();
  });

  test('a request a run never got to keeps its tries, and one a newer run holds is left to that run', async () => {
    const s = await twoWait();
    const first = (await s.fire()).run!;
    // REQ-1 goes round again while the first run works, so a second run is handed both.
    await s.as(first)('POST', '/items/REQ-1/move', { to: 'new', note: 'Which feed it means is not said.' });
    await s.bob('POST', '/items/REQ-1/move', { to: 'triaging' });
    await jobPass(s.t.ctx, s.org);
    const second = (await s.fire()).run!;
    await s.end(first, 'done');
    expect(await s.queued()).toBeUndefined();
    // Both runs stopped at their budget before REQ-2: it is no failed try.
    await s.as(second)('POST', '/items/REQ-1/move', { to: 'new', note: 'Still not said.' });
    await s.end(second, 'done');
    expect(await s.states()).toEqual(['new', 'triaging']);
    expect(await s.queued()).toMatchObject({ install: s.triage.id });
  });

  test('a request left behind before anyone looked is found by the next pass, and one the runtime refused is not fired again', async () => {
    const s = await twoWait();
    await s.fire();
    // Its run ended and was told of long ago, and its fire kept only the oldest item's name.
    await s.t.ctx.db.query("update job_fires set sent_at = now(), told_at = now(), cause = cause - 'keys'");
    await endsPass(s.t.ctx, s.org);
    expect(await s.queued()).toMatchObject({ install: s.triage.id });
    await s.fire();
    await s.t.ctx.db.query("update job_fires set refused = '422 no such template' where told_at is null");
    await endsPass(s.t.ctx, s.org);
    expect(await s.queued()).toBeUndefined();
    expect(await s.states()).toEqual(['triaging', 'triaging']);
  });

  test('a request whose run is held back comes back to people at once, with why', async () => {
    const s = await twoWait();
    await s.t.ctx.db.query('update job_installs set budget = $2 where id = $1', [s.triage.id, JSON.stringify({ amount: 0.05, per: '7d' })]);
    await ran(s.t.ctx.db, { install: s.triage.id, run: 'run-spent', state: 'done', cost: 0.1 });
    expect((await s.fire()).held).toContain('at its budget');
    expect(await s.states()).toEqual(['new', 'new']);
    expect(await s.lastNote('REQ-1')).toMatch(/^The triage agent could not run: the job is at its budget of .+\. So this comes back to be worked here\.$/);
  });

  test("a rule's change reaches each space that kept the rule's setting, and a space that set its own keeps it and shows it (VAN-3210)", async () => {
    const s = await shop();
    const { rule } = await makeRule(s.t.ctx, s.ada.principal, { template: 'triage', fit: 'workspace:shop-floor', trigger: { on: 'triage' } });
    const install = async () => (await liveInstalls(s.t.ctx.db, s.org)).find((i) => i.rule === rule.id)!;
    expect((await install()).outside).toBe('strict');
    expect(await changeRule(s.t.ctx, s.ada.principal, rule.id, { outside: 'open' })).toMatchObject({ moved: [(await install()).id], kept: [] });
    expect((await install()).outside).toBe('open');
    await changeInstall(s.t.ctx, s.ada.principal, (await install()).id, { guidance: 'Prices are the payments team\'s.' });
    const changed = await changeRule(s.t.ctx, s.ada.principal, rule.id, { guidance: 'Weigh every ask against the shop floor.', outside: 'strict' });
    expect(changed.kept).toEqual([{ workspace: 'shop-floor', settings: ['guidance'] }]);
    expect(await install()).toMatchObject({ outside: 'strict', guidance: 'Prices are the payments team\'s.' });
    expect((await metered(s.t.ctx, s.org, [await install()])).installs[0]!.differs).toEqual(['guidance']);
  });

  test("a triage install's meter counts what it weighed and reshaped, and the verdicts a person overruled (VAN-3210)", async () => {
    const s = await shop();
    const triage = await installJob(s.t.ctx, s.ada.principal, { workspace: 'shop-floor', template: 'triage', trigger: { on: 'triage' } });
    await switchInstall(s.t.ctx, s.ada.principal, triage.id, true);
    await jobPass(s.t.ctx, s.org);
    for (const title of ['A price feed for the shop', 'Tags on shelf pages']) await s.bob('PUT', '/items', { kind: 'REQ', title, owner: 'me' });
    for (const key of ['REQ-1', 'REQ-2']) await s.bob('POST', `/items/${key}/move`, { to: 'triaging' });
    await jobPass(s.t.ctx, s.org);
    const [queued] = await s.t.ctx.db.query<{ payload: Record<string, unknown> }>("select payload from jobs where kind = 'job-check' and state = 'queued' and payload ? 'items'");
    await check(s.t.ctx, queued!.payload, s.org);
    const [fire] = await s.t.ctx.db.query<{ run: string }>('select run from job_fires');
    const minted = await s.t.json('/api/v1/tokens', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ name: 'triage', kind: 'automation', workspace: 'installs', role: 'author', agent: 'triage' }) });
    const run = s.as({ authorization: `Bearer ${minted.body['token'] as string}`, 'x-vantage-install': triage.id, 'x-vantage-run': fire!.run });
    expect((await run('PUT', '/items', { item: 'REQ-1', title: 'Prices the shop reads stay current' })).status).toBeLessThan(300);
    expect((await run('POST', '/items/REQ-1/align', { verdict: 'fits', brief: 'The shop reads prices; one feed serves every page.' })).status).toBe(200);
    expect((await run('POST', '/items/REQ-2/align', { verdict: 'against', brief: 'Shelf pages already file under the page tree.' })).status).toBeLessThan(300);
    // A person weighs REQ-2 again the other way: the agent was overruled once.
    expect((await s.as(s.ada.headers)('POST', '/items/REQ-2/align', { verdict: 'fits', brief: 'Tags here sort stock, not pages.' })).status).toBeLessThan(300);
    expect((await metered(s.t.ctx, s.org, [(await liveInstalls(s.t.ctx.db, s.org)).find((i) => i.id === triage.id)!])).installs[0]!.triage).toEqual({ weighed: 2, against: 1, quoted: 0, declined: 0, reshaped: 1, overruled: 1, answered: 0 });
  });
});
