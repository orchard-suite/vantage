/** Agents on items (VAN-3010): the queue, claims that expire, run records, handoff notes, and questions. */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agent, laptop } from '../mcp/testing.ts';
import { personCheck, testApp } from '../testing.ts';
import { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { createAgent } from '../auth/agents.ts';
import { get } from './read.ts';
import { queue } from './queue.ts';
import { hold, move, note, put } from './write.ts';
import { claim, finish, renew } from './work.ts';
import { answerQuestion, ask } from './questions.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const other = await t.bearer('other-agent');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string; id?: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  // The other agent writes the same workspace.
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $1, 'author' from workspaces where slug = $2", [other.principal.userId, ws.slug]);
  // The other agent's person owns the work and hands it to agents, so it is in their queue (VAN-3024).
  for (const [i, title] of ['Cache the prices', 'Read through the cache', 'Retire the old reports'].entries()) {
    await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'other-agent@example.com' }, `p${i}`);
    await put(t.ctx, other.principal, { item: `AUTH-${i + 1}`, delegate: true }, `d${i}`);
  }
  return { t, me, other, ws };
}

const BUILDS = `title: Builds
kind:
  prefix: BLD
  name: Builds
  roles:
    builder: [builder@example.com]
  lifecycle: flow
views:
  - id: flow
    kind: lifecycle
    title: How a build moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: doing, text: Doing, class: in-progress }
      - { id: done, text: Done, class: done }
    moves:
      - { from: open, to: doing, label: start, who: [builder] }
      - { from: doing, to: done, label: finish, who: [holder] }
`;

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const lapse = (t: Awaited<ReturnType<typeof seeded>>['t'], key: string) => t.ctx.db.query("update items set claim_until = now() - interval '1 minute' where key = $1", [key]);

describe('agents on items', () => {
  test('one claim holds an item; the queue passes it over, and offers it again when the claim runs out', async () => {
    const { t, me, other } = await seeded();
    expect((await queue(t.ctx, other.principal)).cards.map((c) => c.key)).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3']);
    expect((await claim(t.ctx, me.principal, 'AUTH-1', undefined, 'c1')).line).toBe('AUTH-1 is claimed by you for 20 minutes; any call you make on it renews the claim; note only what a teammate needs (guide#notes-on-an-item)');
    expect((await refusal(claim(t.ctx, other.principal, 'AUTH-1', undefined, 'c2'))).message).toContain('is claimed by another person; vantage_queue offers it again when the claim runs out at');
    expect((await queue(t.ctx, other.principal)).cards.map((c) => c.key)).toEqual(['AUTH-2', 'AUTH-3']);
    await lapse(t, 'AUTH-1');
    expect((await queue(t.ctx, other.principal)).cards.map((c) => c.key)).toContain('AUTH-1');
    await claim(t.ctx, other.principal, 'AUTH-1', undefined, 'c3');
    const item = (await findItem(t.ctx, other.principal, 'AUTH-1')).item;
    expect(item.holders).toEqual([other.principal.userId]);
    expect(item.claim?.userId).toBe(other.principal.userId);
  });

  test('a claim belongs to one run: a second run for the same person is refused while it lives, and the first renews', async () => {
    const { t, me, other } = await seeded();
    const first = { ...other.principal, run: 'run-1' };
    const second = { ...other.principal, run: 'run-2' };
    await claim(t.ctx, first, 'AUTH-1', undefined, 'c1');
    expect((await refusal(claim(t.ctx, second, 'AUTH-1', undefined, 'c2'))).message).toContain('is claimed by another run of yours; vantage_queue offers it again when the claim runs out at');
    expect((await queue(t.ctx, second)).cards.map((c) => c.key)).not.toContain('AUTH-1');
    expect((await queue(t.ctx, first)).cards.map((c) => c.key)).toContain('AUTH-1');
    expect((await refusal(renew(t.ctx, second, 'AUTH-1', 'r2'))).message).toContain('you hold no claim on AUTH-1');
    expect((await refusal(finish(t.ctx, second, 'AUTH-1', { run: { summary: 'Not mine.', proof: [] } }, 'f2'))).message).toContain('the run that holds it finishes it');
    expect((await claim(t.ctx, first, 'AUTH-1', undefined, 'c3')).line).toContain('is claimed by you');
    expect((await renew(t.ctx, first, 'AUTH-1', 'r1')).line).toContain('more minutes');
    const held = (await findItem(t.ctx, me.principal, 'AUTH-1')).item.claim!;
    expect(held).toMatchObject({ userId: other.principal.userId, run: 'run-1', agentId: null });
    // With no run named, an agent is its own run, and a person with no agent is theirs.
    const row = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    const asAgent = { ...me.principal, agent: { id: row.id, label: 'vantage on laptop-1' } };
    await claim(t.ctx, asAgent, 'AUTH-2', undefined, 'c4');
    expect((await findItem(t.ctx, me.principal, 'AUTH-2')).item.claim).toMatchObject({ run: `agent:${row.id}`, agentId: row.id });
    expect((await refusal(claim(t.ctx, me.principal, 'AUTH-2', undefined, 'c5'))).message).toContain('another run of yours (vantage on laptop-1)');
    const [card] = await get(t.ctx, me.principal, ['AUTH-2']);
    expect(card && 'card' in card && card.card.claim).toMatch(/^vantage on laptop-1 for author@example.com until .* UTC, run agt_/);
  });

  test('a laptop session is its own run: two sessions for one person never both claim an item', async () => {
    const { t, me } = await seeded();
    const one = await laptop(t, { url: 'http://hub.test', token: me.token });
    const two = await laptop(t, { url: 'http://hub.test', token: me.token });
    expect(await one.call('vantage_item', { actions: [{ item: 'AUTH-3', claim: true }] })).toContain('is claimed by you');
    expect(await two.call('vantage_item', { actions: [{ item: 'AUTH-3', claim: true }] })).toContain('is claimed by another run of yours');
    expect(await one.call('vantage_item', { actions: [{ item: 'AUTH-3', renew: true }] })).toContain('more minutes');
  });

  test("a laptop's run is its runtime's session, and a finish with no cost or seconds carries the estate's meter's", async () => {
    const { t, me } = await seeded();
    const asked: [string, boolean][] = [];
    const costOf = async (run: string, since?: string) => (asked.push([run, since !== undefined]), { cost: { amount: 1.5, currency: 'USD', tokens: 9000 }, seconds: 420 });
    const lap = await laptop(t, { url: 'http://hub.test', token: me.token }, { run: 'session-7', costOf });
    expect(await lap.call('vantage_item', { actions: [{ item: 'AUTH-3', claim: true }] })).toContain('is claimed by you');
    expect((await findItem(t.ctx, me.principal, 'AUTH-3')).item.claim).toMatchObject({ run: 'session-7' });
    expect(await lap.call('vantage_item', { actions: [{ item: 'AUTH-3', finish: { summary: 'Priced it.' } }] })).toContain('run recorded');
    // Its cost came with it, so the meter is asked only how long the run worked since the claim.
    await lap.call('vantage_item', { actions: [{ item: 'AUTH-2', claim: true }] });
    await lap.call('vantage_item', { actions: [{ item: 'AUTH-2', finish: { summary: 'Mine.', cost: { amount: 0.2, currency: 'USD' } } }] });
    // Claimed outside this session: the meter knows no claim time, so it gives the cost and no seconds.
    await claim(t.ctx, me.principal, 'AUTH-1', undefined, 'c-away');
    await lap.call('vantage_item', { actions: [{ item: 'AUTH-1', finish: { summary: 'Theirs.', cost: { amount: 0.1, currency: 'USD' } } }] });
    expect(asked).toEqual([['session-7', true], ['session-7', true]]);
    const runs = await t.ctx.db.query<{ key: string; cost: unknown; seconds: unknown }>("select i.key, e.data -> 'run' -> 'cost' as cost, e.data -> 'run' -> 'seconds' as seconds from item_events e join items i on i.id = e.item_id where e.type = 'ran' and i.key in ('AUTH-2', 'AUTH-3') order by i.key");
    expect(runs).toEqual([
      { key: 'AUTH-2', cost: { amount: 0.2, currency: 'USD' }, seconds: 420 },
      { key: 'AUTH-3', cost: { amount: 1.5, currency: 'USD', tokens: 9000 }, seconds: 420 },
    ]);
    // A meter that counts no minute worked has not caught up: the record gives no seconds rather than none worked.
    const idle = await laptop(t, { url: 'http://hub.test', token: me.token }, { run: 'session-8', costOf: async () => ({ cost: { amount: 0, currency: 'USD' }, seconds: 0 }) });
    await idle.call('vantage_item', { actions: [{ item: 'AUTH-2', claim: true }] });
    await idle.call('vantage_item', { actions: [{ item: 'AUTH-2', finish: { summary: 'Quick.' } }] });
    const quick = await t.ctx.db.query<{ given: boolean }>("select e.data -> 'run' ? 'seconds' as given from item_events e join items i on i.id = e.item_id where e.type = 'ran' and i.key = 'AUTH-2' order by e.position desc limit 1");
    expect(quick).toEqual([{ given: false }]);
  });

  test('a claimant\'s own call renews a claim past its half, with no heartbeat from the model', async () => {
    const { t, me } = await seeded();
    await claim(t.ctx, me.principal, 'AUTH-1', undefined, 'c1');
    await t.ctx.db.query("update items set claim_until = now() + interval '5 minutes' where key = 'AUTH-1'");
    expect((await note(t.ctx, me.principal, 'AUTH-1', 'halfway', 'n1')).line).toBe('noted on AUTH-1');
    const after = (await findItem(t.ctx, me.principal, 'AUTH-1')).item.claim!;
    expect(Date.parse(after.until) - Date.now()).toBeGreaterThan(15 * 60_000);
    const types = await t.ctx.db.query<{ type: string }>("select e.type from item_events e join items i on i.id = e.item_id where i.key = 'AUTH-1' order by e.position");
    // The renewal moved the claim's end in its row and appended nothing (VAN-3121).
    expect(types.map((r) => r.type)).toEqual(['created', 'delegated', 'claimed', 'noted']);
    await t.ctx.db.query("update items set claim_until = now() + interval '5 minutes' where key = 'AUTH-1'");
    expect((await renew(t.ctx, me.principal, 'AUTH-1', 'r1')).line).toContain('more minutes');
    expect(Date.parse((await findItem(t.ctx, me.principal, 'AUTH-1')).item.claim!.until) - Date.now()).toBeGreaterThan(15 * 60_000);
    expect((await t.ctx.db.query("select 1 from item_events e join items i on i.id = e.item_id where i.key = 'AUTH-1'")).length).toBe(4);
  });

  test('finishing is one call: a run record, a move, and the release, and the next run reads the handoff in the queue', async () => {
    const { t, me, other, ws } = await seeded();
    // A person makes the review here, the check step (VAN-3152).
    await personCheck(t.ctx.db, ws.slug);
    await claim(t.ctx, me.principal, 'AUTH-1', undefined, 'c1');
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'doing' }, 'm1');
    const done = await finish(t.ctx, me.principal, 'AUTH-1', { move: 'review', run: { summary: 'Cached the price list behind the API.', proof: ['commit abc1234'], handoff: 'The cache warms on deploy; check the miss rate.', seconds: 640, cost: { amount: 0.42, currency: 'USD', tokens: 81000 } } }, 'f1');
    expect(done.line).toBe('AUTH-1 run recorded, moved doing → review, and released');
    const item = (await findItem(t.ctx, me.principal, 'AUTH-1')).item;
    expect(item.state).toBe('review');
    expect(item.holders).toEqual([]);
    expect(item.claim).toBeNull();
    const [card] = await get(t.ctx, me.principal, ['AUTH-1']);
    expect(card && 'card' in card && card.card.runs).toBe(1);
    const next = (await queue(t.ctx, other.principal)).cards.find((c) => c.key === 'AUTH-1');
    expect(next?.handoff).toBe('The cache warms on deploy; check the miss rate.');
  });

  test('a question keeps the item where it is and waits on a person, out of the queue, until the answer clears it', async () => {
    const { t, me, other } = await seeded();
    await claim(t.ctx, other.principal, 'AUTH-2', undefined, 'c1');
    await move(t.ctx, other.principal, 'AUTH-2', { to: 'doing' }, 'm1');
    expect((await ask(t.ctx, other.principal, 'AUTH-2', 'Which region holds the cache?', 'a1', { header: 'A question', why: 'The work waits on it.', words: true })).line).toBe('AUTH-2 asks a person; it stays in doing and waits on their answer');
    expect((await queue(t.ctx, me.principal)).cards.map((c) => c.key)).not.toContain('AUTH-2');
    expect((await queue(t.ctx, other.principal)).cards.map((c) => c.key)).not.toContain('AUTH-2');
    expect((await answerQuestion(t.ctx, me.principal, 'AUTH-2', { text: 'Central US.' }, 'a2')).line).toBe('AUTH-2 answered; it stays in doing');
    // Answered, it is back with the run that asked, which still holds its claim.
    expect((await queue(t.ctx, other.principal)).cards.map((c) => c.key)).toContain('AUTH-2');
    expect((await queue(t.ctx, me.principal)).cards.map((c) => c.key)).not.toContain('AUTH-2');
  });

  test('an agent takes an item, reads it, and finishes it in a fixed number of calls through the door', async () => {
    const { t, other } = await seeded();
    const hub = await agent(t, other.headers);
    const q = await hub.call('vantage_tool', { tool: 'vantage_queue', arguments: { limit: 1 } });
    expect(q).toContain('[AUTH-1](http://hub.test/w/author/work/AUTH-1)  open  Cache the prices');
    await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'AUTH-1', claim: true }, { item: 'AUTH-1', move: 'doing' }] } });
    await hub.call('vantage_read', { addresses: ['AUTH-1'] });
    const end = await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'AUTH-1', finish: { move: 'done', summary: 'Cached it.', proof: ['commit abc1234'] } }] } });
    expect(end).toBe('[AUTH-1 (Cache the prices)](http://hub.test/w/author/work/AUTH-1) run recorded, moved doing → done, and released');
    expect(hub.cost.calls).toBe(4);
  });

  test('a person a role names takes the item the queue offers, works it, and finishes it, with no grant on its workspace', async () => {
    const { t, me, ws } = await seeded();
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: BUILDS }) })).status).toBe(201);
    const builder = await t.bearer('builder');
    await put(t.ctx, me.principal, { kind: 'BLD', title: 'Build the price cache' }, 'b1');
    expect((await queue(t.ctx, builder.principal)).cards.map((c) => c.key)).toEqual(['AUTH-4']);
    expect((await claim(t.ctx, builder.principal, 'AUTH-4', undefined, 'c1')).line).toContain('AUTH-4 is claimed by you');
    await move(t.ctx, builder.principal, 'AUTH-4', { to: 'doing' }, 'm1');
    expect((await finish(t.ctx, builder.principal, 'AUTH-4', { move: 'done', run: { summary: 'Built it.', proof: [] } }, 'f1')).line).toBe('AUTH-4 run recorded, moved doing → done, and released');
  });

  test('a person a role names who first signs in after the item was made is offered it, and so is a team made later', async () => {
    const { t, me, ws } = await seeded();
    const yaml = BUILDS.replace('builder: [builder@example.com]', 'builder: [builder@example.com, team:night-shift]');
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    await put(t.ctx, me.principal, { kind: 'BLD', title: 'Build the price cache' }, 'b1');
    const builder = await t.bearer('builder');
    expect((await queue(t.ctx, builder.principal)).cards.map((c) => c.key)).toEqual(['AUTH-4']);
    const night = await t.bearer('night-owl', { groups: ['night-shift'] });
    expect((await queue(t.ctx, night.principal)).cards.map((c) => c.key)).toEqual(['AUTH-4']);
  });

  test('a kind saved with another roster names its open items again', async () => {
    const { t, me, ws } = await seeded();
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: BUILDS }) })).status).toBe(201);
    const builder = await t.bearer('builder');
    const second = await t.bearer('second-builder');
    await put(t.ctx, me.principal, { kind: 'BLD', title: 'Build the price cache' }, 'b1');
    expect((await queue(t.ctx, second.principal)).cards).toEqual([]);
    const hub = await agent(t, me.headers);
    expect(await hub.call('vantage_patch', { edits: [{ address: `${ws.slug}/builds`, old: 'builder: [builder@example.com]', new: 'builder: [second-builder@example.com]' }] })).toContain('saved');
    expect((await queue(t.ctx, second.principal)).cards.map((c) => c.key)).toEqual(['AUTH-4']);
    expect((await queue(t.ctx, builder.principal)).cards).toEqual([]);
  });

  test('a person named only as a holder makes their moves, but neither claims the item nor writes its runs', async () => {
    const { t, me } = await seeded();
    const helper = await t.bearer('helper');
    await hold(t.ctx, me.principal, 'AUTH-1', 'helper@example.com', 'h1');
    expect((await refusal(finish(t.ctx, helper.principal, 'AUTH-1', { run: { summary: 'I did it.', proof: [] } }, 'f1'))).status).toBe(403);
    expect((await refusal(claim(t.ctx, helper.principal, 'AUTH-1', undefined, 'c1'))).status).toBe(403);
    expect(Number((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from item_events e join items i on i.id = e.item_id where i.key = 'AUTH-1' and e.type = 'ran'"))[0]!.n)).toBe(0);
  });

  test('an agent with a disk checks a kind out as files, edits one, makes one, and syncs both', async () => {
    const { t, me, ws } = await seeded();
    const lap = await laptop(t, { url: 'http://hub.test', token: me.token });
    const dir = mkdtempSync(join(tmpdir(), 'vantage-work-'));
    expect(await lap.call('vantage_checkout', { address: 'SW', dir })).toContain('3');
    // The items sit under the kind's address, so a new file there is made in that kind.
    const folder = join(dir, 'work', ws.slug, 'shop-work');
    const file = readdirSync(folder).find((f) => f.startsWith('AUTH-1-'))!;
    const path = join(folder, file);
    writeFileSync(path, `${readFileSync(path, 'utf8').trimEnd()}\n\n## Done when\n\nPrices answer from the cache.\n`);
    writeFileSync(join(folder, 'new.md'), '---\ntitle: Watch the cache\n---\n\nAlert on the miss rate.\n');
    const synced = await lap.call('vantage_sync', { dir });
    expect(synced).toContain('saved AUTH-1 (body)');
    expect(synced).toContain('created [AUTH-4 (Watch the cache)](');
    expect(readdirSync(folder).some((f) => f.startsWith('AUTH-4-'))).toBe(true);
  });
});
