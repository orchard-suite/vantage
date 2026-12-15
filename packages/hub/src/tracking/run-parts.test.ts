/** Past sessions are joined from their pieces (VAN-3167): a connection's run whole, a run of many sessions by stretches, and only by their own person. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { eventKeys } from '../models/event-keys.ts';
import { follow } from '../models/model.ts';
import { floorRuns } from '../floor/read.ts';
import { runMarks } from '../floor/spans.ts';
import { beat } from './liveness.ts';
import { note, put } from './write.ts';
import { runWhole } from './runs.ts';
import { runsThing } from './runs-text.ts';
import { makeSeries } from './codes.ts';
import { intoSeries } from './rekey.ts';
import { joinSessions, piecesOf, sessionOf, type PastSession } from './run-parts.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;
const HOUR = 3_600_000;
const ago = (hours: number): string => new Date(Date.now() - hours * HOUR).toISOString();
const [FROM, TO] = [new Date(Date.now() - 24 * HOUR), new Date(Date.now() + HOUR)];

const base = world(async (t) => {
  const me = await t.bearer('author');
  const other = await t.bearer('stranger');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  for (const [i, title] of ['Cache the prices', 'Read through the cache'].entries()) await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'me' }, `p${i}`);
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'shop', client: 'claude-code', host: 'laptop-1' });
  const as: Principal = { ...me.principal, agent: { id: agent.id, label: 'shop on laptop-1' }, surface: 'mcp' };
  return { agent, as, me, other };
});

async function seeded() {
  const t = await base();
  const { agent, as, me, other } = t.made;
  /** A call that names its run, and one that names none: the hub files it under the agent. */
  const run = (id: string): Principal => ({ ...as, run: id });
  const rows = (): Promise<{ id: string; events: number }[]> => t.ctx.db.query<{ id: string; events: number }>('select id, events from runs order by id');
  const keys = async (): Promise<string[]> => (await t.ctx.db.query<{ key: string; position: string }>("select key, position from event_keys where key like 'run:%' order by position, key")).map((k) => `${k.key}@${k.position}`);
  return { t, me, other, as, run, rows, keys, lump: `agent:${agent.id}` };
}

const past = (run: string, pieces: PastSession['pieces'], title = 'Why is the checkout test flaky?'): PastSession => ({ run, title, started: ago(3), ended: ago(2), seat: { machine: 'laptop-1', app: 'Claude Code', dir: '/work/shop' }, pieces });

describe('past sessions', () => {
  test('an item that changed its key is offered with the key it held, since a transcript names it by that one', async () => {
    const { t, me, run } = await seeded();
    await note(t.ctx, run('mcp:c1'), 'AUTH-1', 'The cache key leaves out the currency.', 'n1');
    await note(t.ctx, run('mcp:c1'), 'AUTH-2', 'The read path skips the cache on a miss.', 'n2');
    expect((await piecesOf(t.ctx, me.principal, FROM, TO)).held).toBeUndefined();
    // The space takes another code: every key under it follows, and each item still answers to the one it held.
    await t.ctx.db.query("update key_codes set code = 'TILL' where code = 'AUTH' and retired_at is null");
    const open = await piecesOf(t.ctx, me.principal, FROM, TO);
    expect(open.events.map((e) => e.key)).toEqual(['TILL-1', 'TILL-2']);
    expect(open.held).toEqual({ 'TILL-1': ['AUTH-1'], 'TILL-2': ['AUTH-2'] });
  });

  test('an item that took another number says which key it held as each event was written', async () => {
    const { t, me, run } = await seeded();
    await note(t.ctx, run('mcp:c1'), 'AUTH-1', 'The cache key leaves out the currency.', 'n1');
    const item = (await t.ctx.db.query<{ id: string; workspace_id: string }>("select id, workspace_id from item_rows where key = 'AUTH-1'"))[0]!;
    const moved = await t.ctx.db.transaction(async (tx) => intoSeries(tx, me.principal.orgId, [item.id], await makeSeries(tx, me.principal.orgId, item.workspace_id, 'TILL')));
    expect(moved.map((m) => [m.from, m.to])).toEqual([['AUTH-1', 'TILL-1']]);
    await note(t.ctx, run('mcp:c1'), 'TILL-1', 'The read path skips the cache on a miss.', 'n2');
    const open = await piecesOf(t.ctx, me.principal, FROM, TO);
    // The note written before the move names the key of that time; the one after it needs none.
    expect(open.events.map((e) => [e.key, e.was])).toEqual([['TILL-1', 'AUTH-1'], ['TILL-1', undefined]]);
  });

  test('a connection\'s run joins its session whole: the session is made, every read finds the events under it, and the piece\'s address opens it', async () => {
    const { t, me, as, run, rows, keys } = await seeded();
    await note(t.ctx, run('mcp:c1'), 'AUTH-1', 'The cache key leaves out the currency.', 'n1');
    await note(t.ctx, run('mcp:c1'), 'AUTH-2', 'The read path skips the cache on a miss.', 'n2');
    // The keys are filed before the join, so the join moves kept keys and not only the unfiled tail.
    await follow(t.ctx.db, eventKeys);
    const open = await piecesOf(t.ctx, me.principal, FROM, TO);
    expect(open.parts).toEqual([{ id: 'mcp:c1', whole: true }]);
    expect(open.events.map((e) => [e.part, e.key, e.type, e.surface])).toEqual([['mcp:c1', 'AUTH-1', 'noted', 'mcp'], ['mcp:c1', 'AUTH-2', 'noted', 'mcp']]);

    const joined = await joinSessions(t.ctx, as, [past('sess-9', [{ part: 'mcp:c1' }])]);
    expect(joined.sessions).toEqual([{ run: 'sess-9', made: true, pieces: 1, events: 2, refused: [] }]);
    expect(await rows()).toEqual([{ id: 'sess-9', events: 2 }]);
    expect(await sessionOf(t.ctx.db, me.principal.orgId, 'mcp:c1')).toBe('sess-9');
    // The session's run reads whole, by what its person first asked, with the piece's acts as its marks.
    const floor = await floorRuns(t.ctx, me.principal, { conversations: true });
    expect(floor.map((r) => [r.id, r.name, r.live])).toEqual([['sess-9', 'Why is the checkout test flaky?', false]]);
    expect((await runMarks(t.ctx, me.principal, ['sess-9'], FROM, TO)).map((m) => [m.run, m.key])).toEqual([['sess-9', 'AUTH-1'], ['sess-9', 'AUTH-2']]);
    expect((await runWhole(t.ctx, me.principal, 'sess-9')).events.length).toBe(2);
    expect(await runsThing(t.ctx, me.principal, 'mcp:c1', undefined)).toContain('run: sess-9');
    expect((await t.app.request('/runs/mcp%3Ac1', { headers: me.headers, redirect: 'manual' })).headers.get('location')).toBe('/runs/sess-9');
    // Nothing is left to place, and the keys built again say the same.
    expect((await piecesOf(t.ctx, me.principal, FROM, TO)).events).toEqual([]);
    const before = await keys();
    expect(before.map((k) => k.split('@')[0])).toEqual(['run:sess-9', 'run:sess-9']);
    await t.ctx.db.transaction((tx) => eventKeys.rebuild(tx, Number.MAX_SAFE_INTEGER));
    expect(await keys()).toEqual(before);
    // The same join again changes nothing; a call the old connection still makes counts for its session.
    expect((await joinSessions(t.ctx, as, [past('sess-9', [{ part: 'mcp:c1' }])])).sessions[0]).toMatchObject({ made: false, pieces: 0, events: 0, refused: [] });
    await note(t.ctx, run('mcp:c1'), 'AUTH-1', 'Fixed in the key builder.', 'n3');
    expect(await rows()).toEqual([{ id: 'sess-9', events: 3 }]);
    expect((await runWhole(t.ctx, me.principal, 'sess-9')).events.length).toBe(3);
  });

  test('a stretch named on a later pass joins around the events joined before it', async () => {
    const { t, me, as, rows, keys, lump } = await seeded();
    for (const [i, text] of ['First of one session.', 'One of another.', 'Second of the first.', 'Another of the other.', 'Third of the first.'].entries()) await note(t.ctx, as, 'AUTH-1', text, `n${i}`);
    const [a, b, c, d, e] = (await piecesOf(t.ctx, as, FROM, TO)).events.map((x) => x.position) as [number, number, number, number, number];
    await joinSessions(t.ctx, as, [past('sess-b', [{ part: lump, first: b, last: b }, { part: lump, first: d, last: d }], 'Check the cache numbers')]);
    // The machine is offered only what is left, so the three it places now read as one stretch.
    expect((await piecesOf(t.ctx, as, FROM, TO)).events.map((x) => x.position)).toEqual([a, c, e]);
    const joined = await joinSessions(t.ctx, as, [past('sess-a', [{ part: lump, first: a, last: e }])]);
    expect(joined.sessions.map((s) => [s.run, s.pieces, s.events, s.refused])).toEqual([['sess-a', 1, 3, []]]);
    expect(await rows()).toEqual([{ id: 'sess-a', events: 3 }, { id: 'sess-b', events: 2 }]);
    expect((await runWhole(t.ctx, me.principal, 'sess-a')).events.map((x) => x.position)).toEqual([a, c, e]);
    expect((await runWhole(t.ctx, me.principal, 'sess-b')).events.map((x) => x.position)).toEqual([b, d]);
    // The keys built again say the same, and the same join again changes nothing.
    await follow(t.ctx.db, eventKeys);
    const before = await keys();
    await t.ctx.db.transaction((tx) => eventKeys.rebuild(tx, Number.MAX_SAFE_INTEGER));
    expect(await keys()).toEqual(before);
    expect((await joinSessions(t.ctx, as, [past('sess-a', [{ part: lump, first: a, last: e }])])).sessions[0]).toMatchObject({ pieces: 0, events: 0, refused: [] });
  });

  test('a run that held the calls of many sessions joins by stretches, and what nobody placed stays its own', async () => {
    const { t, me, as, rows, lump } = await seeded();
    for (const [i, text] of ['First of one session.', 'One of another session.', 'Second of the first.', 'Nobody knows whose.'].entries()) await note(t.ctx, as, 'AUTH-1', text, `n${i}`);
    const open = await piecesOf(t.ctx, as, FROM, TO);
    expect(open.parts).toEqual([{ id: lump, whole: false }]);
    const [a, b, c, d] = open.events.map((e) => e.position) as [number, number, number, number];
    const joined = await joinSessions(t.ctx, as, [past('sess-a', [{ part: lump, first: a, last: a }, { part: lump, first: c, last: c }]), past('sess-b', [{ part: lump, first: b, last: b }], 'Check the cache numbers')]);
    expect(joined.sessions.map((s) => [s.run, s.made, s.pieces, s.events, s.refused])).toEqual([['sess-a', true, 2, 2, []], ['sess-b', true, 1, 1, []]]);
    expect(await rows()).toEqual([{ id: lump, events: 1 }, { id: 'sess-a', events: 2 }, { id: 'sess-b', events: 1 }]);
    expect((await runWhole(t.ctx, me.principal, 'sess-a')).events.map((e) => e.position)).toEqual([a, c]);
    expect((await runWhole(t.ctx, me.principal, lump)).events.map((e) => e.position)).toEqual([d]);
    expect((await piecesOf(t.ctx, as, FROM, TO)).events.map((e) => e.position)).toEqual([d]);
    // A stretch one session holds is never another's, and the run that still holds events is no piece whole of a third.
    const again = await joinSessions(t.ctx, as, [past('sess-c', [{ part: lump, first: a, last: d }])]);
    expect(again.sessions[0]!.refused).toEqual([`${lump} is already joined to sess-a there`]);
    // The last stretch placed, the run that held them is gone.
    await joinSessions(t.ctx, as, [past('sess-b', [{ part: lump, first: d, last: d }])]);
    expect(await rows()).toEqual([{ id: 'sess-a', events: 2 }, { id: 'sess-b', events: 2 }, { id: 'sess-c', events: 0 }]);
  });

  test('a session the hub never heard of is added with no piece, for its own person', async () => {
    const { t, me, other, as } = await seeded();
    expect((await joinSessions(t.ctx, as, [past('sess-old', [], 'Walk me through the cache\nand the rest')])).sessions).toEqual([{ run: 'sess-old', made: true, pieces: 0, events: 0, refused: [] }]);
    const [mine] = await floorRuns(t.ctx, me.principal, { conversations: true });
    expect([mine!.id, mine!.name, mine!.live, mine!.item]).toEqual(['sess-old', 'Walk me through the cache', false, null]);
    const row = (await t.ctx.db.query<{ started_at: Date; ended: string; seat: { machine: string } }>("select started_at, ended, seat from runs where id = 'sess-old'"))[0]!;
    expect([Math.round((Date.now() - row.started_at.getTime()) / HOUR), row.ended, row.seat.machine]).toEqual([3, 'exited', 'laptop-1']);
    expect(await floorRuns(t.ctx, other.principal, { conversations: true })).toEqual([]);
  });

  test('a person joins only their own runs, a machine only its own agent\'s unnamed calls, and a session or a job is never a piece', async () => {
    const { t, me, other, as, run, lump } = await seeded();
    await note(t.ctx, run('mcp:c1'), 'AUTH-1', 'Mine.', 'n1');
    // The calls that named no run are their machine's to place: a token that names no agent, and my agent on another machine, are offered none and join none.
    await note(t.ctx, as, 'AUTH-1', 'Named no run.', 'n0');
    const elsewhere = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'shop', client: 'claude-code', host: 'laptop-2' });
    const far: Principal = { ...me.principal, agent: { id: elsewhere.id, label: 'shop on laptop-2' }, surface: 'mcp' };
    const here = await piecesOf(t.ctx, as, FROM, TO);
    expect(here.parts.map((x) => x.id).sort()).toEqual([lump, 'mcp:c1']);
    for (const who of [me.principal, far]) expect((await piecesOf(t.ctx, who, FROM, TO)).parts.map((x) => x.id)).toEqual(['mcp:c1']);
    const unnamed = here.events.find((e) => e.part === lump)!.position;
    expect((await joinSessions(t.ctx, far, [past('sess-f', [{ part: lump, first: unnamed, last: unnamed }])])).sessions[0]!.refused).toEqual([
      `${lump} holds the calls of an agent that never signed in from this machine, so this machine's sessions made none of them`,
    ]);
    await beat(t.ctx, run('sess-live'), undefined);
    await note(t.ctx, { ...run('job-ins_1-01'), background: { kind: 'routine', ref: 'ins_1' } }, 'AUTH-1', 'Nothing shipped.', 'n2');
    const agent = await createAgent(t.ctx.db, { orgId: other.principal.orgId, userId: other.principal.userId, name: 'theirs', client: 'claude-code', host: 'laptop-2' });
    const them: Principal = { ...other.principal, agent: { id: agent.id, label: 'theirs on laptop-2' }, surface: 'mcp' };
    // Another person takes neither my piece nor my session.
    expect((await joinSessions(t.ctx, them, [past('sess-x', [{ part: 'mcp:c1' }])])).sessions[0]!.refused).toEqual(['mcp:c1 is no run of yours']);
    expect((await joinSessions(t.ctx, them, [past('sess-live', [])])).sessions[0]!.refused).toEqual(['sess-live is no run of yours']);
    expect((await piecesOf(t.ctx, other.principal, FROM, TO)).parts).toEqual([]);
    const mine = await joinSessions(t.ctx, as, [past('sess-9', [{ part: 'sess-live' }, { part: 'job-ins_1-01' }, { part: 'sess-9' }, { part: 'mcp:none' }])]);
    expect(mine.sessions[0]!.refused).toEqual(['sess-live is a session or a job of its own, never a piece of another', 'job-ins_1-01 is a session or a job of its own, never a piece of another', 'sess-9 is the session itself', 'mcp:none is no run of yours']);
    // A piece is one session's; a session with pieces is never a piece itself.
    await joinSessions(t.ctx, as, [past('sess-9', [{ part: 'mcp:c1' }])]);
    expect((await joinSessions(t.ctx, as, [past('sess-8', [{ part: 'mcp:c1' }])])).sessions[0]!.refused).toEqual(['mcp:c1 is already joined to sess-9 there']);
    expect((await joinSessions(t.ctx, them, [past('sess-x', [{ part: 'mcp:c1' }])])).sessions[0]!.refused).toEqual(['mcp:c1 is no run of yours']);
    expect((await joinSessions(t.ctx, as, [past('mcp:c1', [])])).sessions[0]!.refused).toEqual(['mcp:c1 is a run the hub named, so it is no session']);
    expect(me.principal.userId).not.toBe(other.principal.userId);
  });

  test('the routes: a machine reads what to place and joins it with its token', async () => {
    const { t, me, run } = await seeded();
    await note(t.ctx, run('mcp:c2'), 'AUTH-2', 'From the connection.', 'n1');
    const read = await t.json(`/api/v1/past-sessions?from=${encodeURIComponent(FROM.toISOString())}&to=${encodeURIComponent(TO.toISOString())}`, { headers: me.headers });
    expect([read.status, (read.body['parts'] as unknown[]).length, (read.body['events'] as unknown[]).length]).toEqual([200, 1, 1]);
    expect((await t.json('/api/v1/past-sessions?from=nope&to=never', { headers: me.headers })).status).toBe(400);
    // A token that names no agent joins a piece, whose agent the session takes; it adds no session of its own.
    const sent = await t.json('/api/v1/past-sessions', { method: 'POST', headers: me.headers, body: JSON.stringify({ sessions: [past('sess-7', [{ part: 'mcp:c2' }]), past('sess-6', [])] }) });
    expect(sent.status).toBe(200);
    expect((sent.body['sessions'] as { run: string; made: boolean; refused: string[] }[]).map((s) => [s.run, s.made, s.refused.length])).toEqual([['sess-7', true, 0], ['sess-6', false, 1]]);
  });
});
