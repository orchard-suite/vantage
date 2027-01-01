/** The Sprout room: the settings saved from a form into the same text, by an admin alone. */
import { describe, expect, test } from 'bun:test';
import { personLimits, setPersonLimits } from '../revise/limits.ts';
import { pageModel, world } from '../testing.ts';
import { z } from 'zod';
import { SproutSettingsSchema } from '../sprout/settings.ts';
import { tell } from '../templates/fixture.ts';
import { SPROUT_PAGES } from './sprout-paths.ts';

/** An admin, a person with no role, and the Harbor team space. */
const room = world(async (t) => {
  const ada = (await t.bearer('ada', { admin: true })).headers;
  await t.json('/api/v1/workspaces', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Harbor', kind: 'team' }) });
  return { ada, other: (await t.bearer('grace')).headers };
});

/** Every setting by its path, down to the last object. */
function pathsOf(schema: z.ZodType, at = ''): string[] {
  let s = schema;
  while (s instanceof z.ZodDefault || s instanceof z.ZodOptional) s = s.unwrap() as z.ZodType;
  return s instanceof z.ZodObject ? Object.entries(s.shape as Record<string, z.ZodType>).flatMap(([k, v]) => pathsOf(v, at ? `${at}.${k}` : k)) : [at];
}

/** The settings with a call of their own, by where the call goes. */
const DOORS: readonly (readonly [RegExp, string])[] = [[/\/models\/start$/, 'model'], [/\/models\/for$/, 'people'], [/\/models\/(?!start$|for$)/, 'models_off'], [/\/waves/, 'waves'], [/\/everyone-else$/, 'everyone_else'], [/\/apps\//, 'apps'], [/\/skills\/chief$/, 'skills.chief']];

/** The settings a page's own controls change. */
function changedBy(part: unknown, found: Set<string>): void {
  if (!part || typeof part !== 'object') return;
  if (Array.isArray(part)) return part.forEach((x) => changedBy(x, found));
  const o = part as { url?: string; into?: string; fixed?: true; base?: Readonly<Record<string, unknown>>; fields?: { id: string }[]; body?: { set?: object }; bodyOn?: { set?: object } };
  if (o.url?.endsWith('/sprout/settings') && !o.fixed) {
    const ids = (o.fields ?? []).map((f) => f.id);
    for (const k of o.into === 'set' ? [...Object.keys(o.base ?? {}), ...ids] : ids.map((id) => `${o.into}.${id}`)) found.add(k);
    for (const k of Object.keys({ ...o.body?.set, ...o.bodyOn?.set })) found.add(k);
  } else if (o.url) for (const [is, path] of DOORS) if (is.test(o.url)) found.add(path);
  if (o.url?.endsWith('/sites')) found.add(`web.${String(o.base?.['list'])}`);
  Object.values(o).forEach((x) => changedBy(x, found));
}

describe('the Sprout room', () => {
  test('a setting no page can change: each has a control of its own on the page that shows it, and the ones with their own call save', async () => {
    const t = await room();
    const { ada, other } = t.made;
    const api = async (method: string, path: string, body: unknown, headers = ada) => (await t.json(`/api/v1/admin/sprout${path}`, { method, headers, body: JSON.stringify(body) })).status;
    const page = async (at: string) => (await pageModel(t, `/admin/sprout/${at}`, ada, 'sprout-console')).view;
    const orgId = (await t.ctx.db.query<{ id: string }>('select id from orgs'))[0]!.id;
    await tell(t.ctx, orgId, { name: 'seat', title: 'Seat', version: 1, hosted: true }, { name: 'mail', title: 'Mail tools', version: 1, runs: 'live', covers: 'personal', reaches: "the person's mail" });
    expect(JSON.stringify((await t.json('/api/v1/text/write', { method: 'POST', headers: ada, body: JSON.stringify({ writes: [{ address: 'instructions/persona/brief', text: 'Answer in one line.' }] }) })).body)).toContain('saved');
    expect(await api('PATCH', '/settings', { set: { 'records.mode': 'records', 'hosts.shared': true, 'hosts.template': 'seat' } })).toBe(200);

    // Everyone's model has a call of its own; naming nobody for some people's is a slip, never everyone.
    expect(await api('PUT', '/models/start', { model: 'sonnet' }, other)).toBe(403);
    expect(await api('PUT', '/models/start', { model: 'sonnet' })).toBe(200);
    expect(await api('PUT', '/models/for', { was: [], who: [], model: 'haiku' })).toBe(400);
    expect(JSON.stringify(await page('models'))).toContain('Every chat starts on Sonnet');
    expect(await api('POST', '/sites', { site: 'https://example.com/a', list: 'allow' })).toBe(200);
    expect(await api('POST', '/holds', { who: ['grace@example.com'], from: '2026-01-05', to: '', why: 'The spring recall' })).toBe(200);
    expect(await api('POST', '/holds', { who: [], from: '2026-02-05', to: '2026-01-05', why: 'Backwards' })).toBe(400);
    const safety = JSON.stringify(await page('safety'));
    for (const said of ['example.com', 'The spring recall']) expect(safety).toContain(said);
    expect(await api('PUT', '/skills/chief', { text: 'Plan the day around the store.' })).toBe(200);
    const agents = async () => JSON.stringify(await page('agents'));
    expect(await agents()).toContain('Plan the day around the store.');
    expect(await api('PUT', '/skills/chief', { use: '' })).toBe(200);
    expect(await agents()).toContain('It follows the words that come with Vantage.');

    const found = new Set<string>();
    for (const at of [...SPROUT_PAGES, 'service/plan']) changedBy(await page(at), found);
    changedBy((await pageModel(t, '/hub', ada, 'hub')).view.seats, found);
    expect(pathsOf(SproutSettingsSchema).filter((x) => !found.has(x))).toEqual([]);
  });

  test('the form saves into the same text with the rest kept, refuses a form read before a change, and is an admin\'s alone', async () => {
    const t = await room({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token', AI_MODEL: 'claude-test' } });
    const { ada, other } = t.made;
    const view = async () => (await pageModel(t, '/admin/sprout/models/text', ada, 'admin-sprout')).view;
    const put = (body: unknown, headers = ada) => t.json('/api/v1/admin/sprout-settings', { method: 'PUT', headers, body: JSON.stringify(body) });
    // Records are on in the text, which the form does not hold; the form's save keeps them.
    const text = (await view()).settings.text.replace('mode: private', 'mode: records').replace(/readers: \[\]/, 'readers: [grace@example.com]');
    expect(JSON.stringify((await t.json('/api/v1/text/write', { method: 'POST', headers: ada, body: JSON.stringify({ writes: [{ address: 'sprout', text }] }) })).body)).toContain('saved');
    const read = (await view()).form;
    const body = { version: read.version, web: { on: false, allow: [], block: ['example.com'] }, desk_read: { on: true, usd_max: 0.5 }, limits: { daily_usd: 3, monthly_usd: 50, org_monthly_usd: 400 }, turns: { turn_usd: 1.5, turn_steps: 30, big_job_usd: 15, big_job_steps: 300, builder_usd: 30 }, keep_days: 60, persona: 'default', skills: { workspaces: ['harbor'], chief: '' }, seat: { name: 'Bought helper', usd_month: 30, bought: 12, not_renewed: null } };
    expect((await put(body, other)).status).toBe(403);
    const saved = await put(body);
    expect([saved.status, saved.body['status']]).toEqual([200, 'saved']);
    const after = await view();
    expect([after.form.web.block, after.form.limits, after.form.keepDays, after.form.turns]).toEqual([['example.com'], { daily: 3, monthly: 50, org: 400 }, 60, { usd: 1.5, steps: 30, bigJobUsd: 15, bigJobSteps: 300, builderUsd: 30 }]);
    expect(after.settings.text).toContain('grace@example.com');
    expect((await put(body)).status).toBe(409);
    expect((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from audit where what = 'sprout.settings.save'"))[0]!.n).toBeGreaterThanOrEqual(1);
  });

  test('one person\'s own limit leaves everyone\'s alone, never turns a person who is off back on, and is an admin\'s alone', async () => {
    const t = await room();
    const { ada, other } = t.made;
    const at = '/api/v1/admin/sprout/limits/people';
    const put = (body: unknown, headers = ada) => t.json(at, { method: 'PUT', headers, body: JSON.stringify(body) });
    const [grace] = await t.ctx.db.query<{ id: string; org_id: string; email: string }>('select id, org_id, email from users where email like $1', ['grace%']);
    const own = () => personLimits(t.ctx.db, grace!.org_id);
    expect((await put({ who: grace!.email, daily: 100, monthly: null }, other)).status).toBe(403);
    expect((await put({ who: grace!.email, daily: 100, monthly: null })).status).toBe(200);
    expect(await own()).toMatchObject([{ userId: grace!.id, dailyUsd: 100, blocked: false }]);
    expect((await t.json(`${at}/${grace!.id}`, { method: 'DELETE', headers: other })).status).toBe(403);
    expect((await t.json(`${at}/${grace!.id}`, { method: 'DELETE', headers: ada })).status).toBe(200);
    expect(await own()).toEqual([]);
    await setPersonLimits(t.ctx.db, grace!.org_id, grace!.id, grace!.id, { blocked: true });
    await put({ who: grace!.id, daily: 20, monthly: 200 });
    await t.json(`${at}/${grace!.id}`, { method: 'DELETE', headers: ada });
    expect(await own()).toMatchObject([{ blocked: true }]);
  });
});
