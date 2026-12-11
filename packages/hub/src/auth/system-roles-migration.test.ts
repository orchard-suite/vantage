import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testApp, type TestApp } from '../testing.ts';

describe('the move to system roles (VAN-2034)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await testApp();
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('every org admin becomes a Platform admin, everyone else holds no role, and org readers keep their reach', async () => {
    const admin = await t.bearer('was-admin');
    const reader = await t.bearer('was-reader', { reader: true });
    const plain = await t.bearer('was-plain');
    // The table as it stood before: the old switch, and no role.
    await t.ctx.db.exec('alter table users drop column system_role; alter table users add column is_admin boolean not null default false;');
    await t.ctx.db.query('update users set is_admin = (id = $1)', [admin.principal.userId]);
    await t.ctx.db.exec(readFileSync(join(import.meta.dir, '../../migrations/0192_system_roles.sql'), 'utf8'));
    const roles = await t.ctx.db.query<{ id: string; system_role: string | null; is_reader: boolean }>('select id, system_role, is_reader from users where id = any($1)', [[admin.principal.userId, reader.principal.userId, plain.principal.userId]]);
    const of = (id: string) => roles.find((r) => r.id === id);
    expect([of(admin.principal.userId)?.system_role, of(reader.principal.userId)?.system_role, of(plain.principal.userId)?.system_role, of(reader.principal.userId)?.is_reader]).toEqual(['platform', null, null, true]);
    const ws = (await t.ctx.db.query<{ id: string }>("select id from workspaces where kind = 'personal' and owner_user_id = $1", [plain.principal.userId]))[0]!.id;
    const granted = async (who: string) => (await t.ctx.db.query<{ ok: boolean }>('select workspace_granted($1, $2, $3::text[]) as ok', [ws, who, []]))[0]?.ok;
    expect([await granted(admin.principal.userId), await granted(reader.principal.userId)]).toEqual([true, true]);
  });
});
