import { describe, expect, test } from 'bun:test';
import { carrierTarget, parseCarrierTarget, parseReleaseTarget, releaseTarget, releaseText } from './commit-target.ts';

const sha = 'dcfe2e58aa11bb22cc33dd44ee55ff6600112233';

describe('release and carrier targets', () => {
  test('3057: a release by landing names the branch as its tag and reads back as cut the day the commit landed', () => {
    const r = { repository: 'git.example.com/cloud/deploy', tag: 'main', at: '2026-11-20T15:04:00.000Z', sha };
    expect(parseReleaseTarget(releaseTarget(r))).toEqual(r);
    expect(releaseText(releaseTarget(r))).toBe('release git.example.com/cloud/deploy@main, cut 2026-11-20');
  });

  test('a tag or a branch whose name holds an @ reads back whole', () => {
    const r = { repository: 'github.com/acme/ui', tag: '@acme/ui@1.2.0', at: '2026-11-20T15:04:00.000Z', sha };
    expect(parseReleaseTarget(releaseTarget(r))).toEqual(r);
    const c = { repository: 'github.com/acme/ui', name: 'release/@acme/ui@1', at: '2026-11-20T15:04:00.000Z', sha };
    expect(parseCarrierTarget('branch', carrierTarget('branch', c))).toEqual(c);
  });
});
