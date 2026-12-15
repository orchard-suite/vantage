import { expect, test } from 'bun:test';
import { RELEASE_TAGS } from './git.ts';
import { firstRelease, releasesOn, type Release } from './releases.ts';

const history = [
  { sha: 'a1', at: '2026-11-01T10:00:00.000Z' },
  { sha: 'r1', at: '2026-11-01T11:00:00.000Z' },
  { sha: 'b2', at: '2026-11-02T10:00:00.000Z' },
  { sha: 'r2', at: '2026-11-02T11:00:00.000Z' },
  { sha: 'c3', at: '2026-11-03T10:00:00.000Z' },
];

/** A reader whose tags carry the commits at or before their own place in a straight history, asked through `asked`. */
function straight(releases: readonly Release[], order: readonly string[]) {
  const asked: string[] = [];
  const at = (sha: string): number => order.indexOf(sha);
  return { asked, reader: { carries: async (tag: string, sha: string) => (asked.push(tag), at(sha) <= at(releases.find((r) => r.tag === tag)!.sha)) } };
}

test('the releases are the version tags on the branch read, oldest first, each with when its commit landed', () => {
  // the releases are the tags that match the pattern and sit on the branch read, oldest first, each with when its commit landed
  {
    const tags = [
      { name: 'v1.1.0', sha: 'r2' },
      { name: 'v1.0.0', sha: 'r1' },
      { name: 'nightly', sha: 'c3' },
      { name: 'v0.9.0', sha: 'elsewhere' },
    ];
    expect(releasesOn(tags, 'v*', history)).toEqual([
      { tag: 'v1.0.0', sha: 'r1', at: '2026-11-01T11:00:00.000Z' },
      { tag: 'v1.1.0', sha: 'r2', at: '2026-11-02T11:00:00.000Z' },
    ]);
  }
  // by default a release is a plain version tag or a component\'s, and no other tag
  {
    const tags = [
      { name: 'v3.148.0', sha: 'r1' },
      { name: 'api-v3.16.0', sha: 'r2' },
      { name: 'worker-v0.1.31', sha: 'r2' },
      { name: 'terraform-v1.77.0', sha: 'c3' },
      { name: 'nightly', sha: 'c3' },
      { name: 'api-3.16.0', sha: 'c3' },
      { name: 'foo-vendor', sha: 'c3' },
    ];
    expect(releasesOn(tags, RELEASE_TAGS, history).map((r) => r.tag)).toEqual(['v3.148.0', 'api-v3.16.0', 'worker-v0.1.31', 'terraform-v1.77.0']);
  }
});

test('a commit ships in the release the forge says carries it, found in few asks, and none ship with no releases', async () => {
  // on a straight history a released commit is found in three asks, and an unreleased one in one
  {
    const releases = releasesOn([{ name: 'v1.0.0', sha: 'r1' }, { name: 'v1.1.0', sha: 'r2' }], 'v*', history);
    const order = history.map((c) => c.sha);
    const one = straight(releases, order);
    expect(await firstRelease(one.reader, releases, 'b2', 1)).toEqual({ tag: 'v1.1.0', at: '2026-11-02T11:00:00.000Z' });
    expect(one.asked).toEqual(['v1.1.0', 'v1.0.0']);
    const two = straight(releases, order);
    expect(await firstRelease(two.reader, releases, 'a1', 0)).toEqual({ tag: 'v1.0.0', at: '2026-11-01T11:00:00.000Z' });
    expect(two.asked.length).toBeLessThanOrEqual(3);
    const three = straight(releases, order);
    expect(await firstRelease(three.reader, releases, 'c3', 2)).toBeUndefined();
    expect(three.asked).toEqual(['v1.1.0']);
  }
  // a commit merged after a release it predates ships in the later release the forge says carries it, never the earlier one
  {
    const releases: Release[] = [
      { tag: 'v1', sha: 'r1', at: '2026-11-01T00:00:00.000Z' },
      { tag: 'v2', sha: 'r2', at: '2026-11-02T00:00:00.000Z' },
      { tag: 'v3', sha: 'r3', at: '2026-11-03T00:00:00.000Z' },
    ];
    const carries = new Map([['v1', false], ['v2', true], ['v3', true]]);
    // The branch order guessed v1; the forge says only v2 and later carry it.
    expect(await firstRelease({ carries: async (tag) => carries.get(tag)! }, releases, 'late', 0)).toEqual({ tag: 'v2', at: '2026-11-02T00:00:00.000Z' });
    // The guess was too late: an earlier release already carries it.
    expect(await firstRelease({ carries: async (tag) => tag !== 'v1' }, releases, 'early', 2)).toEqual({ tag: 'v2', at: '2026-11-02T00:00:00.000Z' });
  }
  // no releases ship nothing
  {
    expect(await firstRelease({ carries: async () => true }, [], 'a1')).toBeUndefined();
  }
});

