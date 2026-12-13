/** Past sessions are joined from this machine's transcripts (VAN-3167): what a transcript tells, which session made each event, and the whole join against a hub. */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testApp } from '../packages/hub/src/testing.ts';
import { createAgent } from '../packages/hub/src/auth/agents.ts';
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import { floorRuns } from '../packages/hub/src/floor/read.ts';
import { note, put } from '../packages/hub/src/tracking/write.ts';
import { joinPast, place, readSession } from './sessions-join.mjs';

const HUB = 'https://hub.example.com';
const at = (seconds: number): string => new Date(Date.parse('2026-12-01T10:00:00.000Z') + seconds * 1000).toISOString();

const asked = (when: string, text: string, session?: string): string => JSON.stringify({ type: 'user', timestamp: when, cwd: '/work/shop', ...(session ? { sessionId: session } : {}), message: { role: 'user', content: text } });
const used = (when: string, id: string, name: string, input: unknown): string => JSON.stringify({ type: 'assistant', timestamp: when, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
const answered = (when: string, id: string, text: string): string => JSON.stringify({ type: 'user', timestamp: when, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }] }] } });
const TOOL = 'mcp__plugin_vantage_vantage__vantage_patch';

describe('what a transcript tells', () => {
  const main = [
    JSON.stringify({ type: 'user', timestamp: at(0), isMeta: true, message: { role: 'user', content: '<command-name>/clear</command-name>' } }),
    asked(at(1), 'Why is the checkout test flaky?\nLook at the cache first.'),
    used(at(10), 't1', TOOL, { edits: [{ address: 'SW-12', old: 'a', new: 'b' }] }),
    answered(at(11), 't1', `saved SW-12 (body) ${HUB}/w/shop/work/SW-12`),
    used(at(20), 't2', 'mcp__plugin_vantage_vantage__vantage_write', { address: 'SW', text: 'title: Read through the cache' }),
    answered(at(22), 't2', 'saved SW-13'),
    used(at(30), 't3', 'Bash', { command: 'ls -la' }),
    answered(at(31), 't3', 'SW-99 is only a file name here'),
    used(at(40), 't4', 'Bash', { command: 'curl -s https://hub.example.com/api/v1/items/SW-14/notes -d @note.json' }),
    used(at(50), 't5', 'Read', { file_path: '/work/shop/notes.md' }),
    // A folder named for the hub is no call to it, yet a shell call that names an item is kept: it may run a script that calls. The hub's own command is a call.
    used(at(52), 't6', 'Bash', { command: 'cd /work/vantage && python3 close.py SW-98' }),
    answered(at(53), 't6', `closed SW-96 ${HUB}/w/shop/work/SW-96`),
    used(at(53), 't8', 'Bash', { command: 'cd /work/vantage && make check' }),
    used(at(54), 't7', 'Bash', { command: 'cd /work/shop && vantage item SW-16 --note done' }),
    answered(at(55), 't7', 'noted'),
    // A call copied in from the session this one was resumed from is that session's.
    JSON.stringify({ type: 'assistant', timestamp: at(-300), sessionId: 'sess-0', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't0', name: TOOL, input: { edits: [{ address: 'SW-97' }] } }] } }),
    'not json',
    JSON.stringify({ type: 'assistant', timestamp: at(90), message: { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] } }),
  ].join('\n');
  const helper = [used(at(60), 'h1', TOOL, { edits: [{ address: 'SW-15' }] }), answered(at(61), 'h1', 'saved SW-15'), JSON.stringify({ type: 'assistant', timestamp: at(500), message: { role: 'assistant', content: [] } })].join('\n');

  test('its times, its first prompt, its folder, and each hub call with the items it and its answer name', () => {
    const s = readSession('sess-1', [main, helper], HUB);
    expect([s.run, s.title, s.started, s.ended, s.dir, s.spoke]).toEqual(['sess-1', 'Why is the checkout test flaky?', at(0), at(90), '/work/shop', true]);
    // A write's new item is named only by its answer; a shell call counts when it speaks to the hub; a call with no answer is taken to run a minute.
    expect(s.calls.map((c) => [(c.from - Date.parse(at(0))) / 1000, (c.to - Date.parse(at(0))) / 1000, [...c.keys].sort(), c.shell, c.speaks])).toEqual([
      [10, 11, ['SW-12'], false, true],
      [20, 22, ['SW-13'], false, true],
      [40, 100, ['SW-14'], true, true],
      [52, 53, ['SW-98'], true, false],
      [54, 55, ['SW-16'], true, true],
      [60, 61, ['SW-15'], false, true],
    ]);
  });

  test('a session that only called another hub never spoke to this one, and a line copied from another session moves no time', () => {
    const other = [asked(at(-500), 'An older session', 'sess-0'), asked(at(5), 'Check the numbers', 'sess-2'), used(at(6), 't1', TOOL, { edits: [{ address: 'SW-12' }] }), answered(at(7), 't1', 'saved SW-12 https://another.example.com/w/shop/work/SW-12')].join('\n');
    const s = readSession('sess-2', [other], HUB);
    expect([s.spoke, s.started, s.calls.length]).toEqual([false, at(5), 1]);
    // A fork carries the lines of the session it left under its own id: those calls were that session's.
    const fork = [JSON.stringify({ type: 'assistant', timestamp: at(-400), sessionId: 'sess-2', forkedFrom: { sessionId: 'sess-0', messageUuid: 'm1' }, message: { role: 'assistant', content: [{ type: 'tool_use', id: 't9', name: TOOL, input: { edits: [{ address: 'SW-40' }] } }] } }), other].join('\n');
    const forked = readSession('sess-2', [fork], HUB);
    expect([forked.started, forked.calls.length]).toEqual([at(5), 1]);
  });
});

describe('which session made each event', () => {
  const session = (run: string, calls: readonly (readonly [number, number, string])[]) => ({ run, spoke: true, started: at(0), ended: at(900), calls: calls.map(([from, to, key]) => ({ from: Date.parse(at(from)), to: Date.parse(at(to)), keys: new Set([key]) })) });
  const event = (part: string, position: number, seconds: number, key: string) => ({ part, position, at: at(seconds), key });

  test('a connection goes whole to the session that made more of its events than any other, and to nobody on a tie', () => {
    const sessions = [session('sess-a', [[10, 12, 'SW-1'], [20, 21, 'SW-2']]), session('sess-b', [[100, 101, 'SW-1'], [300, 301, 'SW-3'], [302, 303, 'SW-4']])];
    const parts = [{ id: 'mcp:c1', whole: true }, { id: 'mcp:c2', whole: true }, { id: 'mcp:c3', whole: true }, { id: 'mcp:c4', whole: true }];
    const out = place(sessions, parts, [
      // Two of three events are sess-a's calls: the third, which no call names, goes with them.
      event('mcp:c1', 1, 11, 'SW-1'),
      event('mcp:c1', 2, 12.3, 'SW-1'),
      event('mcp:c1', 3, 50, 'SW-9'),
      event('mcp:c1', 4, 20.5, 'SW-2'),
      event('mcp:c2', 5, 100.5, 'SW-1'),
      // One event each way: nobody's.
      event('mcp:c3', 6, 300.5, 'SW-3'),
      event('mcp:c3', 7, 20, 'SW-2'),
      // No call covers it.
      event('mcp:c4', 8, 600, 'SW-1'),
    ]);
    expect([...out.pieces]).toEqual([['sess-a', [{ part: 'mcp:c1' }]], ['sess-b', [{ part: 'mcp:c2' }]]]);
    expect(out.placed).toBe(5);
    expect(out.left.map((l) => [l.part, l.events])).toEqual([['mcp:c3', 2], ['mcp:c4', 1]]);
  });

  test('a call that names an item by a key it once held made its event', () => {
    const sessions = [session('sess-a', [[10, 12, 'SHOP-7']]), session('sess-b', [[10, 12, 'SW-2']])];
    const events = [event('agent:agt_1', 1, 11, 'SW-7')];
    const lump = [{ id: 'agent:agt_1', whole: false }];
    // Both calls were in flight, and neither names the key the item holds now.
    expect(place(sessions, lump, events).placed).toBe(0);
    const out = place(sessions, lump, events, { 'SW-7': ['SHOP-7'] });
    expect([...out.pieces]).toEqual([['sess-a', [{ part: 'agent:agt_1', first: 1, last: 1 }]]]);
    expect([out.placed, out.named]).toEqual([1, 1]);
    // The item took another number since, and the key it holds now named another item then: only the key of that time counts.
    const then = place(sessions, lump, [{ ...event('agent:agt_1', 1, 11, 'SW-2'), was: 'SHOP-7' }]);
    expect([...then.pieces.keys()]).toEqual(['sess-a']);
  });

  test('a run of many sessions goes by stretches, which end at an event nobody, or more than one session, could have made', () => {
    const sessions = [session('sess-a', [[10, 12, 'SW-1'], [30, 31, 'SW-1'], [70, 71, 'SW-5']]), session('sess-b', [[20, 21, 'SW-2'], [70, 71, 'SW-5']])];
    const out = place(sessions, [{ id: 'agent:agt_1', whole: false }], [
      event('agent:agt_1', 1, 10, 'SW-1'),
      event('agent:agt_1', 2, 11, 'SW-1'),
      event('agent:agt_1', 3, 20, 'SW-2'),
      event('agent:agt_1', 4, 30, 'SW-1'),
      event('agent:agt_1', 5, 50, 'SW-1'),
      event('agent:agt_1', 6, 30.5, 'SW-1'),
      event('agent:agt_1', 7, 70.5, 'SW-5'),
    ]);
    expect([...out.pieces]).toEqual([
      ['sess-a', [{ part: 'agent:agt_1', first: 1, last: 2 }, { part: 'agent:agt_1', first: 4, last: 4 }, { part: 'agent:agt_1', first: 6, last: 6 }]],
      ['sess-b', [{ part: 'agent:agt_1', first: 3, last: 3 }]],
    ]);
    expect([out.placed, out.named, out.alone, out.left.map((l) => l.events)]).toEqual([5, 5, 0, [2]]);
  });

  test('a bulk call names no item: its events go to the only session with a call to the hub in flight, a shell call when they came outside MCP, and never for a connection', () => {
    const shell = (run: string, from: number, to: number, key: string, speaks: boolean) => ({ run, spoke: true, started: at(0), ended: at(900), calls: [{ from: Date.parse(at(from)), to: Date.parse(at(to)), keys: new Set(key ? [key] : []), shell: true, speaks }] });
    // sess-e ran a script of its own that names an item and nothing of the hub: it makes that item's event, and no other.
    const sessions = [shell('sess-a', 10, 40, '', true), session('sess-b', [[100, 101, 'SW-2']]), session('sess-c', [[200, 201, 'SW-3']]), session('sess-d', [[200, 201, 'SW-4']]), shell('sess-e', 300, 301, 'SW-5', false)];
    const out = place(sessions, [{ id: 'agent:agt_1', whole: false }, { id: 'mcp:c9', whole: true }], [
      { ...event('agent:agt_1', 1, 15, 'SW-7'), surface: 'api' },
      { ...event('agent:agt_1', 2, 16, 'SW-8'), surface: 'api' },
      { ...event('agent:agt_1', 3, 17, 'SW-9'), surface: 'mcp' },
      { ...event('agent:agt_1', 4, 100.5, 'SW-9'), surface: 'mcp' },
      // Two sessions had a call in flight and neither names the item.
      { ...event('agent:agt_1', 5, 200.5, 'SW-9'), surface: 'mcp' },
      { ...event('agent:agt_1', 6, 300.5, 'SW-5'), surface: 'api' },
      { ...event('agent:agt_1', 7, 300.6, 'SW-9'), surface: 'api' },
      // Only a tool call was in flight, and the hub got this one by the API: some script nobody saw made it.
      { ...event('agent:agt_1', 8, 100.6, 'SW-9'), surface: 'api' },
      { ...event('mcp:c9', 9, 100.5, 'SW-9'), surface: 'mcp' },
    ]);
    // A script may speak MCP itself, so the shell call in flight made the third event too.
    expect([...out.pieces]).toEqual([
      ['sess-a', [{ part: 'agent:agt_1', first: 1, last: 3 }]],
      ['sess-b', [{ part: 'agent:agt_1', first: 4, last: 4 }]],
      ['sess-e', [{ part: 'agent:agt_1', first: 6, last: 6 }]],
    ]);
    expect([out.placed, out.named, out.alone, out.left.map((l) => [l.part, l.events])]).toEqual([5, 1, 4, [['agent:agt_1', 3], ['mcp:c9', 1]]]);
  });
});

describe('the whole join', () => {
  test('a machine joins its sessions on its hub: a connection whole, a session the hub lacked, and nothing for a session that never called it', async () => {
    const t = await testApp();
    const me = await t.bearer('author');
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p0');
    const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'shop', client: 'claude-code', host: 'laptop-1' });
    const connection: Principal = { ...me.principal, agent: { id: agent.id, label: 'shop on laptop-1' }, surface: 'mcp', run: 'mcp:c1' };
    const before = new Date(Date.now() - 1000).toISOString();
    await note(t.ctx, connection, 'AUTH-1', 'The cache key leaves out the currency.', 'n1');
    await note(t.ctx, connection, 'AUTH-1', 'Fixed in the key builder.', 'n2');
    const after = new Date(Date.now() + 1000).toISOString();

    const projects = mkdtempSync(join(tmpdir(), 'vantage-join-'));
    mkdirSync(join(projects, '-work-shop'));
    const write = (run: string, lines: string[]): void => writeFileSync(join(projects, '-work-shop', `${run}.jsonl`), lines.join('\n'));
    write('sess-1', [asked(before, 'Why is the checkout test flaky?'), used(before, 't1', TOOL, { edits: [{ address: 'AUTH-1' }] }), answered(after, 't1', `saved AUTH-1 ${HUB}/w/${ws.slug}/work/AUTH-1`)]);
    write('sess-2', [asked(before, 'Rename the variable'), used(before, 't1', 'Read', { file_path: '/work/shop/a.ts' })]);
    const lines: string[] = [];
    const fetched = (url: string, init?: RequestInit): Promise<Response> => Promise.resolve(t.app.request(url.slice(HUB.length), init));
    const run = (dry: boolean) => joinPast({ hub: HUB, token: me.token, projects, dry, machine: 'laptop-1', fetch: fetched, log: (l) => lines.push(l) });

    // A dry run says what it would join and sends nothing.
    expect(await run(true)).toMatchObject({ sessions: 2, called: 1, made: 0, pieces: 1, events: 2 });
    expect((await floorRuns(t.ctx, me.principal, { conversations: true })).map((r) => r.id)).toEqual(['mcp:c1']);
    expect(await run(false)).toMatchObject({ sessions: 2, called: 1, made: 1, pieces: 1, events: 2, left: [], refused: [] });
    const floor = await floorRuns(t.ctx, me.principal, { conversations: true });
    expect(floor.map((r) => [r.id, r.name, r.agent.host])).toEqual([['sess-1', 'Why is the checkout test flaky?', 'laptop-1']]);
    // Run again, it finds nothing left to place.
    expect(await run(false)).toMatchObject({ made: 0, pieces: 0, events: 0, refused: [] });
    expect(lines.some((l) => l.includes('2 sessions') && l.includes('1 called'))).toBe(true);
  });
});
