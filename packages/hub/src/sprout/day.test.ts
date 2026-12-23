/** A person's conversation for the day (VAN-5042 point 5): one a day, in their zone, where Sprout is their chief of staff. */
import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createLive } from '../live.ts';
import { writePrefs } from '../prefs/repo.ts';
import { bare, type TestApp } from '../testing.ts';
import { createHubApp } from '../web/app.ts';
import { SPROUT_API, type ConversationSummary } from './contract.ts';
import { dayOfPerson, dayTitle } from './day.ts';
import type { SproutEngine } from './engine.ts';
import { CHIEF_OF_STAFF, CHIEF_OF_STAFF_FILE, NO_LAYERS, skillBody, sproutInstructions } from './instructions.ts';
import { CONVERSATION_CHANNEL_PREFIX, SPROUT_PERSON_PREFIX } from './store.ts';

const ADA = { 'x-forwarded-user': 'ada@example.com' };
const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const idle: SproutEngine = { wake: async () => undefined, control: async () => undefined, start: async () => undefined, stop: async () => undefined, size: () => 0, load: () => ({ working: 0, warm: 0, slots: 0 }) };

async function hub(env: Record<string, string> = {}) {
  const t = await bare({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token', ...env } });
  opened.push(t);
  const app = createHubApp(t.ctx, { sprout: { engine: idle, conversations: createLive(t.ctx.db, t.ctx.log, CONVERSATION_CHANNEL_PREFIX), lists: createLive(t.ctx.db, t.ctx.log, SPROUT_PERSON_PREFIX), models: async () => [] } });
  const origin = new URL(t.ctx.config.PUBLIC_URL).origin;
  const call = async (path: string, method = 'GET', body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
    const res = await app.request(path, { method, headers: { ...ADA, origin, 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
  };
  expect((await call('/api/v1/me')).status).toBe(200);
  return { t, call };
}

describe("a person's conversation for the day", () => {
  test('the first message of the day makes it, and every later one that day finds the same one', async () => {
    const { call } = await hub();
    const first = await call(SPROUT_API, 'POST', { today: true, effort: 'high', persona: 'default' });
    expect(first.status).toBe(201);
    const made = first.body as unknown as ConversationSummary;
    // It begins on the picks its first message carried, and a later one keeps them.
    expect(made).toMatchObject({ effort: 'high', persona: 'default' });
    expect(made.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(made.title).toBe(dayTitle(made.day!));
    const again = await call(SPROUT_API, 'POST', { today: true, effort: 'low' });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ id: made.id, effort: 'high' });
    // A one-off is still a conversation of its own, with no day.
    const once = (await call(SPROUT_API, 'POST', {})).body as unknown as ConversationSummary;
    expect(once.day).toBeUndefined();
    const listed = (await call(SPROUT_API)).body['conversations'] as ConversationSummary[];
    expect(listed.filter((c) => c.day === made.day).map((c) => c.id)).toEqual([made.id]);
  });

  test('a thing opened from a card is never today', async () => {
    const { call } = await hub();
    expect((await call(SPROUT_API, 'POST', { today: true, about: { item: 'ADA-1' } })).status).toBe(400);
  });

  test("the day turns at midnight where the person is: the hub's zone, or the device's when they chose it", async () => {
    const { t } = await hub({ TIME_ZONE: 'America/Chicago' });
    const user = (await t.ctx.db.query<{ id: string }>("select id from users where subject = 'ada@example.com'"))[0]!.id;
    // 9 PM in Chicago on December 9 is already December 10 in UTC.
    const at = new Date('2026-12-10T03:00:00Z');
    expect(await dayOfPerson(t.ctx, user, 'Europe/Paris', at)).toBe('2026-12-09');
    await writePrefs(t.ctx.db, user, { 'time.zone': 'device' });
    expect(await dayOfPerson(t.ctx, user, 'Europe/Paris', at)).toBe('2026-12-10');
    expect(await dayOfPerson(t.ctx, user, 'Nowhere/Else', at)).toBe('2026-12-09');
  });

  test("Sprout is the chief of staff only in the day's conversation", () => {
    const ada = { name: 'Ada', email: 'ada@example.com', admin: false, standing: '', layers: NO_LAYERS };
    expect(sproutInstructions({ ...ada, chief: CHIEF_OF_STAFF })).toContain(CHIEF_OF_STAFF);
    expect(sproutInstructions(ada)).not.toContain('chief of staff');
    expect(CHIEF_OF_STAFF).toContain('read_journal');
    expect(CHIEF_OF_STAFF).toContain('"to": "run"');
    expect(dayTitle('2026-12-09')).toBe('Chief of staff, Wednesday, December 9');
  });

  test("the hub's brief is the plugin's orchestrate skill, one short text for both hosts (VAN-5049 point 19)", () => {
    const skill = readFileSync(CHIEF_OF_STAFF_FILE, 'utf8');
    expect(skill.startsWith('---\nname: orchestrate\n')).toBe(true);
    // The two are one text: a change to either is a change to both.
    expect(CHIEF_OF_STAFF).toBe(skillBody(skill));
    // Short, in the hub's own terms (VAN-5042 point 17): under 15 lines.
    expect(CHIEF_OF_STAFF.split('\n').filter((l) => l.trim()).length).toBeLessThan(15);
    // It hands out as an order, wakes nothing itself, and speaks on the four order events only.
    expect(CHIEF_OF_STAFF).toContain('write an order');
    expect(CHIEF_OF_STAFF).toContain('Never find, wake, or restart a stopped run yourself');
    expect(CHIEF_OF_STAFF).toContain('You speak on four events and no others');
    expect(CHIEF_OF_STAFF).toContain('guide#the-chief-of-staff');
  });
});
