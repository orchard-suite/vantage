/** Who may delete a diagram: the space's rule, the same for a person, an id, and an agent, and a delete takes its dependents with it. */
import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SAMPLE_YAML, pageModel, world } from '../testing.ts';

type Headers = Record<string, string>;

/** Ada's team space, with Grace and another author, a viewer, and a Platform admin. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const grace = await t.bearer('grace');
  const author = await t.bearer('author');
  const viewer = await t.bearer('viewer');
  const admin = await t.bearer('admin', { admin: true });
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Platform' }) })).body as { slug: string };
  for (const [who, role] of [[grace, 'author'], [author, 'author'], [viewer, 'viewer']] as const) {
    await t.json(`/api/v1/workspaces/${ws.slug}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role, subjectKind: 'user', subjectId: who.principal.userId }) });
  }
  return { slug: ws.slug, owner: ada.headers, grace: grace.headers, author: author.headers, viewer: viewer.headers, admin: admin.headers };
});

async function team() {
  const t = await shop();
  const { slug } = t.made;
  const make = async (by: Headers, title: string): Promise<{ id: string; slug: string }> => (await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: by, body: JSON.stringify({ yaml: SAMPLE_YAML.replace('title: Sample', `title: ${title}`) }) })).body['document'] as { id: string; slug: string };
  const del = async (by: Headers, d: { slug: string }): Promise<number> => (await t.app.request(`/api/v1/workspaces/${slug}/documents/${d.slug}`, { method: 'DELETE', headers: by })).status;
  const rule = async (by: Headers, value: string): Promise<number> => (await t.json(`/api/v1/workspaces/${slug}`, { method: 'PATCH', headers: by, body: JSON.stringify({ settings: { deleteDiagrams: value } }) })).status;
  return { t, ...t.made, make, del, rule };
}

describe('deleting diagrams', () => {
  test('by default the maker, the owner, and a Platform admin may delete; another author and a viewer may not', async () => {
    const { t, slug, owner, grace, author, viewer, admin, make, del } = await team();
    const graces = await make(grace, 'Graces');
    const read = (by: Headers) => t.json(`/api/v1/workspaces/${slug}/documents/${graces.slug}`, { headers: by });
    expect([(await read(grace)).body['canDelete'], (await read(author)).body['canDelete'], (await read(owner)).body['canDelete']]).toEqual([true, false, true]);
    expect([await del(viewer, graces), await del(author, graces)]).toEqual([403, 403]);
    expect(await del(grace, graces)).toBe(204);
    expect((await read(grace)).status).toBe(410); // A deleted document says so (VAN-3045).
    expect(await del(owner, await make(author, 'Authors'))).toBe(204);
    expect(await del(admin, await make(author, 'Again'))).toBe(204);
  });

  test('only the owner and a Platform admin change the rule, and each rule holds', async () => {
    const { owner, grace, author, admin, make, del, rule } = await team();
    expect(await rule(grace, 'authors')).toBe(403);
    expect(await rule(grace, 'makers')).toBe(200);
    expect(await rule(owner, 'authors')).toBe(200);
    expect(await del(author, await make(grace, 'Open'))).toBe(204);
    expect(await rule(admin, 'owner')).toBe(200);
    expect(await del(grace, await make(grace, 'Locked'))).toBe(403);
    expect(await del(owner, await make(grace, 'Owned'))).toBe(204);
    expect(await rule(owner, 'everyone')).toBe(400);
  });

  test('by id, under the same rule, the dependents go with it and the activity keeps the delete', async () => {
    const { t, slug, grace, author, make } = await team();
    const d = await make(grace, 'Gone');
    await t.json(`/api/v1/workspaces/${slug}/documents/${d.slug}/comments`, { method: 'POST', headers: grace, body: JSON.stringify({ text: 'hello', view: 'context' }) });
    expect((await t.app.request(`/api/v1/documents/${d.id}`, { method: 'DELETE', headers: author })).status).toBe(403);
    expect((await t.app.request(`/api/v1/documents/${d.id}`, { method: 'DELETE', headers: grace })).status).toBe(204);
    const left = await t.ctx.db.query<{ n: number }>('select (select count(*) from versions where document_id = $1)::int + (select count(*) from comments where document_id = $1)::int as n', [d.id]);
    expect(left[0]!.n).toBe(0);
    expect((await pageModel(t, `/w/${slug}/activity`, grace, 'space-activity')).view.lines).toContainEqual(expect.objectContaining({ verb: 'deleted', subject: 'Gone' }));
  });

  test('an agent deletes through vantage_delete under the same rule', async () => {
    const { t, slug, grace, author, make } = await team();
    const d = await make(grace, 'Agent');
    const call = async (by: Headers) => {
      const client = new Client({ name: 'test', version: '0' });
      const fetchViaApp = (input: string | URL, init?: RequestInit): Promise<Response> => Promise.resolve(t.app.request(String(input), init));
      await client.connect(new StreamableHTTPClientTransport(new URL('http://hub.test/mcp'), { fetch: fetchViaApp, requestInit: { headers: by } }));
      const r = (await client.callTool({ name: 'vantage_delete', arguments: { workspace: slug, document: d.slug } })) as { isError?: boolean };
      await client.close();
      return r.isError === true;
    };
    expect(await call(author)).toBe(true);
    expect((await t.ctx.db.query('select 1 from documents where id = $1', [d.id])).length).toBe(1);
    expect(await call(grace)).toBe(false);
    expect((await t.ctx.db.query('select 1 from documents where id = $1', [d.id])).length).toBe(0);
  });
});
