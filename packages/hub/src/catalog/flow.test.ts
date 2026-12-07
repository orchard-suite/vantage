import { describe, expect, test } from 'bun:test';
import type { LifecycleMove, LifecycleState } from '@vantage/model';
import { evidenceText, kindFlow } from './flow.ts';

const states: LifecycleState[] = [
  { id: 'building', text: 'Building', class: 'in-progress' },
  { id: 'delivery', text: 'In delivery', class: 'in-progress' },
  { id: 'test', text: 'In test', class: 'in-progress', evidence: [{ deployment: 'test' }] },
  { id: 'validated', text: 'Validated', class: 'in-progress' },
  { id: 'shipped', text: 'Shipped', class: 'done', evidence: [{ branch: 'release/*' }, { release: 'v*', undeployed: true }] },
];
const moves: LifecycleMove[] = [
  { from: 'building', to: 'delivery', label: 'report done', who: ['author'], needs: ['note'] },
  { from: 'delivery', to: 'test', label: 'deployed to test', who: ['proof'] },
  { from: 'test', to: 'validated', label: 'approve', who: ['approver'], approval: true, self_approve: false },
  { from: 'test', to: 'building', label: 'send back', who: ['approver'], approval: true, needs: ['note'] },
  { from: 'validated', to: 'shipped', label: 'proof lands', who: ['proof'] },
];

describe('the flow the catalog shows', () => {
  test('a gated kind names its stages, its moves, its delivery path, and its gates', () => {
    const f = kindFlow(states, moves);
    expect(f.stages).toEqual(['building (in-progress)', 'delivery (in-progress)', 'test (in-progress)', 'validated (in-progress)', 'shipped (done)']);
    expect(f.lifecycle.split('\n')).toContain('- In test to Validated (approve): approver, an approval, self approval off');
    expect(f.lifecycle.split('\n')).toContain('- Building to In delivery (report done): author, needs note');
    expect(f.delivery_path).toBe('- In test: deployment test\n- Shipped: branch release/*, or release v* (for code that never deploys)');
    expect(f.gates).toEqual(['In test to Validated: approver, self approval off', 'In test to Building: approver, self approval allowed']);
  });

  test('a kind with no evidence has no delivery path', () => {
    expect(kindFlow([{ id: 'open', text: 'Open', class: 'not-started' }], []).delivery_path).toBe('');
  });

  test('release, branch, and deployment proof read as evidence; other links do not', () => {
    expect(evidenceText('deployed:github.com/acme/shop@production@2026-03-02T10:00:00.000Z@a1b2c3d4e5f6a7b8')).toBe('deployed production github.com/acme/shop@a1b2c3d4 2026-03-02');
    expect(evidenceText('release:gitlab.com/acme/platform/shop@v1.2.0@2026-03-01T09:00:00.000Z@0123456789abcdef')).toBe('release v1.2.0 gitlab.com/acme/platform/shop@01234567 2026-03-01');
    expect(evidenceText('commit:github.com/acme/shop@a1b2c3d4@2026-03-01T09:00:00.000Z')).toBeUndefined();
  });
});
