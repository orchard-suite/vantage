/** Numbers about a person open by an analytics grant (VAN-3094): to the person, their manager, Platform admins, org readers, and grant holders, in the view, the text, and the tables. */
import { describe, expect, test } from 'bun:test';
import type { ObservedModel } from '@vantage/connectors';
import { world } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { createAgent } from '../auth/agents.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { put, move } from '../tracking/write.ts';
import { claim, finish } from '../tracking/work.ts';
import { write } from '../text/change.ts';
import { readThing } from '../text/things.ts';
import { parseAddress } from '../text/address.ts';
import { managersInModel, replaceManagers } from '../people/managers.ts';
import { countPass } from './count.ts';
import { analyticsOf, lensOf, zoomOf } from './read.ts';
import { analyticsText } from './text.ts';
import { tableOf } from './tables.ts';
import { costModel } from '../web/analytics-cost.ts';

const kind = (prefix: string): string => `title: ${prefix} work\nkind: { prefix: ${prefix}, name: ${prefix} work, base: work-item }\nviews: []\n`;

const payments = world(async (t) => {
  await t.bearer('root', { admin: true });
  const ada = await t.bearer('ada', { admin: false });
  const bob = await t.bearer('bob', { admin: false });
  const carol = await t.bearer('carol', { admin: false });
  const space = async (who: typeof ada, prefix: string): Promise<{ slug: string; id: string }> => {
    const slug = who.principal.subject;
    expect((await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: who.headers, body: JSON.stringify({ yaml: kind(prefix) }) })).status).toBe(201);
    return { slug, id: (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [slug]))[0]!.id };
  };
  const a = await space(ada, 'SW');
  const b = await space(bob, 'BW');
  const org = ada.principal.orgId;
  await replaceScopes(t.ctx.db, org, 'hub', [{ id: 'payments', name: 'Payments', kind: 'team', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
  for (const w of [a, b]) await setWorkspaceScope(t.ctx.db, org, w.id, 'payments');
  // Carol views both workspaces; bob views ada's.
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'viewer'), ('g2', $1, $4, 'user', $3, 'viewer'), ('g3', $1, $2, 'user', $5, 'viewer')", [org, a.id, carol.principal.userId, b.id, bob.principal.userId]);
  // Each owns open work in their own workspace, and an agent of ada's shipped one.
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
  await put(t.ctx, bob.principal, { kind: 'BW', title: 'Read the cache', owner: 'me' }, 'p2');
  const ag = await createAgent(t.ctx.db, { orgId: org, userId: ada.principal.userId, name: 'ada-agent', client: 'claude-code', host: 'laptop-1' });
  const agent: Principal = { ...ada.principal, agent: { id: ag.id, label: 'ada-agent on laptop-1' }, surface: 'mcp', run: 'run-ada' };
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Retire the reports', owner: 'me' }, 'p3');
  await claim(t.ctx, agent, 'ADA-2', undefined, 'c');
  await move(t.ctx, agent, 'ADA-2', { to: 'doing' }, 'd');
  await finish(t.ctx, agent, 'ADA-2', { move: 'done', run: { summary: 'Done.', proof: ['commit abc1234'] } }, 'f');
  await countPass(t.ctx.db);
  return { ada, bob, carol, a, b };
});

async function seeded() {
  const t = await payments();
  const { ada, bob, carol, a, b } = t.made;
  const grants = (p: Principal, text: string) => write(t.ctx, p, [{ address: 'analytics-grants', text }], undefined, { surface: 'mcp' });
  const read = async (p: Principal, zoom: string) => analyticsOf(t.ctx, p, await zoomOf(t.ctx, p, zoom), lensOf(undefined));
  return { t, ada, bob, carol, a, b, grants, read };
}

const owners = (a: Awaited<ReturnType<typeof analyticsOf>>): (string | null)[] => a.load.map((l) => l.email).sort();

describe('the analytics grant', () => {
  test('a viewer sees only their own numbers by person until the owner grants them; the text and the view say why', async () => {
    const { ada, carol, a, grants, read } = await seeded();
    const before = await read(carol.principal, a.slug);
    expect(before.load).toEqual([]);
    expect(before.people).toEqual([]);
    // Work numbers stay with the workspace.
    expect(before.totals.shipped).toBe(1);
    expect(analyticsText(before)).toContain('where you hold an analytics grant');
    // The person sees their own.
    expect(owners(await read(ada.principal, a.slug))).toEqual(['ada@example.com']);
    const r = await grants(ada.principal, `workspaces:\n  ${a.slug}: [carol@example.com]\n`);
    expect(r[0]).toMatchObject({ status: 'saved' });
    const after = await read(carol.principal, a.slug);
    expect(owners(after)).toEqual(['ada@example.com']);
    expect(after.people.map((x) => x.name)).toEqual(['ada@example.com']);
    expect(after.reach.everyone).toBe(true);
    expect(analyticsText(after)).not.toContain('where you hold an analytics grant');
  });

  test('only the owner gives a space grant, and only a steward or one above gives a scope grant and its sharing', async () => {
    const { ada, bob, a, b, grants, t } = await seeded();
    expect((await grants(bob.principal, `workspaces:\n  ${a.slug}: [bob@example.com]\n`))[0]).toMatchObject({ status: 'refused' });
    expect((await grants(bob.principal, `workspaces:\n  ${b.slug}: [nobody@example.com]\n`))[0]!.message).toContain('no person nobody@example.com');
    expect((await grants(bob.principal, 'scopes:\n  payments: { grants: [bob@example.com] }\n'))[0]!.message).toContain('only the steward of payments');
    expect((await grants(ada.principal, 'scopes:\n  payments: { grants: [bob@example.com], share: true }\n'))[0]).toMatchObject({ status: 'saved' });
    const text = (await readThing(t.ctx, bob.principal, parseAddress('analytics-grants'))).text;
    expect(text).toContain('payments:');
    expect(text).toContain('share: true');
  });

  test("a scope grant covers every space the scope owns; a manager sees their report's numbers and no one else's", async () => {
    const { ada, bob, carol, grants, read, t } = await seeded();
    expect(owners(await read(carol.principal, '~'))).toEqual([]);
    await grants(ada.principal, 'scopes:\n  payments: { grants: [carol@example.com] }\n');
    expect(owners(await read(carol.principal, '~'))).toEqual(['ada@example.com', 'bob@example.com']);
    await grants(ada.principal, 'scopes: {}\n');
    // Bob manages ada, as the catalog relates them.
    const model = {
      entities: Object.fromEntries([['p-ada', 'ada@example.com'], ['p-bob', 'bob@example.com']].map(([id, email]) => [id, { key: id, source: 'catalog', id: id!, type: 'person', name: id!, facts: { email: email! }, tags: [], firstObserved: '', observed: '', provenance: {} }])),
      relations: { r1: { key: 'r1', source: 'catalog', from: 'p-ada', to: 'p-bob', label: 'manager', tags: [], firstObserved: '', observed: '', provenance: {} } },
    } as unknown as ObservedModel;
    expect(await replaceManagers(t.ctx.db, ada.principal.orgId, managersInModel(model, { kind: 'person', manager: 'manager' }, ['email']))).toBe(1);
    const bobReads = await read(bob.principal, '~');
    expect(owners(bobReads)).toEqual(['ada@example.com', 'bob@example.com']);
    expect(owners(await read(ada.principal, '~'))).toEqual(['ada@example.com']);
  });

  test('what AI cost opens to who may read numbers about people, and to a person for their own; its rows add up to its total', async () => {
    const { t, ada, bob, carol, a, b, grants } = await seeded();
    const cost = async (p: Principal, zoom: string, part?: string) => (await analyticsOf(t.ctx, p, await zoomOf(t.ctx, p, zoom), lensOf(part))).cost;
    const spent = (id: string, who: Principal, usd: number, space: string | null) =>
      t.ctx.db.query("with r as (insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events) select $1, $2, $3, (select id from agents limit 1), now(), now(), 0 returning org_id, id) insert into run_spend (org_id, run, usage, tokens, usd, spent, kind, workspace_id) select org_id, id, '[]', 1, $4, $4, $5, $6 from r", [who.orgId, id, who.userId, usd, space ? 'building' : 'talking', space]);
    await spent('r1', ada.principal, 10.45, a.id);
    await spent('r2', bob.principal, 20.45, a.id);
    await spent('r3', ada.principal, 7.8, null);
    await spent('r4', bob.principal, 40, b.id);
    for (const zoom of [a.slug, '~']) expect(await cost(carol.principal, zoom)).toBeUndefined();
    await grants(ada.principal, `workspaces:\n  ${a.slug}: [carol@example.com]\n`);
    // Of her two workspaces she reads the one granted, and nobody's talking.
    for (const zoom of [a.slug, '~']) expect(await cost(carol.principal, zoom)).toMatchObject({ building: 30.9, talking: 0, talks: false, people: [{ name: 'bob@example.com' }, { name: 'ada@example.com' }] });
    expect(await cost(ada.principal, '~', 'mine')).toMatchObject({ building: 10.45, talking: 7.8, people: [{ name: 'ada@example.com' }] });
    const root = await t.bearer('root', { admin: true });
    const all = costModel((await cost(root.principal, 'estate'))!, { one: false, mine: false });
    expect([all.big, all.line]).toEqual(['$79', '$71 was building and $8 was talking. The week before: $0.']);
    expect(all.bars.map((x) => x.rows.map((r) => r.total))).toEqual([['$61', '$18'], ['$40', '$31', '$8']]);
  });

  test('a row of the tables names its person only when the scope shares and the reader may see them', async () => {
    const { ada, carol, a, grants, t } = await seeded();
    const people = async (p: Principal): Promise<unknown[]> => (await tableOf(t.ctx, p, 'vantage_runs_weekly', { zoom: a.slug })).rows.map((r) => r[3]);
    await grants(ada.principal, `workspaces:\n  ${a.slug}: [carol@example.com]\n`);
    expect(await people(carol.principal)).toEqual([null]);
    expect(await people(ada.principal)).toEqual([null]);
    await grants(ada.principal, `workspaces:\n  ${a.slug}: [carol@example.com]\nscopes:\n  payments: { share: true }\n`);
    expect(await people(carol.principal)).toEqual(['ada@example.com']);
    // Without the grant, the scope's sharing is not enough.
    await grants(ada.principal, 'scopes:\n  payments: { share: true }\n');
    expect(await people(carol.principal)).toEqual([null]);
  });
});
