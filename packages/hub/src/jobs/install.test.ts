/** Job installs (VAN-3106): who installs and switches, the read-back the runtime takes, and a template agent that reaches only where its template is installed. */
import { tell } from '../templates/fixture.ts';
import { describe, expect, test } from 'bun:test';
import { pageModel } from '../testing.ts';
import { seeded } from './fixture.ts';
import { agentById, agentForClient, unnamed } from '../auth/agents.ts';
import { nameAgents, unnamedOrgs } from '../catalog/agent-names.ts';
import type { HttpError } from '../http.ts';
import { installJob, switchInstall } from './install-write.ts';
import { rebuildInstall } from './install.ts';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

describe('job installs', () => {
  test('only an admin installs, a template runs as a job, one install a space, and a personal job names people who open it', async () => {
    const { t, ada, bob } = await seeded();
    expect((await t.json('/api/v1/installs', { method: 'POST', headers: bob.headers, body: JSON.stringify({ workspace: 'shop-floor', template: 'tidy-up' }) })).status).toBe(403);
    expect((await t.json('/api/v1/installs', { method: 'POST', headers: ada.headers, body: JSON.stringify({ workspace: 'shop-floor', template: 'brief-writer' }) })).status).toBe(404);
    const made = await t.json('/api/v1/installs', { method: 'POST', headers: ada.headers, body: JSON.stringify({ workspace: 'shop-floor', template: 'tidy-up' }) });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ template: 'tidy-up', workspace: 'shop-floor', mode: 'workspace', acts: 'suggest', on: false, model: null, trigger: { on: 'item' } });
    expect((await t.json('/api/v1/installs', { method: 'POST', headers: ada.headers, body: JSON.stringify({ workspace: 'shop-floor', template: 'tidy-up' }) })).status).toBe(409);
    expect((await refusal(installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['cy@example.com'] }))).message).toContain('does not open shop-floor');
    expect((await refusal(installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'], model: 'other-model' }))).message).toContain('not one an admin allows');
    expect((await refusal(installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up', trigger: { on: 'journal' } }))).message).toContain('only a personal job');
    const coach = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'] });
    expect(coach).toMatchObject({ mode: 'personal', trigger: { on: 'journal' }, people: [{ user: bob.principal.userId, on: false }] });
    const { folded, stored } = await rebuildInstall(t.ctx.db, ada.principal.orgId, coach.id);
    expect(folded).toEqual(stored!);
    const listed = await t.json('/api/v1/installs', { headers: bob.headers });
    expect((listed.body['installs'] as { template: string }[]).map((i) => i.template).sort()).toEqual(['goal-coach', 'tidy-up']);
  });

  test("a space job is its owner's switch; a personal job is its person's, or an admin's for them, and asks no one anything, and the history says who and for whom", async () => {
    const { t, ada, bob, cy } = await seeded();
    const tidy = (await t.json('/api/v1/installs', { method: 'POST', headers: ada.headers, body: JSON.stringify({ workspace: 'shop-floor', template: 'tidy-up' }) })).body as { id: string };
    expect((await t.json(`/api/v1/installs/${tidy.id}/switch`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ on: true }) })).status).toBe(403);
    expect((await t.json(`/api/v1/installs/${tidy.id}/switch`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ on: true }) })).body).toMatchObject({ on: true, by: 'ada@example.com' });

    const coach = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'] });
    expect((await refusal(switchInstall(t.ctx, cy.principal, coach.id, true))).status).toBe(404);
    // The switch is plain (VAN-3114): the person, their agent, or an admin turns it on, and none is sent anywhere.
    const mine = await t.json(`/api/v1/installs/${coach.id}/switch`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ on: true }) });
    expect(mine.body).toMatchObject({ people: [{ address: 'bob@example.com', on: true, by: 'bob@example.com' }] });
    expect(mine.body['consent']).toBeUndefined();

    const off = await t.json(`/api/v1/installs/${coach.id}/switch`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ on: false, person: 'bob@example.com' }) });
    expect(off.body).toMatchObject({ people: [{ address: 'bob@example.com', on: false, by: 'ada@example.com' }] });
    expect((await t.json(`/api/v1/installs/${coach.id}/switch`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ on: false, person: 'ada@example.com' }) })).status).toBe(403);
    const history = (await t.json(`/api/v1/installs/${coach.id}/history`, { headers: bob.headers })).body['events'] as Record<string, unknown>[];
    expect(history.map((e) => [e['type'], e['by'], e['person'] ?? null])).toEqual([
      ['installed', 'ada@example.com', null],
      ['switched', 'bob@example.com', 'bob@example.com'],
      ['switched', 'ada@example.com', 'bob@example.com'],
    ]);
  });

  test("the runtime's own agent reads an install back, as the runtime checks it; a stopped space reads as off", async () => {
    const { t, ada, bob, cy } = await seeded();
    const coach = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'] });
    const tidy = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up' });
    await switchInstall(t.ctx, ada.principal, tidy.id, true);
    await switchInstall(t.ctx, ada.principal, coach.id, true, 'bob@example.com');
    // The runtime's reader token: an admin's, pinned to a workspace of its own, for the agent the setting names.
    const minted = await t.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'runtime reader', kind: 'automation', workspace: 'shop-floor', role: 'viewer', agent: 'Graft' }) });
    const reader = { authorization: `Bearer ${minted.body['token'] as string}` };
    expect((await t.json(`/api/v1/installs/${coach.id}?person=bob@example.com`, { headers: reader })).body).toEqual({ id: coach.id, serves: { name: 'goal-coach', version: 2, mark: 'copy-2' }, template: 'goal-coach', workspace: 'shop-floor', mode: 'personal', model: null, budget: null, on: true, by: null, person: { address: 'bob@example.com', on: true }, acts: 'suggest', guidance: '' });
    expect((await t.json(`/api/v1/installs/${coach.id}?person=cy@example.com`, { headers: reader })).body).toMatchObject({ person: null });
    expect((await t.json(`/api/v1/installs/${tidy.id}`, { headers: reader })).body).toMatchObject({ mode: 'workspace', on: true, by: 'ada@example.com', person: null });
    expect((await t.json(`/api/v1/installs/${tidy.id}`, { headers: cy.headers })).status).toBe(404);
    // An agent of the same name that an admin did not make reads only what its maker may see.
    const elsewhere = await t.json('/api/v1/tokens', { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'not the runtime', kind: 'automation', workspace: 'shop-floor', role: 'viewer', agent: 'Graft' }) });
    expect((await t.json(`/api/v1/installs/${tidy.id}`, { headers: { authorization: `Bearer ${elsewhere.body['token'] as string}` } })).status).toBe(200);
    expect((await t.json('/api/v1/workspaces/shop-floor/jobs', { method: 'PUT', headers: bob.headers, body: JSON.stringify({ stopped: true }) })).status).toBe(403);
    expect((await t.json('/api/v1/workspaces/shop-floor/jobs', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ stopped: true }) })).body).toEqual({ stopped: true });
    expect((await t.json(`/api/v1/installs/${tidy.id}`, { headers: reader })).body).toMatchObject({ on: false });
    expect((await t.json(`/api/v1/installs/${coach.id}?person=bob@example.com`, { headers: reader })).body).toMatchObject({ on: false, person: { on: false } });
    await t.json(`/api/v1/installs/${tidy.id}`, { method: 'DELETE', headers: ada.headers });
    expect((await t.json(`/api/v1/installs/${tidy.id}`, { headers: reader })).status).toBe(404);
  });

  test("a template agent's installs token reaches each space its template is installed in, and only there", async () => {
    const { t, ada, bob } = await seeded();
    expect((await t.json('/api/v1/tokens', { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'tidy', kind: 'automation', workspace: 'installs', role: 'author', agent: 'tidy-up' }) })).status).toBe(403);
    expect((await t.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'tidy', kind: 'automation', workspace: 'installs', role: 'author' }) })).status).toBe(403);
    const minted = await t.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'tidy', kind: 'automation', workspace: 'installs', role: 'author', agent: 'tidy-up' }) });
    expect(minted.status).toBe(201);
    const agent = { authorization: `Bearer ${minted.body['token'] as string}` };
    const slugs = async () => ((await t.json('/api/v1/workspaces', { headers: agent })).body['workspaces'] as { slug: string; role: string }[]).map((w) => `${w.slug}:${w.role}`);
    expect(await slugs()).toEqual([]);
    // Bob's own workspace, where the admin holds no grant: the install is the agent's grant there.
    const bobs = ((await t.json('/api/v1/workspaces', { headers: bob.headers })).body['workspaces'] as { slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
    const there = await installJob(t.ctx, ada.principal, { workspace: bobs.slug, template: 'tidy-up' });
    await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up' });
    expect((await slugs()).sort()).toEqual([`${bobs.slug}:author`, 'shop-floor:author'].sort());
    // A run that names its install reaches that install's workspace alone; an install of another template, or none, signs nothing in.
    const one = async (install: string) => t.json('/api/v1/workspaces', { headers: { ...agent, 'x-vantage-install': install } });
    expect(((await one(there.id)).body['workspaces'] as { slug: string }[]).map((w) => w.slug)).toEqual([bobs.slug]);
    const coach = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'] });
    expect((await one(coach.id)).status).toBe(401);
    expect((await one('ins_nothing')).status).toBe(401);
    await t.json(`/api/v1/installs/${there.id}`, { method: 'DELETE', headers: ada.headers });
    expect(await slugs()).toEqual(['shop-floor:author']);
    expect((await one(there.id)).status).toBe(401);
    // Once its maker is no longer an admin, the token signs in no more.
    await t.ctx.db.query('update users set system_role = null where id = $1', [ada.principal.userId]);
    expect((await t.json('/api/v1/workspaces', { headers: agent })).status).toBe(401);
  });

  test("an agent that signed in by its application's id alone takes its template's name, and one its person named keeps it", async () => {
    const { t, net, ada, bob } = await seeded();
    const orgId = ada.principal.orgId;
    const app = 'app-of-builder';
    const made = await agentForClient(t.ctx.db, { orgId, userId: ada.principal.userId, name: unnamed(app), client: app });
    const kept = await agentForClient(t.ctx.db, { orgId, userId: bob.principal.userId, name: 'My builder', client: app });
    expect(await unnamedOrgs(t.ctx.db)).toEqual([orgId]);
    // Until the catalog says whose identity it is, it stays as it was.
    expect(await nameAgents(t.ctx, orgId)).toBe(0);
    await tell(t.ctx, orgId, { name: 'shop-builder', identity: app });
    expect(await nameAgents(t.ctx, orgId)).toBe(1);
    expect((await agentById(t.ctx.db, made.id))!.name).toBe('shop-builder');
    expect((await agentById(t.ctx.db, kept.id))!.name).toBe('My builder');
    expect(await unnamedOrgs(t.ctx.db)).toEqual([]);
  });

  test("an app that is no template's takes its name from the catalog and follows it, one the catalog does not know waits, and a name its person gave stays", async () => {
    const { t, net, ada, bob } = await seeded();
    const orgId = ada.principal.orgId;
    const make = (p: typeof ada, client: string, name = unnamed(client)) => agentForClient(t.ctx.db, { orgId, userId: p.principal.userId, name, client });
    const [till, own, lost] = [await make(ada, 'app-of-till'), await make(bob, 'app-of-till', 'My till'), await make(ada, 'app-of-nobody')];
    const names = async () => Promise.all([till, own, lost].map(async (a) => (await agentById(t.ctx.db, a.id))!.name));
    let title = 'Till sign-in';
    // The catalog holds the app twice, and only one of the two says what it is.
    net.also = ({ url }) => (new URL(url).searchParams.get('filter')?.includes('app-of-till') ? Response.json({ entities: [{ title: 'till', fields: { app_id: 'app-of-till' } }, { title, fields: { app_id: 'app-of-till', description: 'Signs the tills in.' } }] }) : undefined);
    expect(await nameAgents(t.ctx, orgId)).toBe(1);
    expect(await names()).toEqual(['Till sign-in', 'My till', unnamed('app-of-nobody')]);
    expect(await unnamedOrgs(t.ctx.db)).toEqual([]);
    title = 'Shop till';
    await t.ctx.db.query("update agents set catalog_asked_at = now() - interval '2 days'");
    expect(await unnamedOrgs(t.ctx.db)).toEqual([orgId]);
    await nameAgents(t.ctx, orgId);
    expect(await names()).toEqual(['Shop till', 'My till', unnamed('app-of-nobody')]);
  });

  test("a helper's last run is its job's, as Your jobs has it: the reader's own, never another person's", async () => {
    const { t, ada, bob } = await seeded();
    const people = ['ada@example.com', 'bob@example.com'];
    const coach = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people });
    for (const p of [ada, bob]) await agentForClient(t.ctx.db, { orgId: ada.principal.orgId, userId: p.principal.userId, name: 'goal-coach', client: 'app-of-coach' });
    await t.ctx.db.query('update agents set last_used_at = null');
    const when = async (who: typeof ada) => (await pageModel(t, '/settings/agents', who.headers, 'agents')).view.helpers.map((h) => [h.title, h.when]);
    expect(await when(bob)).toEqual([['goal-coach', 'No work on record']]);
    await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, at, cause, sent_at) values ('f1', $1, $2, $3, 'r1', now(), '{}', now())", [ada.principal.orgId, coach.id, bob.principal.userId]);
    expect((await when(bob))[0]![1]).toStartWith('Ran ');
    expect(await when(ada)).toEqual([['goal-coach', 'No work on record']]);
    // Once a week passed, a job that is off moves to the unused, one that is on stays, and one that works for a space stands apart, for the admin whose key it runs on.
    const tidy = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up' });
    await switchInstall(t.ctx, ada.principal, tidy.id, true);
    await switchInstall(t.ctx, bob.principal, coach.id, true);
    expect((await t.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'tidy', kind: 'automation', workspace: 'installs', role: 'author', agent: 'tidy-up' }) })).status).toBe(201);
    await t.ctx.db.query("update agents set created_at = now() - interval '9 days'");
    const groups = async (who: typeof ada) => {
      const { view } = await pageModel(t, '/settings/agents', who.headers, 'agents');
      return [view.sentence, view.unused.map((x) => [x.title, x.why.split('.')[0]]), view.helpers.map((h) => h.title), view.spaceHelpers.map((h) => [h.title, h.does])];
    };
    expect(await groups(bob)).toEqual(['1 agent acts for you. None is working now.', [], ['goal-coach'], []]);
    expect(await groups(ada)).toEqual(['1 agent acts for you, and 1 works for spaces on your keys. None is working now.', [['goal-coach', 'Its job is not on for you']], [], [['tidy-up', 'Runs a job, in 1 space']]]);
  });
});
