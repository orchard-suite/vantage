import { expect, test } from 'bun:test';
import { BatchSchema } from '../../batch.ts';
import { encodeKept, keptStore } from '../../kept.ts';
import { drain, fixtureContext, fixtureFetch } from '../../testing.ts';
import { boundHistory, HISTORY_MAX_BYTES } from './bound.ts';
import { gitConnector, GitConfigSchema } from './git.ts';

const commit = (sha: string, patch: string) => ({ sha, files: [{ path: 'src/a.ts', patch }, { path: 'src/b.ts', patch }], work: ['SW-1'] });
const bytes = (v: unknown): number => Buffer.byteLength(JSON.stringify(v));

test('a history past its bound loses diffs oldest first, then its oldest commits, and never its head', () => {
  const whole = [commit('aaa1111', 'x'), commit('bbb2222', 'y')];
  expect(boundHistory(whole, 10_000)).toEqual({ commits: whole, dropped: 0, cut: 0 });
  const commits = Array.from({ length: 40 }, (_, i) => commit(i.toString(16).padStart(7, '0'), 'p'.repeat(400)));
  const out = boundHistory(commits, 6_000);
  expect(bytes(out.commits)).toBeLessThanOrEqual(6_000);
  expect(out.dropped).toBe(0);
  expect(out.commits.map((c) => c.sha)).toEqual(commits.map((c) => c.sha));
  expect(out.commits.every((c) => c.work?.[0] === 'SW-1' && c.files.length === 2)).toBe(true);
  const withDiffs = out.commits.map((c) => c.files.filter((f) => f.patch !== undefined).length);
  expect([withDiffs[0], withDiffs.at(-1)]).toEqual([0, 2]);
  expect(out.cut).toBe(80 - withDiffs.reduce((a, b) => a + b, 0));
  // Past what the commits alone fit, the oldest drop off.
  const short = boundHistory(commits, 1_000);
  expect(bytes(short.commits)).toBeLessThanOrEqual(1_000);
  expect(short.dropped).toBeGreaterThan(0);
  expect([short.commits[0]!.sha, short.commits.at(-1)!.sha]).toEqual([commits[short.dropped]!.sha, commits.at(-1)!.sha]);
  // A head too big alone still stays, without the diffs that do not fit.
  expect(boundHistory([commit('ccc3333', 'q'.repeat(5_000))], 1_000).commits[0]!.files).toEqual([{ path: 'src/a.ts' }, { path: 'src/b.ts' }]);
});

test('a run of big commits stays under the bound in its batch and in what it keeps, and the next run reads none again', async () => {
  const shas = Array.from({ length: 20 }, (_, i) => `${i.toString(16).padStart(7, '0')}`).reverse();
  const files = Array.from({ length: 40 }, (_, i) => ({ filename: `src/f${i}.ts`, patch: `@@ -1 +1 @@\n${'+x'.repeat(2_500)}` }));
  const repo = [{ match: '/pulls?', json: [] }, { match: '/tags?per_page', json: [] }, { match: /repos\/acme\/shop$/, json: { default_branch: 'main' } }, { match: 'repos/acme/shop/commits?sha=main', json: shas.map((sha) => ({ sha })) }];
  const f = fixtureFetch('', [...repo, ...shas.map((sha) => ({ match: `commits/${sha}`, json: { sha, commit: { message: `feat: ${sha}\n\nWork: SW-12`, committer: { date: '2026-11-01T10:00:00Z' } }, files } }))]);
  const kept = keptStore();
  const config = GitConfigSchema.parse({ token: 'T', repositories: ['acme/shop'], branch: 'main', depth: 20 });
  const [batch] = await drain(gitConnector.discover({ ...fixtureContext(config, f.fetch, { T: 'ghs' }), kept }));
  expect(BatchSchema.safeParse(batch).success).toBe(true);
  const changes = batch!.changes![0]!;
  expect(bytes(shas.map(() => files))).toBeGreaterThan(HISTORY_MAX_BYTES * 4);
  expect(bytes(changes.commits)).toBeLessThanOrEqual(HISTORY_MAX_BYTES);
  expect(changes.head).toBe(shas[0]!);
  expect(changes.commits.at(-1)!.files[0]!.patch).toBeDefined();
  expect(changes.commits.every((c) => c.work?.[0] === 'SW-12')).toBe(true);
  expect(bytes(kept.entries())).toBeLessThanOrEqual(HISTORY_MAX_BYTES * 2);
  expect(encodeKept(kept.entries()).length).toBeLessThan(HISTORY_MAX_BYTES);

  const again = fixtureFetch('', repo);
  const [next] = await drain(gitConnector.discover({ ...fixtureContext(config, again.fetch, { T: 'ghs' }), kept: keptStore(kept.entries()) }));
  expect(again.calls).toHaveLength(3);
  expect(next!.changes![0]!.commits).toEqual(changes.commits);
});
