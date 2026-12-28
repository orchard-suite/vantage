/** Vantage offers what it holds to the catalog under its own prefix, and what waits on its stewards as approvals (VAN-3021). */
import { describe, expect, test } from 'bun:test';
import { world, type FakeCall } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { findItem } from '../tracking/access.ts';
import { link, put } from '../tracking/write.ts';
import { grantStanding } from '../tracking/standing-write.ts';
import { shippedCovered } from '../guide/coverage.ts';
import { shippedFeatures } from '../guide/shipped.ts';
import { BLUEPRINTS, PREFIX, offered as offeredKinds, personBlueprint } from './kinds.ts';
import { claim } from '../tracking/work.ts';
import { askWholePush, pushCatalog } from './push.ts';
import type { Db } from '../db/db.ts';
import { decideApproval } from './approvals.ts';
import { writeEdition } from '../standards/repo.ts';
import { EMPTY_BODY } from '../standards/model.ts';

/** A roadmap item's cost seen in use, as ORC-0072 asks of work filed from use. */
const SEEN = '## Seen in use\n\nA buyer waited on the prices.\n';

const KINDS = [
  'title: Shop plan\nkind: { prefix: PLAN, name: Shop plan, base: roadmap-item }\nviews: []\n',
  'title: Shop proposals\nkind: { prefix: PROP, name: Shop proposals, base: proposal }\nviews: []\n',
];
const DOC = 'title: Checkout\nnodes:\n  - { name: Shop API, type: api }\nviews: []\n';
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;
const PROPOSAL = 'Move the cache work.\n\n```proposal\nreason: It slipped.\nevidence: [PLAN-1#history]\nchanges:\n  - { id: c1, do: label, item: PLAN-1, label: priority, to: high }\n```\n';

/** A catalog's ingest that takes every call and answers a run's id, refusing one entity once told to, and taking sightings once told to. */
function catalog() {
  const calls: FakeCall[] = [];
  let reject: string | undefined;
  let sightings = false;
  const fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: typeof init?.body === 'string' ? init.body : undefined });
      const json = url.endsWith('/v1/ingest/runs') ? { id: 'run-1', ...(sightings ? { sightings: true } : {}) } : url.endsWith('/entities') && reject ? { rejected: [{ blueprint: `${PREFIX}item`, key: reject, reason: 'no' }] } : {};
      return new Response(JSON.stringify(json), { status: url.endsWith('/v1/ingest/runs') ? 201 : 200, headers: { 'content-type': 'application/json' } });
    },
    { preconnect: () => undefined },
  );
  return { fetch, calls, reject: (key: string | undefined) => (reject = key), sight: (on: boolean) => (sightings = on) };
}

const PUSH = { url: 'https://catalog.example.com/', token: 'catalog-token', approvals: { blueprint: 'it_approval', person: 'person:{email}', delegate: 'vantage' }, people: { blueprint: 'person' } };

const shop = world(async (t) => {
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
  await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Cache the prices', body: SEEN, owner: 'me' }, 'r1');
  await link(t.ctx, ada.principal, 'PLAN-1', { rel: 'box', target: `${ws.slug}/checkout#shop-api` }, 'l1');
  return { ada, bot, ws, wsId };
});

async function seeded(push: Record<string, unknown> | null = PUSH) {
  const net = catalog();
  const t = await shop({ env: push ? { CATALOG_PUSH: JSON.stringify(push) } : {}, fetch: net.fetch });
  const { ada, bot, ws } = t.made;
  const org = (await t.ctx.db.query<{ slug: string }>('select slug from orgs where id = $1', [ada.principal.orgId]))[0]!.slug;
  const sent = (path: string) => net.calls.filter((c) => c.url.endsWith(path)).map((c) => JSON.parse(c.body ?? '{}') as Record<string, unknown>);
  const entities = () => sent('/entities').flatMap((b) => b['entities'] as { blueprint: string; key: string; title: string; fields: Record<string, unknown>; relations: Record<string, unknown> }[]);
  const queued = async () => Number((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from jobs where kind = 'catalog' and state = 'queued'"))[0]!.n);
  return { t, ada, bot, ws, wsId: t.made.wsId, org, net, sent, entities, queued };
}

describe('the catalog push', () => {
  test('offers every kind under the vantage prefix and section, then pushes a snapshot under the organization with links between its things', async () => {
    const { t, ada, ws, org, net, sent, entities } = await seeded();
    // A restricted area is hidden by design, so it stays out; a standard's scope may hold a colon.
    await t.ctx.db.query("insert into workspaces (id, org_id, kind, name, slug, owner_user_id, area_of, area_name) select 'area-1', org_id, 'area', 'Ada (restricted)', 'ada-restricted', owner_user_id, id, 'Restricted' from workspaces where org_id = $1 and kind = 'personal' limit 1", [ada.principal.orgId]);
    const edition = (scope: string, builds_on: { scope: string; version: number }[]) => ({ scope, version: 1, state: 'published' as const, hash: scope, body: EMPTY_BODY, manifest: { scope, name: scope, kind: 'team', builds_on }, changes: [], problems: [], by: 'ada@example.com' });
    await writeEdition(t.ctx.db, ada.principal.orgId, edition('organization:acme', []));
    await writeEdition(t.ctx.db, ada.principal.orgId, edition('team:payments', [{ scope: 'organization:acme', version: 1 }]));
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
    expect(one('item', `${org}/PLAN-1`)).toMatchObject({ title: 'PLAN-1 Cache the prices', fields: { state: 'planned', scope: 'payments', owner: 'ada@example.com', stage: 'backlog' }, relations: { kind: `${PREFIX}kind:${plan.key}`, boxes: [`${PREFIX}document:${org}/${ws.slug}/checkout`] } });
    expect(typeof one('item', `${org}/PLAN-1`)!.fields['since_at']).toBe('string');
    expect(one('delegation', `${org}/delegation/1`)).toMatchObject({ fields: { scope: 'payments', agent: 'vantage', granted_by: 'ada@example.com', policy: ['file'], state: 'in force' } });
    // Each person's load goes on a person of its own, related to the estate's people by email (VAN-3088).
    expect(one('person', `${org}/ada@example.com`)).toMatchObject({ fields: { email: 'ada@example.com', open: 1, mirrored: 0, per_week: 0, over: false }, relations: {} });
    expect(one('person', `${org}/ada@example.com`)!.fields['weeks_of_work']).toBeUndefined();
    const person = (sent('/v1/ingest/blueprints')[0]!['blueprints'] as { id: string; relations: Record<string, { target: string }> }[]).find((b) => b.id === `${PREFIX}person`)!;
    expect(person.relations['person']!.target).toBe('person');
    // A kind's own document is the kind, not a document.
    expect(all.some((e) => e.blueprint === `${PREFIX}document` && e.title === 'Shop plan')).toBe(false);
    expect(all.some((e) => e.key === `${org}/ada-restricted`)).toBe(false);
    // Without the members setting, no row names who belongs.
    expect(all.some((e) => e.fields['members'] !== undefined)).toBe(false);
    // A link names its target as an id, and every link reads, at its first colon, as the kind its relation targets.
    expect(one('standard', `${org}/standard/team:payments@1`)!.relations).toEqual({ builds_on: [`${PREFIX}standard:${org}/standard/organization:acme@1`] });
    const targets = new Map([...BLUEPRINTS, personBlueprint('person')].map((b) => [b.id, b.relations]));
    for (const e of all)
      for (const [name, v] of Object.entries(e.relations))
        for (const x of v === null ? [] : Array.isArray(v) ? v : [v]) expect(String(x).slice(0, String(x).indexOf(':'))).toBe(targets.get(e.blueprint)![name]!.target);
    // A token is named by its name and owner, never its value.
    const tokens = all.filter((e) => e.blueprint === `${PREFIX}token`);
    expect(tokens.length).toBeGreaterThan(0);
    const hashes = (await t.ctx.db.query<{ hash: string }>('select hash from tokens')).map((r) => r.hash);
    expect(hashes.some((h) => JSON.stringify(tokens).includes(h))).toBe(false);
  });

  test('a goal goes as a goal with its progress, never as an item, and names the catalog things it is about (VAN-3160)', async () => {
    const { t, ada, wsId, org, entities } = await seeded();
    const a = ada.principal;
    expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Shop goals\nkind: { prefix: GOAL, name: Shop goals, base: goal }\nviews: []\n' }) })).status).toBe(201);
    await t.ctx.db.query("insert into sources (id, org_id, name, connector, slug, workspace_id, client_id, approval) values ('src-cat', $1, 'Catalog', 'orrery', 'catalog', $2, 'c1', 'approved')", [a.orgId, wsId]);
    const goal = await put(t.ctx, a, { kind: 'GOAL', title: 'Faster checkout', labels: { year: 2027, baseline: 10, target: 2, unit: 's' } }, 'g1');
    const under = await put(t.ctx, a, { kind: 'GOAL', title: 'Cache the cart', labels: { year: 2027 } }, 'g2');
    await link(t.ctx, a, under.key, { rel: 'part-of', target: goal.key }, 'g3');
    await link(t.ctx, a, goal.key, { rel: 'about', target: 'catalog:sw_service:github/acme/shop' }, 'g4');
    // Only a connector of the item's own space that reads the catalog names a thing.
    expect(await link(t.ctx, a, goal.key, { rel: 'about', target: 'nowhere:sw_service:x' }, 'g5').then(() => 'linked', (e: unknown) => (e as HttpError).message)).toContain('nowhere');
    await link(t.ctx, a, 'PLAN-1', { rel: 'toward', target: goal.key }, 'g6');
    await pushCatalog(t.ctx, a.orgId);
    const all = entities();
    expect(all.some((e) => e.blueprint === `${PREFIX}item` && e.key === `${org}/${goal.key}`)).toBe(false);
    const pushed = all.find((e) => e.blueprint === `${PREFIX}goal` && e.key === `${org}/${goal.key}`)!;
    expect(pushed).toMatchObject({ fields: { start: '2027-01-01', end: '2027-12-31', baseline: 10, target: 2, unit: 's', measure: 'manual', about: ['sw_service:github/acme/shop'] } });
    expect(all.find((e) => e.key === `${org}/${under.key}`)).toMatchObject({ blueprint: `${PREFIX}goal`, relations: { parents: [`${PREFIX}goal:${org}/${goal.key}`] } });
    expect(all.find((e) => e.key === `${org}/PLAN-1`)!.relations['goals']).toEqual([`${PREFIX}goal:${org}/${goal.key}`]);
  });

  test('the conflict kind offers every state a conflict can hold, so the catalog takes a settled or dismissed one', async () => {
    const { t } = await seeded();
    const check = (await t.ctx.db.query<{ def: string }>("select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'standard_conflicts_state_check'"))[0]!.def;
    const states = [...check.matchAll(/'([a-z]+)'/g)].map((m) => m[1]!);
    const offered = BLUEPRINTS.find((b) => b.id === `${PREFIX}conflict`)!.fields['state']!.values;
    expect([...(offered ?? [])].sort()).toEqual([...states].sort());
  });

  test('a change queues one push for the organization, and a push with nothing marked sends nothing and reads no item, document, or record', async () => {
    const { t, ada, org, net, sent, queued } = await seeded();
    await t.ctx.db.query("delete from jobs where kind = 'catalog'");
    await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Warm the cache' }, 'r2');
    await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Read through the cache' }, 'r3');
    expect(await queued()).toBe(1);
    expect((await pushCatalog(t.ctx, ada.principal.orgId)).status).toBe('pushed');
    const after = net.calls.length;
    const statements: string[] = [];
    const spy = (db: Db): Db => new Proxy(db, { get: (d, k) => (k === 'query' ? (text: string, params?: readonly unknown[]) => (statements.push(text), d.query(text, params)) : Reflect.get(d, k)) });
    expect(await pushCatalog({ ...t.ctx, db: spy(t.ctx.db), dbRead: spy(t.ctx.dbRead) }, ada.principal.orgId)).toMatchObject({ status: 'unchanged' });
    expect(net.calls.length).toBe(after);
    expect(statements.filter((q) => /\b(items|item_rows|documents|decisions)\b/.test(q))).toEqual([]);
    // An entity the catalog refused is not kept as sent, so the next whole push sends it again.
    const empty = await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Empty the cache' }, 'r4');
    net.reject(`${org}/${empty.key}`);
    await pushCatalog(t.ctx, ada.principal.orgId);
    net.reject(undefined);
    expect((await pushCatalog(t.ctx, ada.principal.orgId)).status).toBe('unchanged');
    net.calls.length = 0;
    await askWholePush(t.ctx.db, [ada.principal.orgId]);
    expect((await pushCatalog(t.ctx, ada.principal.orgId)).status).toBe('pushed');
    expect(sent('/v1/ingest/runs')[0]).toMatchObject({ mode: 'snapshot' });
    expect(sent('/entities').flatMap((b) => b['entities'] as { key: string }[]).some((e) => e.key === `${org}/${empty.key}`)).toBe(true);
  });

  test('a change sends only what it moved, within half a minute, and leaves the cache as a whole build would', async () => {
    const { t, ada, bot, org, net, sent, entities } = await seeded();
    const a = ada.principal;
    await pushCatalog(t.ctx, a.orgId);
    await t.ctx.db.query("delete from jobs where kind = 'catalog'");
    net.calls.length = 0;
    await put(t.ctx, a, { item: 'PLAN-1', title: 'Cache every price' }, 'e1');
    const soon = (await t.ctx.db.query<{ soon: boolean }>("select bool_and(run_at <= now() + interval '31 seconds') as soon from jobs where kind = 'catalog' and state = 'queued'"))[0]!.soon;
    expect(soon).toBe(true);
    await pushCatalog(t.ctx, a.orgId);
    expect(sent('/v1/ingest/runs')[0]).toMatchObject({ mode: 'incremental' });
    expect(sent('/v1/ingest/blueprints')).toEqual([]);
    expect(entities().find((e) => e.key === `${org}/PLAN-1` && e.blueprint === `${PREFIX}item`)).toMatchObject({ title: 'PLAN-1 Cache every price' });
    expect(entities().some((e) => e.blueprint === `${PREFIX}document`)).toBe(false);
    // New items, one moved under another and that one under PLAN-1 (so its epic moves), a run that works it, and a document's new name: each reaches what it moves.
    await put(t.ctx, a, { kind: 'PLAN', title: 'Warm the cache' }, 'e2');
    // One with nobody to move it counts on its space at once (ORC-4026 point 2).
    await put(t.ctx, a, { kind: 'PLAN', title: 'Warm the cart', owner: null }, 'e4');
    const under = (child: string, parent: string) => t.ctx.db.query('update item_rows set parent_id = (select id from item_rows where key = $2) where key = $1', [child, parent]);
    await under('PLAN-3', 'PLAN-2');
    await pushCatalog(t.ctx, a.orgId);
    await under('PLAN-2', 'PLAN-1');
    await claim(t.ctx, { ...bot, run: 'run-cccc3333' }, 'PLAN-1', undefined, 'e3', { name: 'Cache every price', words: 'Cache every price.' });
    await t.ctx.db.query("update documents set name = 'Checkout flow' where slug = 'checkout'");
    await pushCatalog(t.ctx, a.orgId);
    // What a space holds (its counts, bytes, and last change) is counted again each hour, never on a change.
    const held = "array['documents', 'diagrams', 'pages', 'records', 'items', 'files', 'storage_bytes', 'conversations', 'changed_at']";
    const kept = async () => (await t.ctx.db.query<{ at: string }>(`select blueprint || ' ' || key || ' ' || case when section = 'workspaces' then md5(jsonb_set(entity, '{fields}', (entity -> 'fields') - ${held})::text) else digest end as at from catalog_entities where org_id = $1 order by 1`, [a.orgId])).map((r) => r.at);
    const before = await kept();
    expect(before.some((x) => x.startsWith(`${PREFIX}run ${org}/run/run-cccc3333 `))).toBe(true);
    expect((await t.ctx.db.query<{ n: number }>("select (entity -> 'fields' ->> 'no_mover')::int as n from catalog_entities where section = 'workspaces' and key = $1", [`${org}/shop`]))[0]!.n).toBeGreaterThan(0);
    // A whole build finds nothing the pushes missed, and what did not change goes as a sighting by its digest.
    net.calls.length = 0;
    net.sight(true);
    await askWholePush(t.ctx.db, [a.orgId]);
    await pushCatalog(t.ctx, a.orgId);
    expect(await kept()).toEqual(before);
    const sightings = sent('/entities').flatMap((b) => b['entities'] as Record<string, unknown>[]);
    expect(sightings.length).toBe(before.length);
    expect(sightings.filter((e) => Object.keys(e).sort().join() !== 'blueprint,digest,key').map((e) => e['blueprint'])).toEqual([`${PREFIX}workspace`]);
  });

  test('with no push set, a change queues nothing and a push sends nothing', async () => {
    const { t, ada, net, queued } = await seeded(null);
    await t.ctx.db.query("delete from jobs where kind = 'catalog'");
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
    // The catalog keys people by their address in lower case, whatever case the sign-in gave.
    await t.ctx.db.query("update users set email = 'Ada@Example.com' where email = 'ada@example.com'");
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
    expect((await findItem(t.ctx, ada.principal, 'PLAN-1')).item.labels['priority']).toBe('high');
    net.calls.length = 0;
    await pushCatalog(t.ctx, ada.principal.orgId);
    expect(entities().some((e) => e.blueprint === 'it_approval')).toBe(false);
    // Over HTTP, a key of another organization or kind is refused.
    const r = await t.json('/api/v1/approvals/decide', { method: 'POST', headers: ada.headers, body: JSON.stringify({ key: 'orrery/run/7', decision: 'approve' }) });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toContain('not an approval of this organization');
  });

});

describe('what the hub holds around its spaces (ORC-1001)', () => {
  const MEMBERS = { ...PUSH, people: { blueprint: 'person', members: true } };

  test('a team space carries its counts, and its members only once the push says the catalog keeps spaces to them', async () => {
    const { t, ada, ws, wsId, org, entities } = await seeded(MEMBERS);
    const bob = await t.bearer('bob');
    const cy = await t.bearer('cy');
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

  test('a guide page names its features by the keys the catalog holds them under, so none is left pointing at nothing', async () => {
    const { t, ada, org, entities } = await seeded({ ...PUSH, features: {} });
    expect(await pushCatalog(t.ctx, ada.principal.orgId)).toMatchObject({ status: 'pushed' });
    const page = entities().find((e) => e.blueprint === `${PREFIX}guide_page` && e.key === `${org}/guide/help/plans`)!;
    const { service } = shippedFeatures();
    expect(page.relations['features']).toContain(`sw_feature:${service}/plans`);
    expect(String(page.fields['url'])).toEndWith('/guide/plans');
    // Work names the feature by the same key, so work that shipped marks the page that explains it.
    expect(shippedCovered().find((f) => f.id === 'plans')!.key).toBe(`${service}/plans`);
  });

  test('with the estate\'s kinds for people and for features, each kind offers a link to them beside the field or label its rule matches', () => {
    const kinds = new Map(offeredKinds('person').map((b) => [b.id, b]));
    expect(kinds.get(`${PREFIX}workspace`)!.relations['members']).toMatchObject({ target: 'person', many: true });
    for (const id of ['run', 'token', 'listener', 'saved_query', 'guest_link', 'agent']) expect(kinds.get(`${PREFIX}${id}`)!.relations['owner']).toMatchObject({ target: 'person', many: false });
    expect(offeredKinds().find((b) => b.id === `${PREFIX}workspace`)!.relations['members']).toBeUndefined();
    // With the estate's kinds for features and domains, an item links the ones its labels name, so the catalog counts a feature's open work (VAN-3211).
    const item = offeredKinds(undefined, { feature: 'sw_feature', domain: 'sw_domain' }).find((b) => b.id === `${PREFIX}item`)!;
    expect(item.relations['features']).toMatchObject({ target: 'sw_feature', many: true });
    expect(item.relations['domains']).toMatchObject({ target: 'sw_domain', many: true });
    expect(offeredKinds().find((b) => b.id === `${PREFIX}item`)!.relations['features']).toBeUndefined();
  });
});
