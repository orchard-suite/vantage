/** The close-shipped net (VAN-3129): a workspace job on released work fires once for each item at each release, again when one becomes an orphan, and the ticks its run makes are one act its owner undoes. */
import { describe, expect, test } from 'bun:test';
import type { Principal } from '../auth/principal.ts';
import type { HttpError } from '../http.ts';
import { openActs } from '../desk/acts.ts';
import { findItem } from '../tracking/access.ts';
import { linkCommits } from '../tracking/commits.ts';
import { criteriaOf } from '../tracking/criteria.ts';
import { find, bodyOf } from '../tracking/read.ts';
import { tick } from '../tracking/tick.ts';
import { move, put } from '../tracking/write.ts';
import { jobsWorld } from './fixture.ts';
import { installJob, switchInstall } from './install-write.ts';
import { handBack } from './hand-back.ts';
import { releasedPass } from './released.ts';

const KINDS = 'title: Platform roadmap\nkind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item }\nviews: []\n';
const REPO = 'github.com/acme/shop';
const sha = (c: string): string => c.repeat(40);
const TWO = '## Done when\n\n- Prices answer from the cache.\n- (live) A price shows in under a second.\n';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const roadmap = jobsWorld(async (t, { ada }) => {
  expect((await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: KINDS }) })).status).toBe(201);
});

async function world(opts: { on?: boolean } = {}) {
  const s = await roadmap();
  const { t, ada } = s;
  const p = ada.principal;
  const install = await installJob(t.ctx, p, { workspace: 'shop-floor', template: 'tidy-up', trigger: { on: 'released' } });
  if (opts.on !== false) await switchInstall(t.ctx, p, install.id, true);
  /** A commit naming the items, released or not. */
  const ship = (c: string, work: string[], tag?: string, at = '2026-11-03T09:00:00Z') =>
    linkCommits(t.ctx, p.orgId, [{ repository: REPO, branch: 'main', head: sha(c), commits: [{ sha: sha(c), at: '2026-11-02T10:00:00Z', title: `change ${c}`, files: [{ path: `src/${c}.ts` }], work, meets: [], ...(tag ? { release: { tag, at } } : {}) }] }], new Date().toISOString());
  const fires = () => t.ctx.db.query<{ run: string; cause: { released: { items: { key: string; release: string; orphan: boolean }[] } }; event: { data: { trigger: Record<string, unknown> } } }>("select run, cause, event from job_fires where key like 'released:%' order by at, id");
  /** The job's run, as the runtime's agent acting under the fire. */
  const job = async (run: string): Promise<Principal> => {
    await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at) values ($1, $2, $3, null, $4, '{}', now())", [`f-${run}`, p.orgId, install.id, run]);
    return { ...asPerson(p), run, surface: 'mcp', agent: { id: 'tidy-up', label: 'Tidy up' }, background: { kind: 'routine', ref: install.id } };
  };
  return { ...s, p, install, ship, fires, job };
}

describe('the released trigger', () => {
  test('a release fires once with every item it shipped, never for the same item at the same release again, and again for a new release or a new orphan', async () => {
    const s = await world();
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices answer from a cache', body: TWO }, 'r1');
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices show in euros', body: 'The shop shows prices in euros.' }, 'r2');
    await s.ship('a', ['PLAN-1', 'PLAN-2']);
    await releasedPass(s.t.ctx, s.p.orgId);
    expect(await s.fires()).toEqual([]);

    await s.ship('a', ['PLAN-1', 'PLAN-2'], 'v1.0.0');
    expect((await s.t.ctx.db.query("select 1 from jobs where kind = 'job-released' and state = 'queued'")).length).toBe(1);
    expect((await find(s.t.ctx, s.p, { kinds: ['PLAN'], fact: 'released' })).rows.map((r) => r.key).sort()).toEqual(['PLAN-1', 'PLAN-2']);
    await releasedPass(s.t.ctx, s.p.orgId);
    await releasedPass(s.t.ctx, s.p.orgId);
    const [fire, ...more] = await s.fires();
    expect(more).toEqual([]);
    expect(fire!.cause.released.items).toEqual([
      { key: 'PLAN-1', release: `${REPO}@v1.0.0`, orphan: false },
      { key: 'PLAN-2', release: `${REPO}@v1.0.0`, orphan: true },
    ]);
    expect(fire!.event.data.trigger).toMatchObject({ on: 'released', read: '?is: released' });

    // Its run ticks the code line; the live line stays open, the item is handed already, and nothing fires.
    await tick(s.t.ctx, await s.job('run-1'), 'PLAN-1', { criterion: 1, commit: sha('a') }, 't1');
    await releasedPass(s.t.ctx, s.p.orgId);
    expect((await s.fires()).length).toBe(1);

    // Its Done when goes, so nothing names its turn: an orphan now, and handed again.
    await put(s.t.ctx, s.p, { item: 'PLAN-1', body: 'Prices answer from a cache.' }, 'r3');
    await releasedPass(s.t.ctx, s.p.orgId);
    expect((await s.fires()).at(-1)!.cause.released.items).toEqual([{ key: 'PLAN-1', release: `${REPO}@v1.0.0`, orphan: true }]);

    // A new release hands what it carries again.
    await s.ship('b', ['PLAN-2'], 'v1.1.0', '2026-11-04T09:00:00Z');
    await releasedPass(s.t.ctx, s.p.orgId);
    expect((await s.fires()).at(-1)!.cause.released.items).toEqual([{ key: 'PLAN-2', release: `${REPO}@v1.1.0`, orphan: true }]);
  });

  test('once its run ends, a line it left open goes to a builder with a go of its own; an item held back from agents, one a go carries, one its owner set aside, one it finished, and an epic with parts nobody started start nothing', async () => {
    const s = await world();
    const owner = 'me';
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices answer from a cache', owner, body: TWO }, 'r1');
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices show in euros', owner, body: TWO }, 'r2');
    await put(s.t.ctx, s.p, { item: 'PLAN-2', delegate: false }, 'r2-held');
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices round to cents', owner, body: '## Done when\n\n- Prices round.\n' }, 'r3');
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices show their tax', owner, body: TWO }, 'r4');
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Every price is right', owner, body: TWO }, 'r5');
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices follow the season', owner, parent: 'PLAN-5', body: TWO }, 'r6');
    await s.ship('a', ['PLAN-1', 'PLAN-2', 'PLAN-3', 'PLAN-4', 'PLAN-5'], 'v1.0.0');
    await releasedPass(s.t.ctx, s.p.orgId);
    await move(s.t.ctx, s.p, 'PLAN-4', { to: 'aside', note: 'Not now.' }, 'm4');
    const run = (await s.fires())[0]!.run;
    const job = { ...asPerson(s.p), run, surface: 'mcp' as const, agent: { id: 'tidy-up', label: 'Tidy up' }, background: { kind: 'routine' as const, ref: s.install.id } };
    await tick(s.t.ctx, job, 'PLAN-1', { criterion: 1, commit: sha('a') }, 't1');
    await tick(s.t.ctx, job, 'PLAN-3', { criterion: 1, commit: sha('a') }, 't2');
    expect(await handBack(s.t.ctx, s.p.orgId, run)).toEqual(['PLAN-1']);
    expect((await findItem(s.t.ctx, s.p, 'PLAN-6')).item.go).toBeNull();
    // Its go carries it now, so the same run's end starts it no second time.
    expect(await handBack(s.t.ctx, s.p.orgId, run)).toEqual([]);
    // A new release of work set aside fires nothing: it is its owner's to bring back.
    await s.ship('b', ['PLAN-4'], 'v1.1.0', '2026-11-04T09:00:00Z');
    await releasedPass(s.t.ctx, s.p.orgId);
    expect((await s.fires()).length).toBe(1);
  });

  test('shipped work of a type that never read as started goes to a builder too, and is not refused because it landed', async () => {
    const s = await world();
    const yaml = 'title: Shop work\nkind: { prefix: WRK, name: Shop work, base: work-item }\nviews: []\n';
    expect((await s.t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    const { key } = await put(s.t.ctx, s.p, { kind: 'WRK', title: 'Prices answer from a cache', owner: 'me', body: TWO }, 'w1');
    await s.ship('a', [key!], 'v1.0.0');
    expect((await findItem(s.t.ctx, s.p, key!)).item.class).toBe('not-started');
    await releasedPass(s.t.ctx, s.p.orgId);
    expect(await handBack(s.t.ctx, s.p.orgId, (await s.fires())[0]!.run)).toEqual([key!]);
  });

  test('an install that is off fires nothing, and only a space job takes the trigger', async () => {
    const s = await world({ on: false });
    expect((await refusal(installJob(s.t.ctx, s.p, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'], trigger: { on: 'released' } }))).message).toContain('only a space job');
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices answer from a cache', body: TWO }, 'r1');
    await s.ship('a', ['PLAN-1'], 'v1.0.0');
    expect(await releasedPass(s.t.ctx, s.p.orgId)).toEqual([]);
    expect(await s.fires()).toEqual([]);
  });
});

describe("a run's ticks", () => {
  test("are one act on the owner's Inbox, and its Undo opens the lines again and takes back the finish they earned", async () => {
    const s = await world();
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'me', body: '## Done when\n\n- Prices answer from the cache.\n- The cache empties on a price change.\n' }, 'r1');
    await s.ship('a', ['PLAN-1'], 'v1.0.0');
    const was = (await findItem(s.t.ctx, s.p, 'PLAN-1')).item.state;
    const run = await s.job('run-2');
    await tick(s.t.ctx, run, 'PLAN-1', { criterion: 1, commit: sha('a') }, 't1');
    await tick(s.t.ctx, run, 'PLAN-1', { criterion: 2, note: 'the change test empties it' }, 't2');
    expect((await findItem(s.t.ctx, s.p, 'PLAN-1')).item.class).toBe('done');

    const acts = await openActs(s.t.ctx, s.p);
    expect(acts.map((a) => [a.title, a.undo, a.href])).toEqual([['Ticked lines of PLAN-1 (Prices answer from a cache)', true, '/w/shop-floor/work/PLAN-1']]);
    const undone = await s.t.json(`/api/v1/desk/acts/${acts[0]!.id}/undo`, { method: 'POST', headers: s.ada.headers });
    expect(undone.status).toBe(200);

    const { item } = await findItem(s.t.ctx, s.p, 'PLAN-1');
    expect(criteriaOf(await bodyOf(s.t.ctx, item), item.ticks).map((c) => !!c.tick)).toEqual([false, false]);
    expect(item.state).toBe(was);
    expect(await openActs(s.t.ctx, s.p)).toEqual([]);
  });
});

/** The principal with no system role: a job's run acts as a person, never as the Control room. */
function asPerson(p: Principal): Principal {
  const { system: _role, ...person } = p;
  return person;
}
