/** Agents on items (VAN-3010): the queue, claims that expire, run records, handoff notes, and questions. */
import { describe, expect, test } from 'bun:test';
import { agent, laptop } from '../mcp/testing.ts';
import { personCheck, world } from '../testing.ts';
import { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { runMeasures } from './plan-measures.ts';
import { createAgent } from '../auth/agents.ts';
import { queue } from './queue.ts';
import { hold, link, move, note, put } from './write.ts';
import { openingOf } from '../sprout/about.ts';
import { claim, finish, renew } from './work.ts';
import { linkCommits } from './commits.ts';
import { answerQuestion, ask } from './questions.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

/** A space of shop work: three items another agent's person owns and hands to agents, so they are in its queue (VAN-3024). */
const shop = world(async (t) => {
  const me = await t.bearer('author');
  const other = await t.bearer('other-agent');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $1, 'author' from workspaces where slug = $2", [other.principal.userId, ws.slug]);
  for (const [i, title] of ['Cache the prices', 'Read through the cache', 'Retire the old reports'].entries()) {
    await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'other-agent@example.com' }, `p${i}`);
    await put(t.ctx, other.principal, { item: `AUTH-${i + 1}`, delegate: true }, `d${i}`);
  }
  return { me, other, ws };
});

async function seeded() {
  const t = await shop();
  return { t, ...t.made };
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
    await claim(t.ctx, me.principal, 'AUTH-1', undefined, 'c1');
    expect((await refusal(claim(t.ctx, other.principal, 'AUTH-1', undefined, 'c2'))).message).toContain('is claimed by another person');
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
    expect((await refusal(claim(t.ctx, second, 'AUTH-1', undefined, 'c2'))).message).toContain('is claimed by another run of yours');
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
    expect((await refusal(claim(t.ctx, me.principal, 'AUTH-2', undefined, 'c5'))).message).toContain('another run of yours');
  });

  test('a laptop session is its own run: two sessions for one person never both claim an item', async () => {
    const { t, me } = await seeded();
    const one = await laptop(t, { url: 'http://hub.test', token: me.token });
    const two = await laptop(t, { url: 'http://hub.test', token: me.token });
    expect(await one.call('vantage_item', { actions: [{ item: 'AUTH-3', claim: true }] })).toContain('is claimed by you');
    expect(await two.call('vantage_item', { actions: [{ item: 'AUTH-3', claim: true }] })).toContain('is claimed by another run of yours');
    expect(await one.call('vantage_item', { actions: [{ item: 'AUTH-3', renew: true }] })).toContain('more minutes');
  });

  test("a laptop's run is its runtime's session", async () => {
    const { t, me } = await seeded();
    const lap = await laptop(t, { url: 'http://hub.test', token: me.token }, { run: 'session-7' });
    expect(await lap.call('vantage_item', { actions: [{ item: 'AUTH-3', claim: true }] })).toContain('is claimed by you');
    expect((await findItem(t.ctx, me.principal, 'AUTH-3')).item.claim).toMatchObject({ run: 'session-7' });
    expect(await lap.call('vantage_item', { actions: [{ item: 'AUTH-3', finish: { summary: 'Priced it.' } }] })).toContain('run recorded');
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

  test('finishing is one call: a run record, a move, and the release; the next run reads the handoff in the queue, and so does the run of an item that waited on it', async () => {
    const { t, me, other, ws } = await seeded();
    // A person makes the review here, the check step (VAN-3152).
    await personCheck(t.ctx.db, ws.slug);
    await claim(t.ctx, me.principal, 'AUTH-1', undefined, 'c1');
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'doing' }, 'm1');
    await finish(t.ctx, me.principal, 'AUTH-1', { move: 'review', run: { summary: 'Cached the price list behind the API.', proof: ['commit abc1234'], handoff: 'The cache warms on deploy; check the miss rate.', seconds: 640, cost: { amount: 0.42, currency: 'USD', tokens: 81000 } } }, 'f1');
    const item = (await findItem(t.ctx, me.principal, 'AUTH-1')).item;
    expect(item.state).toBe('review');
    expect(item.holders).toEqual([]);
    expect(item.claim).toBeNull();
    // The telemetry counts the run, and that it left a handoff for the next builder.
    expect(await runMeasures(t.ctx.db)).toEqual([{ org: me.principal.orgId, runs: 1, handoffs: 1 }]);
    expect((await t.ctx.db.query("select 1 from item_events e join items i on i.id = e.item_id where i.key = 'AUTH-1' and e.type = 'ran'")).length).toBe(1);
    const next = (await queue(t.ctx, other.principal)).cards.find((c) => c.key === 'AUTH-1');
    expect(next?.handoff).toBe('The cache warms on deploy; check the miss rate.');
    // An item that waited on it is built on it: once it is done, the hub hands its handoff to that item's builder, on the queue card, the claim, and a start's opening.
    await link(t.ctx, other.principal, 'AUTH-2', { rel: 'waits-on', target: 'AUTH-1' }, 'w1');
    expect((await queue(t.ctx, other.principal)).cards.some((c) => c.key === 'AUTH-2')).toBe(false);
    await move(t.ctx, other.principal, 'AUTH-1', { to: 'done' }, 'm2');
    const built = 'AUTH-1 (Cache the prices), done. Its handoff: The cache warms on deploy; check the miss rate.';
    expect((await queue(t.ctx, other.principal)).cards.find((c) => c.key === 'AUTH-2')?.builtOn).toEqual([built]);
    expect((await openingOf(t.ctx, other.principal, { item: 'AUTH-2', start: true })).about.text).toContain(`## What it is built on\nEach item below is work this one waited on. Its handoff is what that run left for you.\n- ${built}`);
    expect((await claim(t.ctx, me.principal, 'AUTH-2', undefined, 'c2')).line).toEndWith(`\nBuilt on ${built}`);
    // A builder that closes its work by a commit leaves its handoff there: the hub keeps the commit's Handoff line as the item's word for whoever builds next.
    await linkCommits(t.ctx, me.principal.orgId, [{ repository: 'github.com/acme/shop', branch: 'main', head: 'c'.repeat(40), commits: [{ sha: 'c'.repeat(40), at: '2026-11-02T10:00:00Z', title: 'retire the old reports', files: [], work: ['AUTH-3'], handoff: 'The new reports read the cache, never the API.' }] }], '2026-11-02T10:00:00Z');
    expect((await queue(t.ctx, other.principal)).cards.find((c) => c.key === 'AUTH-3')?.next).toBe('The new reports read the cache, never the API.');
  });

  test('a question keeps the item where it is and waits on a person, out of the queue, until the answer clears it', async () => {
    const { t, me, other } = await seeded();
    await claim(t.ctx, other.principal, 'AUTH-2', undefined, 'c1');
    await move(t.ctx, other.principal, 'AUTH-2', { to: 'doing' }, 'm1');
    await ask(t.ctx, other.principal, 'AUTH-2', 'Which region holds the cache?', 'a1', { header: 'A question', why: 'The work waits on it.', words: true });
    expect((await queue(t.ctx, me.principal)).cards.map((c) => c.key)).not.toContain('AUTH-2');
    expect((await queue(t.ctx, other.principal)).cards.map((c) => c.key)).not.toContain('AUTH-2');
    await answerQuestion(t.ctx, me.principal, 'AUTH-2', { text: 'Central US.' }, 'a2');
    expect((await findItem(t.ctx, me.principal, 'AUTH-2')).item.state).toBe('doing');
    // Answered, it is back with the run that asked, which still holds its claim.
    expect((await queue(t.ctx, other.principal)).cards.map((c) => c.key)).toContain('AUTH-2');
    expect((await queue(t.ctx, me.principal)).cards.map((c) => c.key)).not.toContain('AUTH-2');
  });

  test('a person a role names is offered the item, works it, and finishes it with no grant; so is one who signs in later, a team made later, and a roster saved anew', async () => {
    const { t, me, ws } = await seeded();
    const yaml = BUILDS.replace('builder: [builder@example.com]', 'builder: [builder@example.com, team:night-shift]');
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    await put(t.ctx, me.principal, { kind: 'BLD', title: 'Build the price cache' }, 'b1');
    // Both sign in only after the item was made.
    const builder = await t.bearer('builder');
    const night = await t.bearer('night-owl', { groups: ['night-shift'] });
    expect((await queue(t.ctx, night.principal)).cards.map((c) => c.key)).toEqual(['AUTH-4']);
    expect((await queue(t.ctx, builder.principal)).cards.map((c) => c.key)).toEqual(['AUTH-4']);
    await claim(t.ctx, builder.principal, 'AUTH-4', undefined, 'c1');
    await move(t.ctx, builder.principal, 'AUTH-4', { to: 'doing' }, 'm1');
    await finish(t.ctx, builder.principal, 'AUTH-4', { move: 'done', run: { summary: 'Built it.', proof: [] } }, 'f1');
    expect((await findItem(t.ctx, me.principal, 'AUTH-4')).item.state).toBe('done');
    // A kind saved with another roster names its open items again.
    await put(t.ctx, me.principal, { kind: 'BLD', title: 'Build the stock cache' }, 'b2');
    const second = await t.bearer('second-builder');
    expect((await queue(t.ctx, second.principal)).cards).toEqual([]);
    const hub = await agent(t, me.headers);
    expect(await hub.call('vantage_patch', { edits: [{ address: `${ws.slug}/builds`, old: 'builder: [builder@example.com, team:night-shift]', new: 'builder: [second-builder@example.com]' }] })).toContain('saved');
    expect((await queue(t.ctx, second.principal)).cards.map((c) => c.key)).toEqual(['AUTH-5']);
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

});
