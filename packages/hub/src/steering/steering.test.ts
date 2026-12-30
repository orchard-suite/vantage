/** A department steers its programs (VAN-3086): steering as text, the queue it orders, sort: lineup, and the lineup a drag writes. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { HttpError } from '../http.ts';
import { move, put } from '../tracking/write.ts';
import { queue, queueText } from '../tracking/queue.ts';
import { runQuery } from '../tracking/query-read.ts';
import { queryRoadmap } from '../tracking/roadmap-view.ts';
import { read } from '../text/read.ts';
import { patch, write } from '../text/change.ts';
import { claim } from '../tracking/work.ts';
import { placeInLineup } from './lineup.ts';
import { steeringDoc } from './text.ts';

const WORK = `title: Work
kind: { prefix: WK, name: Work, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How work moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: doing, text: Doing, class: in-progress }
      - { id: done, text: Done, class: done }
    moves:
      - { from: open, to: doing, label: start }
      - { from: doing, to: done, label: finish }
`;
const PROGRAMS = ['p1', 'p2', 'p3'];

/** A department over three programs; the first files most, and first, so oldest first would drain it. */
const department = world(async (t) => {
  const head = await t.bearer('head');
  const agent = await t.bearer('worker');
  const stranger = await t.bearer('stranger');
  const ws = ((await t.json('/api/v1/workspaces', { headers: head.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: head.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $1, 'author' from workspaces where slug = $2", [agent.principal.userId, ws.slug]);
  await replaceScopes(t.ctx.db, head.principal.orgId, 'hub', [
    { id: 'dept', name: 'Department', kind: 'department', steward: 'head@example.com', facets: [], topics: {}, profile: {} },
    ...PROGRAMS.map((id) => ({ id, name: id.toUpperCase(), kind: 'program', parent: 'dept', steward: 'head@example.com', facets: [], profile: {}, topics: {} })),
  ]);
  let n = 0;
  const keys: Record<'p1' | 'p2' | 'p3', string[]> = { p1: [], p2: [], p3: [] };
  for (const program of ['p1', 'p1', 'p1', 'p1', 'p2', 'p2', 'p2', 'p3', 'p3', 'p3'] as const) {
    const made = await put(t.ctx, head.principal, { kind: 'WK', title: `${program} work ${n}`, scope: program, owner: 'worker@example.com' }, `p${n}`);
    const key = (made as { key: string }).key;
    await put(t.ctx, agent.principal, { item: key, delegate: true }, `d${n++}`);
    keys[program].push(key);
  }
  return { head: head.principal, agent: agent.principal, stranger: stranger.principal, headers: head.headers, keys };
});

async function seeded() {
  const t = await department();
  return { t, ...t.made };
}

const offered = async (s: Awaited<ReturnType<typeof seeded>>, limit = 3): Promise<string[]> => (await queue(s.t.ctx, s.agent, { limit })).cards.map((c) => c.key);
const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

describe('a department steers its programs', () => {
  test('three programs with caps of 2 and a lineup that alternates them: agents take turns, and a program at its cap waits until an item finishes', async () => {
    const s = await seeded();
    const { p1, p2, p3 } = s.keys;
    // With no steering the queue keeps its owners' order, and says so.
    expect(await offered(s)).toEqual(p1.slice(0, 3));
    expect(queueText(await queue(s.t.ctx, s.agent))).toContain("in their owner's order");
    // Stating hours says what a scope can carry, and orders nothing.
    expect((await write(s.t.ctx, s.head, [{ address: 'steering', text: 'scopes:\n  dept: { hours: 40 }\n  p2: { hours: 20 }\n' }], undefined, { surface: 'mcp' }))[0]!.status).toBe('saved');
    expect(await offered(s)).toEqual(p1.slice(0, 3));
    const lineup = [p1[0]!, p2[0]!, p3[0]!, p1[1]!, p2[1]!, p3[1]!, p1[2]!, p2[2]!, p3[2]!];
    const saved = await write(s.t.ctx, s.head, [{ address: 'steering', text: `scopes:\n  dept:\n    cap: 2\n    lineup: [${lineup.join(', ')}]\n` }], undefined, { surface: 'mcp' });
    expect(saved[0]!.status).toBe('saved');
    expect(await offered(s)).toEqual([p1[0]!, p2[0]!, p3[0]!]);
    // Each run of an agent takes the top item, claims it, and starts it; it finishes it in the same run.
    const run = (key: string) => ({ ...s.agent, run: `run-${key}` });
    const take = async (): Promise<string> => {
      const key = (await offered(s, 1))[0]!;
      await claim(s.t.ctx, run(key), key, undefined, `c-${key}`);
      await move(s.t.ctx, run(key), key, { to: 'doing' }, `go-${key}`);
      return key;
    };
    const finish = (key: string) => move(s.t.ctx, run(key), key, { to: 'done' }, `f-${key}`);
    const taken: string[] = [];
    for (let k = 0; k < 6; k++) taken.push(await take());
    expect(taken).toEqual(lineup.slice(0, 6));
    // Every program holds 2 in progress: the rest wait, and say why.
    const full = await queue(s.t.ctx, s.agent);
    expect(full.cards).toEqual([]);
    expect(full.held).toBe(4);
    expect(queueText(full)).toContain('their program is at its cap');
    // An item of program 2 finishes: program 2's next item comes up, though program 1's stands before it in the lineup.
    await finish(p2[0]!);
    expect(await offered(s)).toEqual([p2[2]!]);
    expect(await take()).toBe(p2[2]!);
    await finish(p1[0]!);
    await finish(p3[0]!);
    expect(await offered(s)).toEqual([p1[2]!, p3[2]!]);
  });

  test('a program below its floor goes first, and the rotation spreads work the lineup does not name', async () => {
    const s = await seeded();
    const { p1, p2, p3 } = s.keys;
    await write(s.t.ctx, s.head, [{ address: 'steering', text: `scopes:\n  dept:\n    programs:\n      p3: { floor: 1 }\n` }], undefined, { surface: 'mcp' });
    const five = await offered(s, 5);
    expect(five[0]).toBe(p3[0]!);
    expect(new Set(five.slice(0, 3).map((k) => (p1.includes(k) ? 'p1' : p2.includes(k) ? 'p2' : 'p3')))).toEqual(new Set(['p1', 'p2', 'p3']));
  });

  test('steering is text: its steward writes it, a stranger is refused, a bad limit is refused, and the lineup reads as rows', async () => {
    const s = await seeded();
    const { p1, p2 } = s.keys;
    const denied = await write(s.t.ctx, s.stranger, [{ address: 'steering', text: 'scopes:\n  dept:\n    hours: 40\n' }], undefined, { surface: 'mcp' });
    expect(denied[0]!.message).toContain('only the steward of dept');
    const bad = await write(s.t.ctx, s.head, [{ address: 'steering', text: 'scopes:\n  dept:\n    cap: 1\n    floor: 2\n    programs:\n      elsewhere: { share: 10 }\n' }], undefined, { surface: 'mcp' });
    expect(bad[0]!.status).toBe('refused');
    await write(s.t.ctx, s.head, [{ address: 'steering', text: `scopes:\n  dept:\n    cap: 2\n    quiet_days: 7\n    programs:\n      p1: { share: 50 }\n    lineup: [${p2[1]!}, ${p1[0]!}]\n` }], undefined, { surface: 'mcp' });
    expect((await read(s.t.ctx, s.head, ['steering'])).text).toContain('quiet_days: 7');
    // A patch sets the lineup in place.
    const patched = (await patch(s.t.ctx, s.head, [{ address: 'steering', op: 'set', path: 'scopes.dept.lineup', value: [p2[0]!, p2[1]!, p1[0]!] }], { surface: 'mcp' }))[0]!;
    expect(patched.message).toStartWith('saved');
    const rows = await runQuery(s.t.ctx, s.head, 'scope: dept state: open sort: lineup', { limit: 3 });
    expect(rows.rows.map((r) => r.key)).toEqual([p2[0]!, p2[1]!, p1[0]!]);
    expect((await refusal(runQuery(s.t.ctx, s.head, 'state: open sort: lineup'))).message).toContain('name the scope with scope:');
  });

  test('a drag places an item in the lineup, lining up the item it lands beside, and the roadmap reads in that order', async () => {
    const s = await seeded();
    const { p1, p3 } = s.keys;
    await placeInLineup(s.t.ctx, s.head, 'dept', p3[2]!, 'first', 'browser');
    // The drag's own route: what the roadmap sends.
    const res = await s.t.json('/api/v1/steering/dept/lineup', { method: 'POST', headers: { ...s.headers, 'idempotency-key': 'drag-1' }, body: JSON.stringify({ item: p1[3]!, place: { before: p1[1]! } }) });
    expect(res.status).toBe(200);
    expect((await steeringDoc(s.t.ctx, s.head)).scopes?.['dept']?.lineup).toEqual([p3[2]!, p1[3]!, p1[1]!]);
    expect((await refusal(placeInLineup(s.t.ctx, s.stranger, 'dept', p1[0]!, 'first', 'browser'))).message).toContain('only the steward of dept');
    const map = await queryRoadmap(s.t.ctx, s.head, 'scope: dept state: open sort: lineup');
    expect(map.lineup).toBe('dept');
    expect(map.author).toBe(true);
    expect(map.items.slice(0, 3).map((x) => x.key)).toEqual([p3[2]!, p1[3]!, p1[1]!]);
    // A finished item leaves the lineup.
    await move(s.t.ctx, s.head, p3[2]!, { to: 'doing' }, 'm1');
    await move(s.t.ctx, s.head, p3[2]!, { to: 'done' }, 'm2');
    expect((await steeringDoc(s.t.ctx, s.head)).scopes?.['dept']?.lineup).toEqual([p1[3]!, p1[1]!]);
  });
});
