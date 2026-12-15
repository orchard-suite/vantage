import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { adminAsks } from './admin-asks.ts';

describe('the Admin lane (VAN-5048 point 5)', () => {
  test("an admin's Inbox holds what needs an admin, and an ask clears itself when its cause is gone", async () => {
    const t = await bare();
    const admin = await t.bearer('admin', { admin: true });
    const plain = await t.bearer('plain');
    expect((await adminAsks(t.ctx, admin.principal))?.find((a) => a.id === 'tokens')?.act.href).toBe('/admin/keys');
    await t.ctx.db.query('update tokens set expires_at = $1', [new Date(Date.now() + 90 * 86_400_000)]);
    expect((await adminAsks(t.ctx, admin.principal))?.find((a) => a.id === 'tokens')).toBeUndefined();
    expect(await adminAsks(t.ctx, plain.principal)).toBeUndefined();
  });
});
