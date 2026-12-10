import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import { adminAsks } from './admin-asks.ts';

describe('the Admin lane (VAN-5048 point 5)', () => {
  test("an admin's Inbox holds what needs an admin, and an ask clears itself when its cause is gone", async () => {
    const t = await testApp();
    const admin = await t.bearer('admin', { admin: true });
    const plain = await t.bearer('plain');
    const lane = async () => (await pageModel(t, '/inbox?tab=admin', admin.headers, 'desk')).view;
    const before = await lane();
    expect(before.tab).toBe('admin');
    const tokens = before.admin?.find((a) => a.id === 'tokens');
    expect(tokens?.title).toBe('2 tokens never expire');
    expect([tokens?.act.href, tokens?.result.length ? 'said' : 'silent']).toEqual(['/admin/people-and-agents', 'said']);
    await t.ctx.db.query('update tokens set expires_at = $1', [new Date(Date.now() + 90 * 86_400_000)]);
    // With nothing else waiting the Inbox would open on Today, so read the lane itself.
    expect((await adminAsks(t.ctx, admin.principal))?.find((a) => a.id === 'tokens')).toBeUndefined();
    expect(await adminAsks(t.ctx, plain.principal)).toBeUndefined();
  });
});
