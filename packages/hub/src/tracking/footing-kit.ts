/** The worlds the footing tests share (VAN-3111): a registry, a document with a box, and AUTH-2 approved under AUTH-1. */
import { expect } from 'bun:test';
import { citingPage, citingYaml, grant, RECORD, workspaceOf } from '../decisions/test-kit.ts';
import { updateDecision } from '../decisions/write.ts';
import type { Decision, DecisionPatch } from '../decisions/types.ts';
import type { HttpError } from '../http.ts';
import { world, type TestApp } from '../testing.ts';
import { findItem } from './access.ts';
import { find } from './read.ts';
import { link, move, put } from './write.ts';

export const TEAM = 'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work, parts: [TW] }\nviews: []\n';
export const SPINE = 'title: Spine\nviews:\n  - { id: spine, kind: doc, title: The Spine, file: pages/spine.md }\n';

export const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

/** A published edition of a scope's standard, with what it changed. */
export const edition = (t: TestApp, orgId: string, scope: string, version: number, changes: unknown[], body: unknown = {}) =>
  t.ctx.db.query("insert into standard_editions (org_id, scope, version, state, hash, body, manifest, changes) values ($1, $2, $3, 'published', $4, $6::jsonb, '{}', $5::jsonb)", [orgId, scope, version, `sha256:${version}`, JSON.stringify(changes), JSON.stringify(body)]);

/** A body that meets the approval's contract (VAN-0007): its Done when names what done looks like. */
export const SHAPED = '## Done when\n\n- A price shows in a second.\n';

/** Makes a record in the SHOP registry as `headers`' person. */
async function record(t: TestApp, headers: Record<string, string>, extra: Record<string, unknown> = {}): Promise<Decision> {
  const r = await t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers, body: JSON.stringify({ ...RECORD, ...extra }) });
  expect(r.status).toBe(201);
  return r.body['decision'] as Decision;
}

/** A registry with two records, a document whose Shop API box cites the first, and AUTH-2 approved under AUTH-1, resting on both records and the box; with `standards`, a standard of a scope it sits under too. */
const build = (standards: boolean) => async (t: TestApp) => {
  const me = await t.bearer('author');
  const ws = await workspaceOf(t, me.headers);
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/registries`, { method: 'POST', headers: me.headers, body: JSON.stringify({ prefix: 'SHOP', name: 'Shop decisions' }) })).status).toBe(201);
  const one = await record(t, me.headers);
  const two = await record(t, me.headers, { title: 'Prices are cached for a minute' });
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop', yaml: citingYaml(one.ref), pages: { 'pages/guide.md': citingPage(one.ref) } }) })).status).toBe(201);
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: TEAM }) })).status).toBe(201);
  const p = me.principal;
  await put(t.ctx, p, { kind: 'TW', title: 'Prices load fast', owner: 'me', body: 'Done when a price shows in a second.' }, 'p1');
  await put(t.ctx, p, { kind: 'TW', title: 'Cache the prices', owner: 'me', parent: 'AUTH-1', delegate: true, labels: { size: 'small' }, body: SHAPED }, 'p2');
  await link(t.ctx, p, 'AUTH-1', { rel: 'decision', target: one.ref }, 'l1');
  await link(t.ctx, p, 'AUTH-2', { rel: 'decision', target: two.ref }, 'l2');
  await link(t.ctx, p, 'AUTH-2', { rel: 'changes', target: `${ws.slug}/shop#shop-api` }, 'l3');
  if (standards) await edition(t, p.orgId, 'elsewhere', 1, []);
  await move(t.ctx, p, 'AUTH-2', { to: 'shaping' }, 'm1');
  expect((await move(t.ctx, p, 'AUTH-2', { to: 'ready' }, 'm2')).line).toContain('shaping → ready');
  return { me, ws, one, two };
};

const worlds = { plain: world(build(false)), standards: world(build(true)) };

/** The approved world, each test's own, with what its tests ask of it. */
export async function approved(opts: { standards?: boolean } = {}) {
  const t = await (opts.standards ? worlds.standards : worlds.plain)();
  const { me, ws, one, two } = t.made;
  const p = me.principal;
  const create = (extra: Record<string, unknown> = {}) => record(t, me.headers, extra);
  const stale = async () => (await find(t.ctx, p, { kinds: ['TW'], fact: 'stale' })).rows.map((r) => r.key);
  const item = async (key = 'AUTH-2') => (await findItem(t.ctx, p, key)).item;
  /** A change made as a ruling from a record's page, which marks nothing and lets the work it shakes go stale. */
  const ruled = (ref: string, patch: DecisionPatch) => updateDecision(t.ctx, p, ref, patch, 'author', { ruled: true });
  return { t, me, ws, one, two, p, create, stale, item, ruled };
}

const SUITE = 'title: Suite\nkind: { prefix: SUITE, name: Suite roadmap, base: roadmap-item, parts: [TW] }\nviews: []\n';

/** A suite item in another person's workspace, which the first person only views, and AUTH-3 approved under it. `change` gives the suite item a new body as its own writer. */
export async function elsewhere(s: Awaited<ReturnType<typeof approved>>) {
  const { t } = s;
  const other = await t.bearer('suite-owner');
  const ws = await workspaceOf(t, other.headers);
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: other.headers, body: JSON.stringify({ yaml: SUITE }) })).status).toBe(201);
  await put(t.ctx, other.principal, { kind: 'SUITE', title: 'The shop answers fast', body: 'Done when every page answers in a second.' }, 's1');
  await grant(t, ws.id, s.p.userId, 'viewer');
  await put(t.ctx, s.p, { kind: 'TW', title: 'Answer from a cache', owner: 'me', parent: 'SOWN-1', delegate: true, labels: { size: 'small' }, body: SHAPED }, 'p3');
  await move(t.ctx, s.p, 'AUTH-3', { to: 'shaping' }, 'm3');
  await move(t.ctx, s.p, 'AUTH-3', { to: 'ready' }, 'm4');
  const change = (body: string) => put(t.ctx, other.principal, { item: 'SOWN-1', body }, `s-${body.length}`);
  return { other, ws, change };
}
