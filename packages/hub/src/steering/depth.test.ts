/** A department steers programs at any depth (VAN-3086): a department of teams, each team with its programs, steered as one lineup. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { move, put } from '../tracking/write.ts';
import { queue } from '../tracking/queue.ts';
import { read } from '../text/read.ts';
import { write } from '../text/change.ts';
import { claim } from '../tracking/work.ts';
import { programsOf, seatsOf, type Steering, type Tree } from './rules.ts';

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

const scope = (id: string, kind: string, parent?: string) => ({ id, name: id.toUpperCase(), kind, ...(parent ? { parent } : {}), steward: 'head@example.com', facets: [], profile: {}, topics: {} });

/** department > two teams > two programs each; `kinds: false` names no scope a program. */
async function seeded(kinds = true) {
  const t = await testApp();
  const head = await t.bearer('head');
  const agent = await t.bearer('worker');
  const ws = ((await t.json('/api/v1/workspaces', { headers: head.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: head.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $1, 'author' from workspaces where slug = $2", [agent.principal.userId, ws.slug]);
  const kind = kinds ? 'program' : 'product';
  await replaceScopes(t.ctx.db, head.principal.orgId, 'hub', [scope('dept', 'department'), scope('north', 'team', 'dept'), scope('south', 'team', 'dept'), scope('n1', kind, 'north'), scope('n2', kind, 'north'), scope('s1', kind, 'south'), scope('s2', kind, 'south')]);
  let n = 0;
  const keys: Record<string, string[]> = {};
  // North's first program files most, and first: oldest first would drain it.
  for (const at of ['n1', 'n1', 'n1', 'n1', 'n2', 'n2', 'n2', 's1', 's1', 's1', 's2', 's2', 's2', 'north', 'north']) {
    const made = (await put(t.ctx, head.principal, { kind: 'WK', title: `${at} work ${n}`, scope: at, owner: 'worker@example.com' }, `p${n}`)) as { key: string };
    await put(t.ctx, agent.principal, { item: made.key, delegate: true }, `d${n++}`);
    (keys[at] ??= []).push(made.key);
  }
  const steer = async (text: string) => (await write(t.ctx, head.principal, [{ address: 'steering', text }], undefined, { surface: 'mcp' }))[0]!;
  const offered = async (limit = 4): Promise<string[]> => (await queue(t.ctx, agent.principal, { limit })).cards.map((c) => c.key);
  const run = (key: string) => ({ ...agent.principal, run: `run-${key}` });
  const take = async (): Promise<string> => {
    const key = (await offered(1))[0]!;
    await claim(t.ctx, run(key), key, undefined, `c-${key}`);
    await move(t.ctx, run(key), key, { to: 'doing' }, `go-${key}`);
    return key;
  };
  return { t, head, keys: keys as Record<'n1' | 'n2' | 's1' | 's2' | 'north', string[]>, steer, offered, take };
}

const tree = (rows: readonly [string, string, string | null][]): Tree => ({ parents: new Map(rows.map(([id, , parent]) => [id, parent])), kinds: new Map(rows.map(([id, kind]) => [id, kind])) });
const steering = (...ids: string[]): Map<string, Steering> => new Map(ids.map((id) => [id, { scope: id, rules: {}, lineup: [] }]));

describe('the programs a steering scope finds', () => {
  const deep = tree([['dept', 'department', null], ['north', 'team', 'dept'], ['n1', 'program', 'north'], ['n1x', 'program', 'n1'], ['n1y', 'component', 'n1'], ['south', 'team', 'dept'], ['s1', 'Program', 'south']]);

  test('every program-kind scope beneath it, the outermost where programs nest', () => {
    expect(programsOf('dept', deep)).toEqual(['n1', 's1']);
    expect(programsOf('north', deep)).toEqual(['n1']);
  });

  test('an item sits in the outermost program on its path, and in none when it is above every program', () => {
    expect(seatsOf('n1x', deep, steering('dept', 'north'))).toEqual([{ dept: 'north', program: 'n1' }, { dept: 'dept', program: 'n1' }]);
    expect(seatsOf('north', deep, steering('dept', 'north'))).toEqual([{ dept: 'north' }, { dept: 'dept' }]);
  });

  test('with no program kinds below it, the scopes directly under it, as before', () => {
    const flat = tree([['dept', 'department', null], ['north', 'team', 'dept'], ['n1', 'product', 'north']]);
    expect(programsOf('dept', flat)).toEqual(['north']);
    expect(seatsOf('n1', flat, steering('dept'))).toEqual([{ dept: 'dept', program: 'north' }]);
  });
});

describe('a department of teams steers their programs as one lineup', () => {
  test('a cap of 2 and a lineup that alternates programs from both teams: agents rotate across all four, and each program waits at its cap', async () => {
    const s = await seeded();
    const { n1, n2, s1, s2 } = s.keys;
    const lineup = [n1[0]!, s1[0]!, n2[0]!, s2[0]!, n1[1]!, s1[1]!, n2[1]!, s2[1]!, n1[2]!, s1[2]!];
    expect((await s.steer(`scopes:\n  dept:\n    cap: 2\n    lineup: [${lineup.join(', ')}]\n`)).status).toBe('saved');
    expect(await s.offered()).toEqual(lineup.slice(0, 4));
    const taken: string[] = [];
    for (let k = 0; k < 8; k++) taken.push(await s.take());
    expect(taken).toEqual(lineup.slice(0, 8));
    // Every program holds 2: only the team's own items, under no program, are offered, and they rotate uncapped.
    expect(await s.offered(10)).toEqual(s.keys.north);
  });

  test("the department's card lists the programs the queue uses, from both teams", async () => {
    const s = await seeded();
    await s.steer('scopes:\n  dept:\n    cap: 2\n    programs:\n      s2: { cap: 1 }\n');
    const part = (await read(s.t.ctx, s.head.principal, ['program/dept#programs'])).text;
    for (const id of ['n1', 'n2', 's1', 's2']) expect(part).toContain(`${id} ${id.toUpperCase()}:`);
    expect(part).not.toContain('north NORTH:');
    expect(part).toMatch(/s2 S2: [a-z ]+; 0 in progress of 1/);
  });

  test('a program named in the overrides must be one the scope finds', async () => {
    const s = await seeded();
    expect((await s.steer('scopes:\n  dept:\n    programs:\n      n1: { cap: 1 }\n')).status).toBe('saved');
    const bad = await s.steer('scopes:\n  dept:\n    programs:\n      north: { cap: 1 }\n');
    expect(bad.status).toBe('refused');
    expect(bad.message).toContain('north is not a program under dept; its programs are n1, n2, s1, s2');
  });

  test('a team steered under a steered department: the tighter cap holds, and the team sets its own order', async () => {
    const s = await seeded();
    const { n1, n2 } = s.keys;
    await s.steer(`scopes:\n  dept:\n    cap: 2\n    lineup: [${n1[0]!}, ${n1[1]!}, ${n1[2]!}]\n  north:\n    cap: 1\n    lineup: [${n2[0]!}, ${n1[0]!}]\n`);
    // North's lineup is nearest for its items: n2 first, then n1; the department's own lineup does not reorder them.
    expect((await s.offered(2)).slice(0, 2)).toEqual([n2[0]!, n1[0]!]);
    expect(await s.take()).toBe(n2[0]!);
    expect(await s.take()).toBe(n1[0]!);
    // North caps each program at 1: no more of n1 or n2 is offered, though the department would allow 2.
    const next = await s.offered(20);
    expect(next.filter((k) => n1.includes(k) || n2.includes(k))).toEqual([]);
  });
});

describe('a tree that names no programs', () => {
  test('steering on the department treats each team as one program, as before', async () => {
    const s = await seeded(false);
    const { n1, s1 } = s.keys;
    expect((await s.steer(`scopes:\n  dept:\n    cap: 2\n    lineup: [${n1[0]!}, ${n1[1]!}, ${n1[2]!}, ${s1[0]!}]\n`)).status).toBe('saved');
    expect(await s.take()).toBe(n1[0]!);
    expect(await s.take()).toBe(n1[1]!);
    // North, the program here, is at its cap of 2: the lineup's next north item waits, and south's comes up.
    expect((await s.offered(1))[0]).toBe(s1[0]!);
    expect((await s.steer('scopes:\n  dept:\n    programs:\n      n1: { cap: 1 }\n')).status).toBe('refused');
  });
});
