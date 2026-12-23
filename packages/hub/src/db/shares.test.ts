import { describe, expect, test } from 'bun:test';
import { turns } from './lanes.ts';
import { hubTotal, PER_CORE, shareOf, type Kind, type Share } from './shares.ts';

/** Takes one connection as `kind`, and says whether it came within the turn. */
async function asks(pool: ReturnType<typeof turns>, as: { kind: Kind }, kind: Kind): Promise<{ given: () => boolean; give: Promise<() => void> }> {
  as.kind = kind;
  let given = false;
  const give = pool.take().then((g) => ((given = true), g));
  await new Promise((r) => setImmediate(r));
  return { given: () => given, give };
}

describe('the hub’s connections, split among its callers', () => {
  test('the database never sees more connections as web processes are added, and each kind keeps its part', () => {
    const at = (web: number) => ({ web, worker: 2, engine: 2 });
    for (const cores of [16, 32, 64])
      for (const web of [1, 2, 3, 4, 5, 6]) {
        const total = cores * PER_CORE;
        expect(hubTotal(cores, at(web))).toBeLessThanOrEqual(total);
        const people = web * shareOf(cores, at(web), ['web']).floors.people;
        // Every process of a role takes the same share, rounded down: at most one short for each.
        expect(people).toBeLessThanOrEqual(total * 0.3);
        expect(people).toBeGreaterThan(total * 0.3 - web);
      }
  });

  test('background work waits at its ceiling while a person’s page takes a connection at once', async () => {
    const share = shareOf(8, { web: 2, worker: 2, engine: 2 }, ['web']);
    const as = { kind: 'background' as Kind };
    const pool = turns(share.max, undefined, { share, kind: () => as.kind });
    const loop = await asks(pool, as, 'background');
    const more = await asks(pool, as, 'background');
    const page = await asks(pool, as, 'people');
    expect([loop.given(), more.given(), page.given()]).toEqual([true, false, true]);
    (await loop.give)();
    await new Promise((r) => setImmediate(r));
    expect(more.given()).toBe(true);
  });

  test('a freed connection goes to a person owed their floor before an agent who waited longer', async () => {
    const share: Share = { max: 2, floors: { people: 1, agents: 0, in: 0, background: 0 }, ceilings: { people: 2, agents: 2, in: 2, background: 0 } };
    const as = { kind: 'agents' as Kind };
    const pool = turns(share.max, undefined, { share, kind: () => as.kind });
    await asks(pool, as, 'agents');
    const agent = await asks(pool, as, 'agents');
    const first = await asks(pool, as, 'people');
    const second = await asks(pool, as, 'people');
    expect([agent.given(), first.given(), second.given()]).toEqual([false, true, false]);
    (await first.give)();
    await new Promise((r) => setImmediate(r));
    expect([agent.given(), second.given()]).toEqual([false, true]);
  });
});
