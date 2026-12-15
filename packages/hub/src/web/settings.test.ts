/** A space's settings: who may read its members. */
import { describe, expect, test } from 'bun:test';
import { bare, spaceSettings } from '../testing.ts';

describe('settings', () => {
  test("a space's settings list its members for an author and keep them from a reader", async () => {
    const t = await bare();
    const owner = await t.bearer('ada');
    const reader = await t.bearer('grace');
    await t.json('/api/v1/workspaces', { method: 'POST', headers: owner.headers, body: JSON.stringify({ name: 'Beacon' }) });
    await t.json('/api/v1/workspaces/beacon/grants', { method: 'POST', headers: owner.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: reader.principal.userId }) });
    expect((await spaceSettings(t, 'beacon', owner.headers)).members).toBeDefined();
    expect((await spaceSettings(t, 'beacon', reader.headers)).members).toBeUndefined();
  });
});
