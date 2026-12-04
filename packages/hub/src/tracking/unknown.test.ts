/** Unknowns (VAN-0007): a plan names what it does not know, answers it with a note or a record, keeps a talk or a prototype for people, and waits on it. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { HttpError } from '../http.ts';
import { RECORD } from '../decisions/test-kit.ts';
import type { Decision } from '../decisions/types.ts';
import type { Principal } from '../auth/principal.ts';
import { createAgent } from '../auth/agents.ts';
import { forecastsWork } from '../forecast/read.ts';
import { shippedDef } from './kinds.ts';
import { find } from './read.ts';
import { link, move, put } from './write.ts';

const KINDS = [
  'title: Shop unknowns\nkind: { prefix: UNK, name: Shop unknowns, base: unknown }\nviews: []\n',
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
];

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  const post = (path: string, body: unknown) => t.json(path, { method: 'POST', headers: ada.headers, body: JSON.stringify(body) });
  for (const yaml of KINDS) expect((await post(`/api/v1/workspaces/${ws.slug}/documents`, { yaml })).status).toBe(201);
  const p = ada.principal;
  const row = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  // An agent in the person's session holds the person's roles; only a move for people is barred to it.
  const agent: Principal = { ...p, agent: { id: row.id, label: 'vantage on laptop-1' }, surface: 'mcp' };
  const state = async (key: string) => (await t.ctx.db.query<{ state: string }>('select state from items where key = $1', [key]))[0]!.state;
  const blocked = async () => (await find(t.ctx, p, { kinds: ['SW'], fact: 'blocked' })).rows.map((r) => r.key);
  return { t, ada, ws, p, agent, post, state, blocked };
}

describe('the unknown kind', () => {
  test('has no building state, and is not work a forecast counts', () => {
    const def = shippedDef('unknown');
    expect(def.states.map((s) => `${s.id}:${s.class}`)).toEqual(['open:not-started', 'answered:done', 'dropped:parked']);
    expect(def.labels.find((l) => l.name === 'by')?.choices).toEqual(['talk', 'research', 'prototype', 'errand']);
    expect(forecastsWork({ base: 'unknown' })).toBe(false);
  });

  test('is answered with the answer as a note, or with a link to the record it became', async () => {
    const s = await seeded();
    await put(s.t.ctx, s.p, { kind: 'UNK', title: 'Which queue do orders use', labels: { by: 'research' } }, 'u1');
    const no = await refusal(move(s.t.ctx, s.p, 'UNK-1', { to: 'answered' }, 'm0'));
    expect(no.message).toContain('answer needs a note or a decision link first');
    await move(s.t.ctx, s.p, 'UNK-1', { to: 'answered', note: 'The order queue the platform already runs.' }, 'm1');
    expect(await s.state('UNK-1')).toBe('answered');

    expect((await s.post(`/api/v1/workspaces/${s.ws.slug}/registries`, { prefix: 'SHOP', name: 'Shop decisions' })).status).toBe(201);
    const record = (await s.post('/api/v1/registries/SHOP/decisions', RECORD)).body['decision'] as Decision;
    await put(s.t.ctx, s.p, { kind: 'UNK', title: 'Who writes orders', labels: { by: 'research' } }, 'u2');
    await link(s.t.ctx, s.p, 'UNK-2', { rel: 'decision', target: record.ref }, 'l2');
    await move(s.t.ctx, s.p, 'UNK-2', { to: 'answered' }, 'm2');
    expect(await s.state('UNK-2')).toBe('answered');
  });

  test('a talk or a prototype is answered only by a person; research or an errand by an agent too', async () => {
    const s = await seeded();
    await put(s.t.ctx, s.p, { kind: 'UNK', title: 'Does finance accept a nightly batch', labels: { by: 'talk' } }, 'u1');
    await put(s.t.ctx, s.p, { kind: 'UNK', title: 'What the queue costs a month', labels: { by: 'research' } }, 'u2');
    const no = await refusal(move(s.t.ctx, s.agent, 'UNK-1', { to: 'answered', note: 'Finance said yes.' }, 'a1'));
    expect(no.message).toContain('answer is for people only');
    await move(s.t.ctx, s.agent, 'UNK-1', { to: 'dropped', note: 'The batch is off the table.' }, 'a2');
    await move(s.t.ctx, s.p, 'UNK-1', { to: 'open', note: 'It is back on.' }, 'a3');
    await move(s.t.ctx, s.p, 'UNK-1', { to: 'answered', note: 'Finance said yes in the review.' }, 'a4');
    await move(s.t.ctx, s.agent, 'UNK-2', { to: 'answered', note: 'Forty dollars a month at our volume.' }, 'a5');
    expect([await s.state('UNK-1'), await s.state('UNK-2')]).toEqual(['answered', 'answered']);
  });

  test('an item waits on an unknown, and reads blocked until it is answered or dropped', async () => {
    const s = await seeded();
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Queue the orders' }, 'w1');
    await put(s.t.ctx, s.p, { kind: 'UNK', title: 'Which queue do orders use', labels: { by: 'research' } }, 'u1');
    await put(s.t.ctx, s.p, { kind: 'UNK', title: 'Is a batch enough', labels: { by: 'talk' } }, 'u2');
    await link(s.t.ctx, s.p, 'SW-1', { rel: 'waits-on', target: 'UNK-1' }, 'l1');
    await link(s.t.ctx, s.p, 'SW-1', { rel: 'waits-on', target: 'UNK-2' }, 'l2');
    expect(await s.blocked()).toEqual(['SW-1']);
    await move(s.t.ctx, s.p, 'UNK-1', { to: 'answered', note: 'The platform queue.' }, 'm1');
    expect(await s.blocked()).toEqual(['SW-1']);
    await move(s.t.ctx, s.p, 'UNK-2', { to: 'dropped', note: 'The queue settles it.' }, 'm2');
    expect(await s.blocked()).toEqual([]);
  });

  test('a space keeps one unknown kind', async () => {
    const s = await seeded();
    const second = await s.post(`/api/v1/workspaces/${s.ws.slug}/documents`, { yaml: 'title: More unknowns\nkind: { prefix: UNK2, name: More unknowns, base: unknown }\nviews: []\n' });
    expect(second.status).toBe(400);
    expect(JSON.stringify(second.body)).toContain('this space already has a unknown kind, UNK');
  });

  test("a person names one from an item's page, and the item waits on it", async () => {
    const s = await seeded();
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Queue the orders' }, 'w1');
    const page = await (await s.t.app.request(`/w/${s.ws.slug}/work/SW-1`, { headers: s.ada.headers })).text();
    expect(page).toContain('<form class="work-unknown" data-item="SW-1" data-kind="UNK">');
    expect(page).toContain('<option>prototype</option>');
    // The form sends the same two verbs.
    const made = await s.t.json('/api/v1/items', { method: 'PUT', headers: { ...s.ada.headers, 'idempotency-key': 'f1' }, body: JSON.stringify({ kind: 'UNK', title: 'Which queue do orders use', labels: { by: 'research' } }) });
    expect(made.status).toBe(201);
    expect((await s.t.json('/api/v1/items/SW-1/links', { method: 'POST', headers: { ...s.ada.headers, 'idempotency-key': 'f2' }, body: JSON.stringify({ rel: 'waits-on', target: made.body['key'] }) })).status).toBe(200);
    expect(await s.blocked()).toEqual(['SW-1']);
  });
});

describe('a lifecycle move for people where a label says so', () => {
  test('names a label the kind has, and only its choices', async () => {
    const s = await seeded();
    const kind = (people: string) => `title: Spikes\nkind: { prefix: SPK, name: Spikes, labels: [{ name: by, type: choice, choices: [talk, research] }], lifecycle: flow }\nviews:\n  - id: flow\n    kind: lifecycle\n    title: How a spike moves\n    states: [{ id: open, text: Open, class: not-started }, { id: done, text: Done, class: done }]\n    moves: [{ from: open, to: done, people: ${people} }]\n`;
    const save = async (people: string) => JSON.stringify((await s.post(`/api/v1/workspaces/${s.ws.slug}/documents`, { yaml: kind(people) })).body);
    expect(await save('{ how: [talk] }')).toContain('label how says so, which kind SPK does not have');
    expect(await save('{ by: [errand] }')).toContain('names errand for label by, whose choices are talk, research');
  });
});
