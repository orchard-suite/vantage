/** A person's own layer keeps every version, takes their instruction file in once, and holds an import over the cap only until they trim it (VAN-5081). */
import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { createToken } from '../auth/tokens.ts';
import { readPrefs } from './repo.ts';
import { STANDING_MAX } from './model.ts';
import { ESTATE, saveLayer } from '../sprout/layers.ts';

async function setUp() {
  const t = await bare();
  const origin = new URL(t.ctx.config.PUBLIC_URL).origin;
  const signed = { 'x-forwarded-user': 'ada@example.com', origin };
  await t.json('/api/v1/me/prefs', { headers: signed });
  const me = (await t.ctx.db.query<{ id: string; org_id: string }>("select id, org_id from users where subject = 'ada@example.com'"))[0]!;
  const { plaintext } = await createToken(t.ctx.db, { orgId: me.org_id, userId: me.id, kind: 'personal', name: 'the vantage plugin' });
  const token = { authorization: `Bearer ${plaintext}` };
  const call = (method: string, path: string, headers: Record<string, string>, body?: unknown) => t.json(`/api/v1${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { t, me, signed, token, call };
}

describe("a person's own layer", () => {
  test('every save, clear, and restore is a version, and a restore brings an old text back as a new one', async () => {
    const { t, me, signed, call } = await setUp();
    await call('PUT', '/me/prefs', signed, { 'sprout.instructions': 'Answer in French.' });
    await call('PUT', '/me/prefs', signed, { 'sprout.instructions': 'Answer in French.' });
    await call('PUT', '/me/prefs', signed, { 'sprout.instructions': 'Answer in Dutch.' });
    await call('DELETE', '/me/prefs/sprout.instructions', signed);
    await call('PUT', '/me/prefs', signed, { 'person.facts': [{ label: 'Laptop', value: 'the-laptop' }] });
    const list = (await call('GET', '/me/prefs/sprout.instructions/versions', signed)).body['versions'] as { version: number; via: string; size: number }[];
    expect(list.map((v) => [v.version, v.via, v.size])).toEqual([
      [3, 'clear', 0],
      [2, 'save', 16],
      [1, 'save', 17],
    ]);
    const one = await call('GET', '/me/prefs/sprout.instructions/versions/1', signed);
    expect([one.body['text'], one.body['restorable']]).toEqual(['Answer in French.', true]);
    expect((await call('POST', '/me/prefs/sprout.instructions/versions/1/restore', signed)).status).toBe(200);
    expect((await readPrefs(t.ctx.db, me.id))['sprout.instructions']).toBe('Answer in French.');
    expect(((await call('GET', '/me/prefs/sprout.instructions/versions', signed)).body['versions'] as { via: string }[])[0]!.via).toBe('restore');
    expect(((await call('GET', '/me/prefs/person.facts/versions', signed)).body['versions'] as unknown[]).length).toBe(1);
    expect((await call('GET', '/me/prefs/spaces.open/versions', signed)).status).toBe(400);
  });

  test('the first import becomes the standing instructions, whole over the cap, and a save waits until the person trims them', async () => {
    const { t, me, signed, token, call } = await setUp();
    const big = `${'Keep it short. '.repeat(3000)}`.trim();
    expect(big.length).toBeGreaterThan(STANDING_MAX);
    expect((await call('POST', '/me/standing/import', token, { text: big })).body).toMatchObject({ kept: 'live', version: 1 });
    expect((await readPrefs(t.ctx.db, me.id))['sprout.instructions']).toBe(big);
    const page = (await call('GET', '/me/standing', signed)).body;
    expect([page['over'], page['size'], (page['original'] as { version: number }).version]).toEqual([true, big.length, 1]);
    // The import is the only way over the cap.
    expect((await call('PUT', '/me/prefs', signed, { 'sprout.instructions': `${big} More.` })).status).toBe(400);
    expect((await call('PUT', '/me/prefs', signed, { 'sprout.instructions': 'Keep it short.' })).status).toBe(200);
    // The original is view only while it is over the cap.
    const original = await call('GET', '/me/prefs/sprout.instructions/versions/1', signed);
    expect(original.body['restorable']).toBe(false);
    expect((await call('POST', '/me/prefs/sprout.instructions/versions/1/restore', signed)).status).toBe(400);
    // A second import changes nothing.
    expect((await call('POST', '/me/standing/import', token, { text: 'Something else.' })).body).toEqual({ kept: 'already' });
    expect((await readPrefs(t.ctx.db, me.id))['sprout.instructions']).toBe('Keep it short.');
  });

  test("the person's own layer holds only the room the whole stack's budget leaves after the layers above it (VAN-0027)", async () => {
    const { t, me, signed, call } = await setUp();
    await saveLayer(t.ctx.db, me.org_id, ESTATE, 'Speak plainly. '.repeat(500).trim(), null);
    const page = (await call('GET', '/me/standing', signed)).body as { max: number; stack: { size: number; budget: number } };
    expect(page.max).toBe(page.stack.budget - page.stack.size);
    expect(page.max).toBeLessThan(STANDING_MAX);
    const over = await call('PUT', '/me/prefs', signed, { 'sprout.instructions': 'x'.repeat(page.max + 1) });
    expect([over.status, String(over.body['error'])]).toEqual([400, expect.stringContaining('Cut 1 first')]);
    expect((await call('PUT', '/me/prefs', signed, { 'sprout.instructions': 'x'.repeat(page.max) })).status).toBe(200);
    // A layer above grew and left less room: the person still mends a line of theirs, and only a longer text is refused.
    await saveLayer(t.ctx.db, me.org_id, ESTATE, 'Speak plainly. '.repeat(520).trim(), null);
    const put = async (text: string): Promise<number> => (await call('PUT', '/me/prefs', signed, { 'sprout.instructions': text })).status;
    expect([await put(`y${'x'.repeat(page.max - 1)}`), await put('y'.repeat(page.max + 1))]).toEqual([200, 400]);
  });

  test('an import beside instructions the person already saved is kept aside as the original only', async () => {
    const { t, me, signed, token, call } = await setUp();
    await call('PUT', '/me/prefs', signed, { 'sprout.instructions': 'Answer in French.' });
    expect((await call('POST', '/me/standing/import', token, { text: 'My old file.' })).body).toMatchObject({ kept: 'aside', version: 2 });
    expect((await readPrefs(t.ctx.db, me.id))['sprout.instructions']).toBe('Answer in French.');
    const list = (await call('GET', '/me/prefs/sprout.instructions/versions', signed)).body['versions'] as { version: number; original: boolean; applied: boolean }[];
    expect(list.map((v) => [v.version, v.original, v.applied])).toEqual([
      [2, true, false],
      [1, false, true],
    ]);
    // A later save follows the live text, not the original kept aside.
    await call('PUT', '/me/prefs', signed, { 'sprout.instructions': 'Answer in Dutch.' });
    expect((await call('POST', '/me/prefs/sprout.instructions/versions/2/restore', signed)).status).toBe(200);
    expect((await readPrefs(t.ctx.db, me.id))['sprout.instructions']).toBe('My old file.');
  });

  test('a token, which an agent may hold, imports but never restores', async () => {
    const { token, call } = await setUp();
    await call('POST', '/me/standing/import', token, { text: 'My old file.' });
    expect((await call('POST', '/me/prefs/sprout.instructions/versions/1/restore', token)).status).toBe(403);
  });
});
