/** A run is something you can read (VAN-3074): every agent event names its run, a run keeps its hand-out, and runs read the same as text, over HTTP, and on the Runs tab. */
import { describe, expect, test } from 'bun:test';
import { endRun } from './liveness.ts';
import { pageModel, testApp } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { createAgent } from '../auth/agents.ts';
import { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { history } from './read.ts';
import { move, note, put } from './write.ts';
import { claim, finish, renew } from './work.ts';
import { runsThing } from './runs-text.ts';
import { runsIn, runWhole, whereOf, windowOf } from './runs.ts';
import { dayOf } from '../day.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MIGRATIONS_DIR } from '../db/migrate.ts';
import { laptop } from '../mcp/testing.ts';
import { handoutFrom } from '@vantage/mcp';
import { append, HUB, stateById } from './store.ts';
import { itemTransaction } from './feed.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  for (const [i, title] of ['Cache the prices', 'Read through the cache', 'Retire the old reports'].entries()) await put(t.ctx, me.principal, { kind: 'SW', title, labels: { size: 'medium' } }, `p${i}`);
  const laptop = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  const session = (run: string): Principal => ({ ...me.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run });
  return { t, me, ws, a: session('run-aaaa1111'), b: session('run-bbbb2222') };
}

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

describe('runs', () => {
  test('every event an agent makes names its run, a person\'s own act names none, and two sessions read as two runs', async () => {
    const { t, me, a, b } = await seeded();
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    await note(t.ctx, a, 'AUTH-1', 'Started on the cache.', 'n1');
    await claim(t.ctx, b, 'AUTH-3', undefined, 'c3');
    await note(t.ctx, me.principal, 'AUTH-2', 'My own note.', 'n2');
    const rows = await t.ctx.db.query<{ key: string; type: string; run: string | null; actor_kind: string }>('select i.key, e.type, e.run, e.actor_kind from item_events e join items i on i.id = e.item_id where e.type in (\'claimed\', \'noted\') order by e.position');
    expect(rows).toEqual([
      { key: 'AUTH-1', type: 'claimed', run: 'run-aaaa1111', actor_kind: 'agent' },
      { key: 'AUTH-1', type: 'noted', run: 'run-aaaa1111', actor_kind: 'agent' },
      { key: 'AUTH-3', type: 'claimed', run: 'run-bbbb2222', actor_kind: 'agent' },
      { key: 'AUTH-2', type: 'noted', run: null, actor_kind: 'token' },
    ]);
    const runs = await t.ctx.db.query<{ id: string; events: number; agent_id: string | null }>('select id, events, agent_id from runs order by id');
    expect(runs.map((r) => [r.id, r.events, !!r.agent_id])).toEqual([['run-aaaa1111', 2, true], ['run-bbbb2222', 1, true]]);
  });

  test('a run keeps the hand-out its first claim carried, as a field of the run; a person\'s own claim carries none', async () => {
    const { t, me, a } = await seeded();
    const line = (await claim(t.ctx, a, 'AUTH-1', undefined, 'c1', { name: 'Cache bundle', words: 'AUTH-1 and AUTH-2, then AUTH-3 if both finish.', items: ['auth-1', 'AUTH-2', 'AUTH-3'] })).line;
    expect(line).toContain('run run-aaaa1111 keeps its hand-out (runs/run-aaaa1111)');
    const h = await t.ctx.db.query<{ handout: { name: string; words: string; items: string[]; by: string } }>('select handout from runs where id = $1', ['run-aaaa1111']);
    expect(h[0]!.handout).toMatchObject({ name: 'Cache bundle', words: 'AUTH-1 and AUTH-2, then AUTH-3 if both finish.', items: ['AUTH-1', 'AUTH-2', 'AUTH-3'], by: me.principal.userId });
    // It is not a kind of thing: the only item made for it is the order its items run as (VAN-3172 point 2).
    const made = await t.ctx.db.query<{ key: string; base: string }>("select i.key, coalesce(k.definition ->> 'root', k.definition ->> 'base') as base from items i join item_kinds k on k.id = i.kind_id where i.key not like 'AUTH-%'");
    expect(made.map((m) => m.base)).toEqual(made.length ? ['order'] : []);
    expect((await refusal(claim(t.ctx, me.principal, 'AUTH-2', undefined, 'c2', { words: 'Mine.' }))).message).toContain("a hand-out belongs to an agent's run");
    expect((await refusal(claim(t.ctx, a, 'AUTH-2', undefined, 'c3', { words: 'x', items: ['not a key'] }))).status).toBe(400);
  });

  test('runs/<scope> lists a window\'s runs newest first with their items, and names the windows beside it', async () => {
    const { t, me, ws, a, b } = await seeded();
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1', { name: 'Cache bundle', words: 'AUTH-1 then AUTH-2.' });
    await claim(t.ctx, a, 'AUTH-2', undefined, 'c2');
    await claim(t.ctx, b, 'AUTH-3', undefined, 'c3');
    const today = dayOf();
    const text = await runsThing(t.ctx, me.principal, ws.slug, undefined);
    const lines = text.split('\n');
    expect(lines[0]).toBe(`runs/${ws.slug}#day:${today}: 2 runs in ${(await whereOf(t.ctx, me.principal, ws.slug)).name} on today, newest first`);
    expect(lines[1]).toContain(`earlier: vantage_read runs/${ws.slug}#day:`);
    expect(lines[2]).toStartWith('- runs/run-bbbb2222 "claude-code run-bbbb", claude-code on laptop-1 for author@example.com');
    expect(lines[3]).toStartWith('- runs/run-aaaa1111 "Cache bundle"');
    // Each run's line says where its items stand now: this one still holds both.
    expect(lines[3]).toEndWith(': AUTH-1, AUTH-2; at work on AUTH-1, AUTH-2');
    // A window with nothing in it says so, and a part that names no window is refused.
    expect(await runsThing(t.ctx, me.principal, ws.slug, 'day:2020-01-01')).toContain('No agent run acted on items you can see in this window.');
    expect((await refusal(runsThing(t.ctx, me.principal, ws.slug, 'yesterday'))).status).toBe(400);
    // A reader who cannot see the items sees no runs.
    const stranger = await t.bearer('stranger');
    expect((await refusal(runsThing(t.ctx, stranger.principal, ws.slug, undefined))).status).toBe(404);
    // A full page names the read that goes on.
    const page = await runsIn(t.ctx, me.principal, await whereOf(t.ctx, me.principal, ws.slug), windowOf(`day:${today}`));
    expect(page.lanes.map((l) => l.bars.map((x) => x.key))).toEqual([['AUTH-3'], ['AUTH-1', 'AUTH-2']]);
    expect(page.more).toBeUndefined();
    // A run that ended with open work says so in its line, so a reader sees it without opening the run.
    await endRun(t.ctx, a);
    const ended = (await runsThing(t.ctx, me.principal, ws.slug, undefined)).split('\n').find((l) => l.startsWith('- runs/run-aaaa1111'));
    expect(ended).toEndWith('; stopped with work left, and nobody holds AUTH-1, AUTH-2');
  });

  test('runs/<run> answers the run whole: hand-out, items with size, time taken, and proof, items filed, events with renewals folded, and the runs beside it', async () => {
    const { t, me, a, b } = await seeded();
    await claim(t.ctx, b, 'AUTH-3', undefined, 'c0');
    await t.ctx.db.query("update runs set started_at = started_at - interval '1 hour' where id = 'run-bbbb2222'");
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1', { name: 'Cache bundle', words: 'AUTH-1 first.' });
    for (const k of ['r1', 'r2', 'r3']) await renew(t.ctx, a, 'AUTH-1', k);
    await move(t.ctx, a, 'AUTH-1', { to: 'doing' }, 'm1');
    await put(t.ctx, a, { kind: 'SW', title: 'Warm the cache on deploy' }, 'f0');
    await finish(t.ctx, a, 'AUTH-1', { move: 'done', run: { summary: 'Cached the prices.', proof: ['commit abc1234', '12 tests'] } }, 'f1');
    // A start kept to the microsecond, as the migration wrote older runs, still never places a run beside itself.
    await t.ctx.db.query("update runs set started_at = started_at + interval '1 microsecond' where id = 'run-aaaa1111'");
    const r = await runWhole(t.ctx, me.principal, 'run-aaaa1111');
    expect(r.name).toBe('Cache bundle');
    expect([r.agent, r.client, r.machine, r.person]).toEqual(['claude-code', 'claude-code', 'laptop-1', 'author@example.com']);
    expect(r.items.map((i) => [i.key, i.size, i.proof, !!i.shipped])).toEqual([['AUTH-1', 'medium', ['commit abc1234', '12 tests'], true]]);
    // AUTH-4 and AUTH-5 are the walk-in orders its claims opened, the hub's and never the run's own filing.
    expect(r.filed.map((f) => f.key)).toEqual(['AUTH-6']);
    expect(r.before?.id).toBe('run-bbbb2222');
    expect(r.after).toBeNull();
    const text = await runsThing(t.ctx, me.principal, 'run-aaaa1111', undefined);
    expect(text).toContain('name: Cache bundle');
    expect(text).toContain('machine: laptop-1');
    expect(text).toContain('earlier run: runs/run-bbbb2222');
    expect(text).toContain('Handed out by author@example.com');
    expect(text).toMatch(/- AUTH-1 Cache the prices \(size medium\): took (under a minute|\d+ m), shipped .* checked: commit abc1234; 12 tests/);
    expect(text).toContain('## Items filed (1)\n\n- AUTH-6 Warm the cache on deploy');
    // Renewals move the claim's end and leave no line of their own; the claim's line says it was extended (VAN-3121).
    expect(text).toMatch(/AUTH-1: started working on it, until [^,\n]*, extended\n/);
    expect(text).not.toContain('kept working on it');
    const events = await runsThing(t.ctx, me.principal, 'run-aaaa1111', 'events@0');
    expect(events.split('\n')[0]).toBe('runs/run-aaaa1111#events@0: events of "Cache bundle" after position 0, renewals folded');
    expect((await refusal(runsThing(t.ctx, me.principal, 'run-aaaa1111', 'items'))).status).toBe(400);
    // A person's own history of the item folds them the same way.
    const h = await history(t.ctx, await findItem(t.ctx, me.principal, 'AUTH-1'));
    expect(h.lines.filter((l) => l.includes('extended'))).toHaveLength(1);
    expect(h.lines.find((l) => l.includes('started working on it'))).toMatch(/, extended$/);
  });

  test('renewal events an older hub wrote still fold into their claim and count (VAN-3121)', async () => {
    const { t, me, a } = await seeded();
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    const id = (await findItem(t.ctx, me.principal, 'AUTH-1')).item.id;
    const later = new Date(Date.now() + 40 * 60_000).toISOString();
    for (const until of [new Date(Date.now() + 30 * 60_000).toISOString(), later]) {
      await itemTransaction(t.ctx.db, async (tx) => {
        await append(tx, { orgId: me.principal.orgId, itemId: id, before: await stateById(tx, id, true), data: { type: 'renewed', until }, actor: HUB, key: undefined, answer: '', named: () => [] });
      });
    }
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.claim!.until).toBe(later);
    const h = await history(t.ctx, await findItem(t.ctx, me.principal, 'AUTH-1'));
    expect(h.lines.find((l) => l.includes('started working on it'))).toContain('extended 2 times');
    expect(h.lines.some((l) => l.includes('kept working on it'))).toBe(false);
  });

  test('over HTTP, GET /runs answers the same text', async () => {
    const { t, me, ws, a } = await seeded();
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1', { words: 'Cache the prices.' });
    const scope = await t.json(`/api/v1/runs/${ws.slug}?w=day:${dayOf()}`, { headers: me.headers });
    expect(scope.status).toBe(200);
    expect(scope.body['text']).toBe(await runsThing(t.ctx, me.principal, ws.slug, `day:${dayOf()}`));
    const one = await t.json('/api/v1/runs/run-aaaa1111', { headers: me.headers });
    expect(one.body['text']).toBe(await runsThing(t.ctx, me.principal, 'run-aaaa1111', undefined));
    expect((await t.json('/api/v1/items/AUTH-2/hold', { method: 'POST', headers: { ...me.headers, 'idempotency-key': 'k1' }, body: JSON.stringify({ handout: { words: 'x' } }) })).status).toBe(400);
  });

  test('a laptop bridge sends the hand-out it was given with its first claim, and only until one lands', async () => {
    const { t, me } = await seeded();
    expect(handoutFrom('AUTH-1, then AUTH-2.')).toEqual({ words: 'AUTH-1, then AUTH-2.' });
    expect(handoutFrom(' ')).toBeUndefined();
    expect(handoutFrom('{"name": "Cache bundle", "words": "AUTH-1 first.", "items": ["AUTH-1"]}')).toEqual({ name: 'Cache bundle', words: 'AUTH-1 first.', items: ['AUTH-1'] });
    expect(() => handoutFrom('{"name": "no words"}')).toThrow('VANTAGE_HANDOUT is not a hand-out');
    const lap = await laptop(t, { url: 'http://hub.test', token: me.token }, { run: 'session-9', handout: { name: 'Cache bundle', words: 'AUTH-1 first.' } });
    expect(await lap.call('vantage_item', { actions: [{ item: 'AUTH-1', claim: true }] })).toContain('run session-9 keeps its hand-out');
    expect(await lap.call('vantage_item', { actions: [{ item: 'AUTH-2', claim: true }] })).not.toContain('hand-out');
    expect(await runsThing(t.ctx, me.principal, 'session-9', undefined)).toContain('name: Cache bundle');
  });

  test("a run's page draws the same answer: what it was handed, its steps folded, what it changed, its proof, and the runs beside it; the Runs tab leads to the Floor", async () => {
    const { t, me, ws, a, b } = await seeded();
    await claim(t.ctx, b, 'AUTH-3', undefined, 'c0');
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1', { name: 'Cache bundle', words: 'AUTH-1 first.', items: ['AUTH-1'] });
    await move(t.ctx, a, 'AUTH-1', { to: 'doing' }, 'm1');
    await finish(t.ctx, a, 'AUTH-1', { move: 'done', run: { summary: 'Cached the prices.', proof: ['12 tests'] } }, 'f1');
    const one = (await pageModel(t, '/runs/run-aaaa1111', me.headers, 'run')).view;
    expect(one.title).toBe('Cache bundle');
    expect(one.handout?.words).toBe('AUTH-1 first.');
    expect(one.proofs.map((x) => x.proof)).toEqual(['12 tests']);
    expect(one.before).toBe('/runs/run-bbbb2222');
    expect((await t.app.request(`/w/${ws.slug}?tab=runs`, { headers: me.headers })).headers.get('location')).toBe(`/floor?space=${ws.slug}`);
    expect((await t.app.request('/runs/nothing-here', { headers: me.headers })).status).toBe(404);
  });

  test('the migration gives older agent events the run of the claim that held them, and keeps a person\'s own acts out', async () => {
    const { t, me, a } = await seeded();
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    await note(t.ctx, a, 'AUTH-1', 'Working.', 'n1');
    await note(t.ctx, me.principal, 'AUTH-1', 'Mine.', 'n2');
    // As it stood before runs were kept.
    await t.ctx.db.query('update item_events set run = null');
    await t.ctx.db.query('delete from runs');
    const sql = readFileSync(join(MIGRATIONS_DIR, '0071_runs.sql'), 'utf8');
    await t.ctx.db.exec(sql.slice(sql.indexOf('with claims as')));
    const rows = await t.ctx.db.query<{ type: string; run: string | null }>("select e.type, e.run from item_events e join items i on i.id = e.item_id where i.key = 'AUTH-1' order by e.position");
    expect(rows).toEqual([
      { type: 'created', run: null },
      { type: 'claimed', run: 'run-aaaa1111' },
      { type: 'noted', run: 'run-aaaa1111' },
      { type: 'noted', run: null },
    ]);
    expect((await t.ctx.db.query<{ id: string; events: number }>('select id, events from runs')).map((r) => [r.id, Number(r.events)])).toEqual([['run-aaaa1111', 2]]);
  });
});
