/** Commits counted by person and day (VAN-3098): kept from a default branch, matched by work email or a catalog git identity, shown by person only to those who may read numbers about that person (VAN-3094). */
import { describe, expect, test } from 'bun:test';
import type { Changes, ObservedModel } from '@vantage/connectors';
import { world } from '../testing.ts';
import { dayOf } from '../day.ts';
import { weekStart } from '../insights/work-facts.ts';
import { learnGitIdentities } from '../scopes/git-identities.ts';
import { keepCommits } from './commits.ts';
import { refreshFacts } from './count.ts';
import { analyticsOf, lensOf, zoomOf } from './read.ts';
import { analyticsThing } from './text.ts';

const sha = (c: string): string => c.repeat(40);

/** Ada and Bob by their work addresses; Ada's workspace holds the git connector, and Bob and an admin may read it. */
const team = world(async (t) => {
  const ada = await t.bearer('ada', { admin: false });
  const bob = await t.bearer('bob', { admin: false });
  const boss = await t.bearer('boss', { admin: true });
  const org = ada.principal.orgId;
  for (const [who, address] of [[ada, 'ada@example.com'], [bob, 'bob@example.com']] as const) {
    await t.ctx.db.query("insert into person_addresses (org_id, address, user_id, source) values ($1, $2, $3, 'sign-in') on conflict do nothing", [org, address, who.principal.userId]);
  }
  const ws = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug like 'ada%' limit 1"))[0]!.id;
  for (const [i, who] of [bob, boss].entries()) await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ($1, $2, $3, 'user', $4, 'viewer')", [`g${i}`, org, ws, who.principal.userId]);
  return { org, ws };
});

async function seeded() {
  const t = await team();
  const { org, ws } = t.made;
  const [ada, bob, boss] = [await t.bearer('ada', { admin: false }), await t.bearer('bob', { admin: false }), await t.bearer('boss', { admin: true })];
  return { t, ada, bob, boss, org, source: { id: 'src-git', org_id: org, workspace_id: ws } };
}

const today = new Date();
const at = (hoursAgo: number): string => new Date(today.getTime() - hoursAgo * 3_600_000).toISOString();
/** The week the commits a test makes landed in, so a test run just after a week begins reads them. */
const week = `week:${weekStart(dayOf(new Date(at(1))))}`;

const history = (counted: boolean, commits: Changes['commits']): Changes => ({ repository: 'github.com/acme/shop', branch: counted ? 'main' : 'release', ...(counted ? { counted: true } : {}), head: commits[commits.length - 1]!.sha, commits });

describe('commit counts (VAN-3098)', () => {
  test('every commit on a default branch counts once for its author, named item or not; another branch counts nothing', async () => {
    const { t, ada, org, source } = await seeded();
    const main = history(true, [
      { sha: sha('a'), at: at(1), author: { name: 'Ada Example', email: 'Ada@Example.com' }, title: 'feat: start', files: [] },
      { sha: sha('b'), at: at(1), author: { name: 'Ada Example', email: 'ada@example.com' }, title: 'fix: retry', work: ['SW-1'], files: [] },
      { sha: sha('c'), at: at(1), author: { name: 'Cy Example', email: 'cy@example.com' }, title: 'docs: readme', files: [] },
    ]);
    expect(await keepCommits(t.ctx.db, source, [main, history(false, [{ sha: sha('d'), at: at(1), author: { email: 'ada@example.com' }, files: [] }])])).toEqual({ kept: 3, days: 1 });
    // The same read again keeps nothing new.
    expect((await keepCommits(t.ctx.db, source, [main])).kept).toBe(0);
    const facts = async (): Promise<string[]> => (await t.ctx.db.query<{ ref: string; who: string | null }>("select f.ref, u.subject as who from work_facts f left join users u on u.id = f.user_id where f.org_id = $1 and f.fact = 'commit' order by f.ref", [org])).map((r) => `${r.ref.slice(-3)} ${r.who ?? 'nobody'}`);
    expect(await facts()).toEqual(['aaa ada', 'bbb ada', 'ccc nobody']);
    // The nightly net recounts from the kept commits and agrees.
    await refreshFacts(t.ctx.db, org, { net: true });
    expect(await facts()).toEqual(['aaa ada', 'bbb ada', 'ccc nobody']);
    const a = await analyticsOf(t.ctx, ada.principal, await zoomOf(t.ctx, ada.principal, '~'), lensOf(week));
    expect(a.totals.commits).toBe(3);
    expect(a.byDay.reduce((n, d) => n + d.commits, 0)).toBe(3);
    // No agent lands a commit, so the agents breakdown has no row for them.
    expect(a.agents).toEqual([]);
    // No number of lines changed is kept anywhere.
    const cols = (await t.ctx.db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name in ('repository_commits', 'work_facts')")).map((r) => r.column_name);
    expect(cols.filter((c) => /line|addition|deletion|impact/.test(c))).toEqual([]);
  });

  test("a git identity a person's catalog entry lists counts their commits, and an earlier commit follows once it is learned", async () => {
    const { t, bob, org, source } = await seeded();
    await keepCommits(t.ctx.db, source, [history(true, [{ sha: sha('e'), at: at(2), author: { name: 'Bob Example', email: 'bob@users.noreply.example.com' }, files: [] }])]);
    const whose = async (): Promise<string | null> => (await t.ctx.db.query<{ user_id: string | null }>("select user_id from work_facts where org_id = $1 and fact = 'commit'", [org]))[0]!.user_id;
    expect(await whose()).toBeNull();
    const when = '2026-11-01T00:00:00Z';
    const entity = (id: string, facts: Record<string, unknown>) => ({ key: `c:${id}`, source: 'c', id, type: 'person', name: id, facts, tags: [], firstObserved: when, observed: when, provenance: { source: 'c', sourceId: id, observed: when } });
    const model = { entities: { b: entity('person:bob', { email: 'bob@example.com', git: ['bob@users.noreply.example.com', 'bob@example.com'] }), z: entity('person:zed', { email: 'zed@example.com', git: 'zed@users.noreply.example.com' }) }, relations: {} } as unknown as ObservedModel;
    // Bob's identity is learned; Zed holds no account yet, so nothing is.
    expect(await learnGitIdentities(t.ctx.db, org, model, { addresses: ['email'], gitIdentities: ['git'] })).toBe(1);
    expect(await learnGitIdentities(t.ctx.db, org, model, { addresses: ['email'], gitIdentities: ['git'] })).toBe(0);
    await refreshFacts(t.ctx.db, org, { net: true });
    expect(await whose()).toBe(bob.principal.userId);
  });

  test("a person's commits show in their row only to those who may read their numbers; the totals show to every reader", async () => {
    const { t, ada, bob, boss, source } = await seeded();
    await keepCommits(t.ctx.db, source, [history(true, [
      { sha: sha('1'), at: at(1), author: { email: 'ada@example.com' }, files: [] },
      { sha: sha('2'), at: at(1), author: { email: 'bob@example.com' }, files: [] },
      { sha: sha('3'), at: at(1), author: { email: 'bob@example.com' }, files: [] },
    ])]);
    const people = async (who: typeof ada): Promise<[string, number][]> => {
      const a = await analyticsOf(t.ctx, who.principal, await zoomOf(t.ctx, who.principal, '~'), lensOf(week));
      expect(a.totals.commits).toBe(3);
      return a.people.map((r) => [r.name.split('@')[0]!, r.commits]).sort() as [string, number][];
    };
    expect(await people(ada)).toEqual([['ada', 1]]);
    expect(await people(bob)).toEqual([['bob', 2]]);
    expect(await people(boss)).toEqual([['ada', 1], ['bob', 2]]);
    const text = await analyticsThing(t.ctx, bob.principal, '~', `people,${week}`);
    expect(text).toContain('2 commits');
    expect(text).not.toContain('1 commit');
    expect(await analyticsThing(t.ctx, bob.principal, '~', week)).toContain('- commits on default branches: 3');
  });
});
