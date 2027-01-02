import { describe, expect, test } from 'bun:test';
import { dayOf } from '../day.ts';
import { pageModel, world } from '../testing.ts';
import { RUNNER } from '../jobs/fixture.ts';
import { setOrgSetting } from '../org-settings.ts';
import { toldOf } from './report.ts';
import { adminDesks, makeAdminDesk, reportsTo } from './desk.ts';

const DESK = 'vantage-administration';

/** A hub with its desk made: a Platform admin, one more person, and somebody the admin put on the desk by hand. */
const desk = world(
  async (t) => {
    const admin = await t.bearer('ada', { admin: true });
    const [bo, cy] = [await t.bearer('bo'), await t.bearer('cy')];
    await adminDesks(t.ctx);
    await t.json(`/api/v1/workspaces/${DESK}/grants`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ role: 'author', subjectKind: 'user', subjectId: cy.principal.userId }) });
    await setOrgSetting(t.ctx.db, admin.principal.orgId, 'sprout', { hosts: { own_machines: true, shared: false } });
    return { orgId: admin.principal.orgId, admin: admin.headers, bo: bo.headers, ids: { ada: admin.principal.userId, bo: bo.principal.userId, cy: cy.principal.userId } };
  },
  { env: { JOB_RUNNER: JSON.stringify(RUNNER), AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'key-1' } },
);
type At = Awaited<ReturnType<typeof desk>>;

/** Calls the API as the person does in their own browser. */
const browser = (t: At, who: string) => (method: string, path: string, body?: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'x-forwarded-user': who, origin: new URL(t.ctx.config.PUBLIC_URL).origin }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const named = (t: At): Promise<string[]> => t.ctx.db.query<{ id: string }>("select g.subject_id as id from grants g join workspaces w on w.id = g.workspace_id where w.slug = $1 and g.subject_kind = 'user'", [DESK]).then((r) => r.map((x) => x.id).sort());
const system = (t: At, id: string, body: object) => t.json(`/api/v1/admin/users/${id}`, { method: 'PATCH', headers: t.made.admin, body: JSON.stringify(body) });

describe("Vantage's own service desk (VAN-3225)", () => {
  test('a desk an admin put away is never made again, and one that stands is never made twice', async () => {
    const t = await desk();
    const { orgId } = t.made;
    await makeAdminDesk(t.ctx, orgId);
    expect((await t.ctx.db.query('select 1 from workspaces where slug like $1', [`${DESK}%`])).length).toBe(1);
    expect((await t.json(`/api/v1/workspaces/${DESK}/archive`, { method: 'POST', headers: t.made.admin })).status).toBeLessThan(300);
    await adminDesks(t.ctx);
    expect((await t.ctx.db.query('select 1 from workspaces where slug like $1', [`${DESK}%`])).length).toBe(1);
    expect((await reportsTo(t.ctx.db, orgId)).to).toBeUndefined();
  });

  test('its managers follow the Platform admin role, and whoever was named by hand stays', async () => {
    const t = await desk();
    const { ada, bo, cy } = t.made.ids;
    expect(await named(t)).toEqual([ada, cy].sort());
    expect((await system(t, bo, { system: 'platform' })).status).toBe(200);
    expect(await named(t)).toEqual([ada, bo, cy].sort());
    await system(t, bo, { system: null });
    await system(t, cy, { system: 'platform' });
    await system(t, cy, { system: null });
    expect(await named(t)).toEqual([ada, cy].sort());
  });

  test('an admin who is there through their role still starts on Today, and whoever was named starts on the Desk', async () => {
    const t = await desk();
    const opens = async (who: string) => (await t.app.request('/', { headers: { 'x-forwarded-user': who, 'sec-fetch-site': 'none' } })).headers.get('location');
    expect(await opens('ada')).toBeNull();
    await t.json(`/api/v1/workspaces/${DESK}/desk`, { method: 'PUT', headers: t.made.admin, body: JSON.stringify({ agents: ['cy@example.com'] }) });
    expect(await opens('cy')).toBe('/desk');
  });

  test('anyone files one request for a tool, a second press opens it, and only their own browser sends it', async () => {
    const t = await desk();
    const bo = browser(t, 'bo');
    expect((await t.json('/api/v1/me/sprout/problems', { method: 'POST', headers: t.made.bo, body: JSON.stringify({ tool: 'vantage' }) })).status).toBe(403);
    const first = await bo('POST', '/me/sprout/problems', { tool: 'vantage' });
    expect(first.status).toBe(200);
    expect(first.body['href']).toStartWith(`/w/${DESK}/work/`);
    expect((await bo('POST', '/me/sprout/problems', { tool: 'vantage', text: 'Again.' })).body).toMatchObject({ key: first.body['key'], already: true });
    const other = await bo('POST', '/me/sprout/problems', { text: 'The search page is blank. It was fine on Monday.' });
    expect(other.body['key']).not.toBe(first.body['key']);
    expect((await bo('POST', '/me/sprout/problems', { text: ' ' })).status).toBe(400);
    const open = await t.ctx.db.query<{ title: string; requester: string }>('select title, asker_id as requester from items where key = any($1::text[]) order by title', [[first.body['key'], other.body['key']]]);
    expect(open.map((i) => i.requester)).toEqual([t.made.ids.bo, t.made.ids.bo]);
    expect(open[0]!.title).toBe('The search page is blank.');
    expect((await toldOf(t.ctx.db, t.made.orgId, 'vantage')).map((x) => x.key)).toEqual([String(first.body['key'])]);
  });

  test('a report goes to the space an admin named, and only to one everybody may ask', async () => {
    const t = await desk();
    await t.json('/api/v1/workspaces', { method: 'POST', headers: t.made.admin, body: JSON.stringify({ name: 'Harbor' }) });
    const put = (headers: Record<string, string>, space: string) => t.json('/api/v1/admin/reports', { method: 'PUT', headers, body: JSON.stringify({ space }) });
    expect((await put(t.made.bo, DESK)).status).toBe(403);
    expect((await put(t.made.admin, 'harbor')).status).toBe(400);
    expect((await put(t.made.admin, DESK)).body).toMatchObject({ to: { slug: DESK } });
  });

  test("a person's own page shows their own use and no one else's, and says trouble with no count", async () => {
    const t = await desk();
    const { orgId, ids } = t.made;
    const add = (who: string, n: number, failed: number) => t.ctx.db.query("insert into sprout_person_counts (org_id, day, user_id, what, key, n, total) values ($1, $2::date, $3, 'app', 'mail', $4, $5)", [orgId, dayOf(), who, n, failed]);
    await add(ids.bo, 7, 5);
    await add(ids.ada, 90, 0);
    const { view } = await pageModel(t, '/settings/sprout/tools', t.made.bo, 'sprout-tools');
    const mail = view.groups.flatMap((g) => g.tools).find((x) => x.id === 'mail');
    expect(mail).toMatchObject({ uses: 7, state: 'trouble' });
    expect(JSON.stringify(view)).not.toContain('fail');
    expect(view.tells).toBe('Vantage Administration');
  });
});
