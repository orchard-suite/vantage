/** Vantage offers what it holds to the catalog under its own prefix, and what waits on its stewards as approvals (VAN-3021). */
import { describe, expect, test } from 'bun:test';
import { testApp, type FakeCall } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { findItem } from '../tracking/access.ts';
import { link, put } from '../tracking/write.ts';
import { grantStanding } from '../tracking/standing-write.ts';
import { BLUEPRINTS, PREFIX, offered as offeredKinds, personBlueprint } from './kinds.ts';
import { claim } from '../tracking/work.ts';
import { pushCatalog } from './push.ts';
import { decideApproval } from './approvals.ts';
import { writeEdition } from '../standards/repo.ts';
import { EMPTY_BODY } from '../standards/model.ts';

/** A roadmap item's cost seen in use, which the gate into now asks for (ORC-0072). */
const SEEN = '## Seen in use\n\nA buyer waited on the prices.\n';

const KINDS = [
  'title: Shop plan\nkind: { prefix: PLAN, name: Shop plan, base: roadmap-item }\nviews: []\n',
  'title: Shop proposals\nkind: { prefix: PROP, name: Shop proposals, base: proposal }\nviews: []\n',
];
const DOC = 'title: Checkout\nnodes:\n  - { name: Shop API, type: api }\nviews: []\n';
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;
const PROPOSAL = 'Move the cache work.\n\n```proposal\nreason: It slipped.\nevidence: [PLAN-1#history]\nchanges:\n  - { id: c1, do: horizon, item: PLAN-1, to: next }\n```\n';

/** A catalog's ingest that takes every call and answers a run's id, refusing an entity once told to. */
function catalog() {
  const calls: FakeCall[] = [];
  let reject = false;
  const fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: typeof init?.body === 'string' ? init.body : undefined });
      const json = url.endsWith('/v1/ingest/runs') ? { id: 'run-1' } : url.endsWith('/entities') && reject ? { rejected: [{ key: 'x', message: 'no' }] } : {};
      return new Response(JSON.stringify(json), { status: url.endsWith('/v1/ingest/runs') ? 201 : 200, headers: { 'content-type': 'application/json' } });
    },
    { preconnect: () => undefined },
  );
  return { fetch, calls, reject: (on: boolean) => (reject = on) };
}

const PUSH = { url: 'https://catalog.example.com/', token: 'catalog-token', approvals: { blueprint: 'it_approval', person: 'person:{email}', delegate: 'vantage' }, people: { blueprint: 'person' } };

async function seeded(push: Record<string, unknown> | null = PUSH) {
  const net = catalog();
  const t = await testApp({ env: push ? { CATALOG_PUSH: JSON.stringify(push) } : {}, fetch: net.fetch });
  const ada = await t.bearer('ada', { admin: true });
  const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) });
  expect(made.status).toBe(201);
  const ws = { slug: 'shop' };
  for (const yaml of [...KINDS, DOC]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-token', 'src-123');
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'payments', name: 'payments', kind: 'program', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'payments');
  const row = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'vantage', host: 'node-1' });
  const bot: Principal = { ...ada.principal, agent: { id: row.id, label: 'vantage on node-1' }, surface: 'mcp' };
  await grantStanding(t.ctx, ada.principal, { agent: row.id, scope: 'payments', policy: ['file'], ends: nextYear });
  await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Cache the prices', body: SEEN, labels: { horizon: 'now' }, owner: 'me' }, 'r1');
  await link(t.ctx, ada.principal, 'PLAN-1', { rel: 'box', target: `${ws.slug}/checkout#shop-api` }, 'l1');
  const org = (await t.ctx.db.query<{ slug: string }>('select slug from orgs where id = $1', [ada.principal.orgId]))[0]!.slug;
  const sent = (path: string) => net.calls.filter((c) => c.url.endsWith(path)).map((c) => JSON.parse(c.body ?? '{}') as Record<string, unknown>);
  const entities = () => sent('/entities').flatMap((b) => b['entities'] as { blueprint: string; key: string; title: string; fields: Record<string, unknown>; relations: Record<string, unknown> }[]);
  const queued = async () => Number((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from jobs where kind = 'catalog' and state = 'queued'"))[0]!.n);
  return { t, ada, bot, ws, org, net, sent, entities, queued };
}

describe('the catalog push', () => {
  test('offers every kind under the vantage prefix and section, then pushes a snapshot under the organization with links between its things', async () => {
    const { t, ada, ws, org, net, sent, entities } = await seeded();
    expect(await pushCatalog(t.ctx, ada.principal.orgId)).toMatchObject({ status: 'pushed' });
    expect(net.calls.every((c) => c.headers['authorization'] === 'Bearer src-123')).toBe(true);
    const offered = sent('/v1/ingest/blueprints')[0]!['blueprints'] as { id: string; group: string }[];
    expect(offered.map((b) => b.id)).toEqual([...BLUEPRINTS.map((b) => b.id), `${PREFIX}person`]);
    expect(offered.every((b) => b.id.startsWith(PREFIX) && b.group === 'Vantage')).toBe(true);
    expect(sent('/v1/ingest/runs')[0]).toEqual({ mode: 'snapshot', scope: `vantage/${org}`, write: 'upsert' });
    expect(net.calls.at(-1)!.url).toBe('https://catalog.example.com/v1/ingest/runs/run-1/commit');
    const all = entities();
    const one = (blueprint: string, key: string) => all.find((e) => e.blueprint === `${PREFIX}${blueprint}` && e.key === key);
    expect(one('workspace', `${org}/${ws.slug}`)).toMatchObject({ fields: { slug: ws.slug, scope: 'payments' } });
    expect(one('document', `${org}/${ws.slug}/checkout`)).toMatchObject({ title: 'Checkout', relations: { workspace: `${PREFIX}workspace:${org}/${ws.slug}` } });
    // A kind is keyed by its id, which a rename of its file or its space leaves alone (VAN-3144).
    const plan = all.find((e) => e.blueprint === `${PREFIX}kind` && e.title === 'Shop plan')!;
    expect(plan.key).toMatch(new RegExp(`^${org}/kind/[\\w-]+$`));
    expect(plan).toMatchObject({ fields: { address: `${ws.slug}/shop-plan`, base: 'roadmap-item' }, relations: { workspace: `${PREFIX}workspace:${org}/${ws.slug}` } });
    // Its workflow goes with it (VAN-3021): the stages and moves the gate enforces.
    expect(plan.fields['stages']).toContain('planned (not-started)');
    expect(String(plan.fields['lifecycle'])).toContain('Planned to Building (work starts): proof');
    // An item carries its state and labels, never its body, and links the boxes it changes.
    expect(one('item', `${org}/PLAN-1`)).toMatchObject({ title: 'PLAN-1 Cache the prices', fields: { state: 'planned', scope: 'payments', owner: 'ada@example.com', labels: ['horizon=now'] }, relations: { kind: `${PREFIX}kind:${plan.key}`, boxes: [`${PREFIX}document:${org}/${ws.slug}/checkout`] } });
    expect(typeof one('item', `${org}/PLAN-1`)!.fields['since_at']).toBe('string');
    expect(one('delegation', `${org}/delegation/1`)).toMatchObject({ fields: { scope: 'payments', agent: 'vantage', granted_by: 'ada@example.com', policy: ['file'], state: 'in force' } });
    // Each person's load goes on a person of its own, related to the estate's people by email (VAN-3088).
    expect(one('person', `${org}/ada@example.com`)).toMatchObject({ fields: { email: 'ada@example.com', open: 1, mirrored: 0, per_week: 0, over: false }, relations: {} });
    expect(one('person', `${org}/ada@example.com`)!.fields['weeks_of_work']).toBeUndefined();
    const person = (sent('/v1/ingest/blueprints')[0]!['blueprints'] as { id: string; relations: Record<string, { target: string }> }[]).find((b) => b.id === `${PREFIX}person`)!;
    expect(person.relations['person']!.target).toBe('person');
    // A kind's own document is the kind, not a document.
    expect(all.some((e) => e.blueprint === `${PREFIX}document` && e.title === 'Shop plan')).toBe(false);
  });

  test('a restricted area stays out of the catalog, since it is hidden by design', async () => {
    const { t, ada, org, entities } = await seeded();
    await t.ctx.db.query("insert into workspaces (id, org_id, kind, name, slug, owner_user_id, area_of, area_name) select 'area-1', org_id, 'area', 'Ada (restricted)', 'ada-restricted', owner_user_id, id, 'Restricted' from workspaces where org_id = $1 and kind = 'personal' limit 1", [ada.principal.orgId]);
    expect(await pushCatalog(t.ctx, ada.principal.orgId)).toMatchObject({ status: 'pushed' });
    expect(entities().some((e) => e.key === `${org}/ada-restricted`)).toBe(false);
    expect(entities().some((e) => e.blueprint === `${PREFIX}workspace`)).toBe(true);
  });

  test('the conflict kind offers every state a conflict can hold, so the catalog takes a settled or dismissed one', async () => {
    const { t } = await seeded();
    const check = (await t.ctx.db.query<{ def: string }>("select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'standard_conflicts_state_check'"))[0]!.def;
    const states = [...check.matchAll(/'([a-z]+)'/g)].map((m) => m[1]!);
    const offered = BLUEPRINTS.find((b) => b.id === `${PREFIX}conflict`)!.fields['state']!.values;
    expect([...(offered ?? [])].sort()).toEqual([...states].sort());
  });

  test('a link names its target as an id, so a standard whose scope holds a colon still links the one it builds on', async () => {
    const { t, ada, org, entities } = await seeded();
    const edition = (scope: string, builds_on: { scope: string; version: number }[]) => ({ scope, version: 1, state: 'published' as const, hash: scope, body: EMPTY_BODY, manifest: { scope, name: scope, kind: 'team', builds_on }, changes: [], problems: [], by: 'ada@example.com' });
    await writeEdition(t.ctx.db, ada.principal.orgId, edition('organization:acme', []));
    await writeEdition(t.ctx.db, ada.principal.orgId, edition('team:payments', [{ scope: 'organization:acme', version: 1 }]));
    expect(await pushCatalog(t.ctx, ada.principal.orgId)).toMatchObject({ status: 'pushed' });
    const team = entities().find((e) => e.key === `${org}/standard/team:payments@1`)!;
    expect(team.relations).toEqual({ builds_on: [`${PREFIX}standard:${org}/standard/organization:acme@1`] });
    // Every link reads, at its first colon, as the kind its relation targets.
    const targets = new Map([...BLUEPRINTS, personBlueprint('person')].map((b) => [b.id, b.relations]));
    for (const e of entities())
      for (const [name, v] of Object.entries(e.relations))
        for (const x of v === null ? [] : Array.isArray(v) ? v : [v]) expect(String(x).slice(0, String(x).indexOf(':'))).toBe(targets.get(e.blueprint)![name]!.target);
  });

  test('a change queues one push for the organization, and a push of the same holdings sends nothing', async () => {
    const { t, ada, net, queued } = await seeded();
    await t.ctx.db.query("delete from jobs where kind = 'catalog'");
    await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Warm the cache' }, 'r2');
    await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Read through the cache' }, 'r3');
    expect(await queued()).toBe(1);
    expect((await pushCatalog(t.ctx, ada.principal.orgId)).status).toBe('pushed');
    const after = net.calls.length;
    expect(await pushCatalog(t.ctx, ada.principal.orgId)).toMatchObject({ status: 'unchanged' });
    expect(net.calls.length).toBe(after);
  });

  test('a push the catalog refused part of is sent again on the next one', async () => {
    const { t, ada, net } = await seeded();
    net.reject(true);
    await pushCatalog(t.ctx, ada.principal.orgId);
    net.reject(false);
    expect((await pushCatalog(t.ctx, ada.principal.orgId)).status).toBe('pushed');
  });

  test('with no push set, a change queues nothing and a push sends nothing', async () => {
    const { t, ada, net, queued } = await seeded(null);
    await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Warm the cache' }, 'r2');
    expect(await queued()).toBe(0);
    expect(await pushCatalog(t.ctx, ada.principal.orgId)).toMatchObject({ status: 'off' });
    expect(net.calls).toHaveLength(0);
  });
});

describe('steward items as approvals', () => {
  test('a proposal waiting is an approval for its owner, with the actions that decide it as the person who acted', async () => {
    const { t, ada, bot, org, sent, entities } = await seeded();
    await put(t.ctx, bot, { kind: 'PROP', title: 'Move the cache work', body: PROPOSAL }, 'p1');
    await pushCatalog(t.ctx, ada.principal.orgId);
    const record = entities().find((e) => e.blueprint === 'it_approval');
    expect(record).toMatchObject({ key: `vantage/${org}/proposal/PLAN-2`, fields: { source: 'vantage', kind: 'vantage proposal', decision: 'pending' }, relations: { approvers: ['person:ada@example.com'] } });
    // The estate's approvals kind gains only the values Vantage writes.
    expect((sent('/v1/ingest/blueprints')[1]!['blueprints'] as { id: string }[])[0]!.id).toBe('it_approval');
    const actions = sent('/v1/actions/vantage_approve');
    expect(actions[0]).toMatchObject({ blueprint: 'it_approval', listed: false, where: { field: 'source', value: 'vantage' }, backend: { type: 'webhook', url: `${t.ctx.config.PUBLIC_URL}/api/v1/approvals/decide`, onBehalf: 'vantage', body: { key: '{{ entity.key }}', decision: 'approve' } } });
    expect(sent('/v1/actions/vantage_decline')).toHaveLength(1);
  });

  test('deciding one calls the act it stands for, as that person: an agent is refused, the owner accepts, and the record leaves the next push', async () => {
    const { t, ada, bot, org, net, entities } = await seeded();
    await put(t.ctx, bot, { kind: 'PROP', title: 'Move the cache work', body: PROPOSAL }, 'p1');
    const key = `vantage/${org}/proposal/PLAN-2`;
    const refused = await decideApproval(t.ctx, bot, key, { decision: 'approve' }).catch((e: unknown) => e as HttpError);
    expect((refused as HttpError).message).toContain("a person's act");
    expect(await decideApproval(t.ctx, ada.principal, key, { decision: 'approve' })).toContain('PLAN-2');
    expect((await findItem(t.ctx, ada.principal, 'PLAN-1')).item.labels['horizon']).toBe('next');
    net.calls.length = 0;
    await pushCatalog(t.ctx, ada.principal.orgId);
    expect(entities().some((e) => e.blueprint === 'it_approval')).toBe(false);
  });

  test('over HTTP, a key of another organization or kind is refused', async () => {
    const { t, ada } = await seeded();
    const r = await t.json('/api/v1/approvals/decide', { method: 'POST', headers: ada.headers, body: JSON.stringify({ key: 'orrery/run/7', decision: 'approve' }) });
    expect(r.status).toBe(400);
    expect(String(r.body['error'] ?? r.body['message'] ?? JSON.stringify(r.body))).toContain('not an approval of this organization');
  });
});

describe('what the hub holds around its spaces (ORC-1001)', () => {
  const MEMBERS = { ...PUSH, people: { blueprint: 'person', members: true } };

  test('a team space carries its counts, and its members only once the push says the catalog keeps spaces to them', async () => {
    const { t, ada, ws, org, entities } = await seeded(MEMBERS);
    const bob = await t.bearer('bob');
    const cy = await t.bearer('cy');
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ('g-bob', $1, $2, 'viewer', 'user', $3)", [ada.principal.orgId, wsId, bob.principal.userId]);
    await t.ctx.db.query("insert into teams (id, org_id, name, slug) values ('team-1', $1, 'Payments', 'payments')", [ada.principal.orgId]);
    await t.ctx.db.query("insert into team_members (org_id, team_id, user_id) values ($1, 'team-1', $2)", [ada.principal.orgId, cy.principal.userId]);
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ('g-team', $1, $2, 'author', 'team', 'team-1')", [ada.principal.orgId, wsId]);
    expect(await pushCatalog(t.ctx, ada.principal.orgId)).toMatchObject({ status: 'pushed' });
    const row = entities().find((e) => e.blueprint === `${PREFIX}workspace` && e.key === `${org}/${ws.slug}`)!;
    const emails = ['ada@example.com', 'bob@example.com', 'cy@example.com'];
    expect(row.fields['members']).toEqual(emails);
    expect(row.fields).toMatchObject({ documents: 1, items: 1, records: 0, files: 0, conversations: 0 });
    expect(Number(row.fields['storage_bytes'])).toBeGreaterThan(0);
    expect(typeof row.fields['changed_at']).toBe('string');
    expect(entities().find((e) => e.blueprint === `${PREFIX}team`)).toMatchObject({ key: `${org}/team/payments`, fields: { members: ['cy@example.com'], size: 1 } });
    // A personal workspace is listed with its owner as its one member, and nothing of what it holds.
    const personal = entities().find((e) => e.blueprint === `${PREFIX}workspace` && e.fields['kind'] === 'personal')!;
    expect(personal.fields['documents']).toBeUndefined();
  });

  test('without the members setting, no row names who belongs', async () => {
    const { t, ada, entities } = await seeded();
    expect(await pushCatalog(t.ctx, ada.principal.orgId)).toMatchObject({ status: 'pushed' });
    expect(entities().some((e) => e.fields['members'] !== undefined)).toBe(false);
  });

  test('every run has a row: one that worked a team item names its order and the items, one that did not names neither', async () => {
    const { t, ada, bot, org, entities } = await seeded();
    await claim(t.ctx, { ...bot, run: 'run-aaaa1111' }, 'PLAN-1', undefined, 'c1', { name: 'Warm the price cache', words: 'Warm the price cache.' });
    await t.ctx.db.query(`insert into runs (org_id, id, user_id, started_at, last_at, handout, seat, ended, ended_at) values ($1, 'run-bbbb2222', $2, now(), now(), '{"name": "Plan my week", "words": "Plan my week.", "by": "x", "at": "2026-01-01T00:00:00Z"}', '{"machine": "laptop-1", "app": "claude"}', 'exited', now())`, [ada.principal.orgId, ada.principal.userId]);
    expect(await pushCatalog(t.ctx, ada.principal.orgId)).toMatchObject({ status: 'pushed' });
    const run = (id: string) => entities().find((e) => e.blueprint === `${PREFIX}run` && e.key === `${org}/run/${id}`)!;
    expect(run('run-aaaa1111')).toMatchObject({ title: 'Warm the price cache', fields: { person: 'ada@example.com', agent: 'vantage', handed: 'Warm the price cache', state: 'live' }, relations: { items: [`${PREFIX}item:${org}/PLAN-1`] } });
    const quiet = run('run-bbbb2222');
    expect(quiet.title).not.toContain('Plan my week');
    expect(quiet.fields).toMatchObject({ machine: 'laptop-1', app: 'claude', state: 'ended', ended: 'exited' });
    expect(quiet.fields['handed']).toBeUndefined();
  });

  test('a token is named by its name and owner, never its value', async () => {
    const { t, ada, org, entities } = await seeded();
    expect(await pushCatalog(t.ctx, ada.principal.orgId)).toMatchObject({ status: 'pushed' });
    const tokens = entities().filter((e) => e.blueprint === `${PREFIX}token`);
    expect(tokens.length).toBeGreaterThan(0);
    const hashes = (await t.ctx.db.query<{ hash: string }>('select hash from tokens')).map((r) => r.hash);
    const sent = JSON.stringify(tokens);
    expect(hashes.some((h) => sent.includes(h))).toBe(false);
    expect(tokens.every((e) => e.key.startsWith(`${org}/token/`) && typeof e.fields['kind'] === 'string')).toBe(true);
  });

  test('with the estate\'s kind for people, each kind that names a person offers a link to it beside the field its rule matches', () => {
    const kinds = new Map(offeredKinds('person').map((b) => [b.id, b]));
    expect(kinds.get(`${PREFIX}workspace`)!.relations['members']).toMatchObject({ target: 'person', many: true });
    for (const id of ['run', 'token', 'listener', 'saved_query', 'guest_link', 'agent']) expect(kinds.get(`${PREFIX}${id}`)!.relations['owner']).toMatchObject({ target: 'person', many: false });
    expect(offeredKinds().find((b) => b.id === `${PREFIX}workspace`)!.relations['members']).toBeUndefined();
  });
});
