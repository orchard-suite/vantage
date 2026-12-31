/** Page templates (VAN-3046): what a page made from one owes it, and whose pages a space's own template reaches. */
import { describe, expect, test } from 'bun:test';
import { SHIPPED_TEMPLATES } from '@vantage/model';
import { templateSections } from '@vantage/render';
import { world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { docYaml } from '../web/create-model.ts';
import type { OfferedTemplate } from './page-templates.ts';

const TREE = `source: hub
scopes:
  - { id: acme, name: Acme, kind: organization }
  - { id: store, name: Store, kind: department, parent: acme }
  - { id: checkout, name: Checkout, kind: team, parent: store }
  - { id: depot, name: Depot, kind: department, parent: acme }
workspaces:
  store: store
  checkout: checkout
  depot: depot
`;
const RELEASE = `title: Release note
template:
  line: Tell people what changed in a release
  audience: Everyone who uses the shop
  optional: [faults]
views:
  - id: page
    kind: doc
    title: Release note
    text: |
      ## What changed {#changed}

      One line for each change.

      ## Known faults {#faults}

      What does not work yet.
`;
const page = (template: string, text: string): string => `title: Page\nviews:\n  - id: page\n    kind: doc\n    title: Page\n    template: ${template}\n    text: |\n${text.split('\n').map((l) => `      ${l}`).join('\n')}\n`;

const estate = world(async (t) => {
  const ada = (await t.bearer('ada', { admin: true })).headers;
  const a = await agent(t, ada);
  for (const name of ['Store', 'Checkout', 'Depot']) await a.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name } });
  await a.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
  return { ada };
});

describe('page templates', () => {
  test('a page made from each shipped template saves with nothing missing, and one that lacks a section is told its name', async () => {
    const t = await estate();
    const a = await agent(t, t.made.ada);
    for (const [ref, shipped] of Object.entries(SHIPPED_TEMPLATES)) {
      expect(templateSections(shipped).length).toBeGreaterThan(3);
      expect([ref, await a.call('vantage_write', { writes: [{ address: `store/${ref}`, text: docYaml('page', shipped.title, '', { ref, text: shipped.text }) }] })]).toEqual([ref, expect.not.stringContaining('Warning')]);
    }
    const lacking = await a.call('vantage_write', { writes: [{ address: 'store/late', text: page('runbook', SHIPPED_TEMPLATES['runbook']!.text.replace(/## Undo it[\s\S]*?(?=## )/, '').replace('## Fix it {#fix-it}', '## Put it right {#fix-it}')) }] });
    expect(lacking).toContain('saved');
    expect(lacking).toContain('lacks a section it requires: Undo it (#undo)');
    expect(await a.call('vantage_write', { writes: [{ address: 'store/odd', text: page('runbok', '## A') }] })).toContain('no template of that name reaches this space');
  });

  test("a space's template reaches its scope and what sits under it, never beside it, and a pinned page keeps its edition", async () => {
    const t = await estate();
    const a = await agent(t, t.made.ada);
    const offered = async (space: string): Promise<string[]> => ((await t.json(`/api/v1/workspaces/${space}/page-templates`, { headers: t.made.ada })).body['templates'] as OfferedTemplate[]).map((x) => x.ref).filter((r) => r.includes('/'));
    expect(await a.call('vantage_write', { writes: [{ address: 'store/release-note', text: RELEASE }] })).toContain('saved');
    expect(await offered('store')).toEqual([]);
    expect(await a.call('vantage_tool', { tool: 'vantage_styles', arguments: { address: 'store/release-note', publish: 'First' } })).toContain('published store/release-note@1');
    expect([await offered('store'), await offered('checkout'), await offered('depot')]).toEqual([['store/release-note'], ['store/release-note'], []]);
    expect(await a.call('vantage_read', { addresses: ['page-templates/store/release-note'] })).toContain('One line for each change.');
    await a.call('vantage_patch', { edits: [{ address: 'store/release-note', old: '      ## Known faults {#faults}', new: '      ## Who to thank {#thanks}\n\n      Names.\n\n      ## Known faults {#faults}' }] });
    const id = String((await t.ctx.db.query<{ id: string }>("select id from documents where slug = 'release-note'"))[0]!.id);
    expect((await t.json(`/api/v1/documents/${id}/template`, { method: 'POST', headers: t.made.ada, body: JSON.stringify({ note: 'Thanks' }) })).body['template']).toMatchObject({ edition: 2, mayPublish: true, reach: 'every space of Store' });
    const write = (space: string, slug: string, ref: string) => a.call('vantage_write', { writes: [{ address: `${space}/${slug}`, text: page(ref, '## What changed {#changed}\n\nPrices.') }] });
    expect(await write('checkout', 'newest', 'store/release-note')).toContain('Who to thank (#thanks)');
    expect(await write('checkout', 'pinned', 'store/release-note@1')).not.toContain('Warning');
    expect(await write('depot', 'beside', 'store/release-note')).toContain('no template of that name reaches this space');
  });

  test("a folder's template gives its pages their fields, and a person's field names their role and manager", async () => {
    const t = await estate();
    const { ada } = t.made;
    const a = await agent(t, ada);
    const [bea, cy] = [await t.bearer('bea'), await t.bearer('cy')];
    const me = async (headers: Record<string, string>): Promise<string> => String((await t.json('/api/v1/me', { headers })).body['userId'] ?? (await t.json('/api/v1/me', { headers })).body['id']);
    const [beaId, cyId] = [await me(bea.headers), await me(cy.headers)];
    await t.ctx.db.query('insert into person_roles (org_id, user_id, role) select org_id, id, $2 from users where id = $1', [beaId, 'Shop engineer']);
    await t.ctx.db.query('insert into person_managers (org_id, user_id, manager_id) select org_id, id, $2 from users where id = $1', [beaId, cyId]);
    const email = (await t.ctx.db.query<{ email: string }>('select email from users where id = $1', [beaId]))[0]!.email;
    const api = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: Record<string, any> }> => t.json(`/api/v1${path}`, { method, headers: ada, ...(body ? { body: JSON.stringify(body) } : {}) }) as never;
    const top = (await api('POST', '/workspaces/store/folders', { name: 'Meetings' })).body['id'] as string;
    const inner = (await api('POST', '/workspaces/store/folders', { name: 'Weekly', parent: top })).body['id'] as string;
    expect((await api('PATCH', `/workspaces/store/folders/${top}`, { template: 'store/nothing' })).status).toBe(400);
    expect((await api('PATCH', `/workspaces/store/folders/${top}`, { template: 'meeting-notes' })).status).toBe(200);
    await a.call('vantage_write', { writes: [{ address: 'store/standup', text: docYaml('page', 'Standup', '## Said\n\nPrices went up.') }] });
    const id = (await t.ctx.db.query<{ id: string }>("select id from documents where slug = 'standup'"))[0]!.id;
    await t.ctx.db.query('update documents set folder_id = $2 where id = $1', [id, inner]);
    const facts = async () => (await api('GET', '/pages/fields?document=store/standup')).body;
    expect((await facts())['pages'][0].fields.map((f: { id: string }) => f.id)).toEqual(['date', 'attendees', 'series']);
    expect((await api('PATCH', '/pages/fields', { document: 'store/standup', fields: { date: 'Tuesday' } })).status).toBe(400);
    const set = await api('PATCH', '/pages/fields', { document: 'store/standup', fields: { date: '2026-03-04', attendees: [email, 'guest@example.com'] } });
    expect(set.body['pages'][0].fields[0].values).toEqual([{ text: '2026-03-04' }]);
    expect(set.body['pages'][0].fields[1].values).toEqual([expect.objectContaining({ person: true, role: 'Shop engineer', manager: expect.objectContaining({ url: expect.any(String) }) }), { text: 'guest@example.com' }]);
    // A wrong value in the text saves and says so.
    expect(await a.call('vantage_patch', { edits: [{ address: 'store/standup', op: 'set', path: `views.${set.body['pages'][0].view}.fields.date`, value: 'soon' }] })).toContain('YYYY-MM-DD');
    expect(await a.call('vantage_read', { addresses: ['store/standup'] })).toContain('attendees');
  });

  test('an archived page and one for agents leave the tree and still read, a ring of replacements is refused, and housekeeping never moves when a page was updated', async () => {
    const t = await estate();
    const { ada } = t.made;
    const a = await agent(t, ada);
    const api = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: Record<string, any> }> => t.json(`/api/v1${path}`, { method, headers: ada, ...(body ? { body: JSON.stringify(body) } : {}) }) as never;
    for (const slug of ['old', 'new', 'rules']) await a.call('vantage_write', { writes: [{ address: `store/${slug}`, text: docYaml('page', slug, '## Said\n\nTurbines.') }] });
    const first = (await api('GET', '/pages/fields?document=store/old')).body['pages'][0].updated.at;
    await t.ctx.db.query("update page_updates set at = at - interval '3 days'");
    const replaced = await api('PATCH', '/pages/fields', { document: 'store/old', replacedBy: 'store/new' });
    expect(replaced.body).toMatchObject({ archived: true, replacedBy: { address: 'store/new', title: 'new' } });
    // Archiving says nothing new on the page itself, so its day stays.
    expect(new Date(replaced.body['pages'][0].updated.at).getTime()).toBeLessThan(new Date(first).getTime());
    expect((await api('PATCH', '/pages/fields', { document: 'store/new', replacedBy: 'store/old' })).status).toBe(400);
    await api('PATCH', '/pages/fields', { document: 'store/rules', agents: true });
    const tree = (await api('GET', '/workspaces/store/tree')).body;
    const slugs = (rows: { slug?: string }[]): string[] => rows.flatMap((r) => r.slug ?? []);
    expect([slugs(tree['nodes']), slugs(tree['archived']), slugs(tree['agents'])]).toEqual([['new'], ['old'], ['rules']]);
    expect(await a.call('vantage_read', { addresses: ['store/rules'] })).toContain('Turbines.');
    const found = await a.call('vantage_find', { query: 'turbines', in: 'store' });
    expect(found).toContain('archived, replaced by store/new');
    expect(found).toContain('for agents only');
    const back = await api('PATCH', '/pages/fields', { document: 'store/old', archived: false });
    expect(back.body).toMatchObject({ archived: false, replacedBy: null });
  });
});
