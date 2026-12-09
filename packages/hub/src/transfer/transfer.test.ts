import { describe, expect, test } from 'bun:test';
import { unzipSync } from 'fflate';
import { testApp, type TestApp } from '../testing.ts';
import { resolve } from '../identity/resolve.ts';
import { aliasAddresses } from '../identity/describe.ts';
import { keptLog, rebuild } from '../tracking/store.ts';
import { hold, move, note, put } from '../tracking/write.ts';
import type { KeptLine } from './rows.ts';

const GUIDE = `title: Guide Book
nodes:
  - name: Shoppers
    type: users
  - name: Orders API
    type: api
relations:
  - { from: shoppers, to: orders-api, label: buys, tags: [context] }
views:
  - id: context
    title: Context
    include: { tags: [context] }
  - id: guide
    kind: doc
    title: Guide
    file: pages/guide.md
    beside: context
`;
const PAGE = '## Orders {#orders}\n\nThe [[orders-api]] takes orders.\n';

const REQUESTS = `title: Requests
kind:
  prefix: REQ
  name: Requests
  lifecycle: flow
views:
  - id: flow
    kind: lifecycle
    title: How a request moves
    states:
      - { id: asked, text: Asked, class: not-started }
      - { id: doing, text: Doing, class: in-progress }
      - { id: done, text: Done, class: done }
    moves:
      - { from: asked, to: doing, label: start }
      - { from: doing, to: done, label: finish, who: [holder] }
`;

const RECORD = {
  title: 'Orders go through one API',
  category: 2,
  deciders: ['person@example.com'],
  decidedOn: '2026-11-01',
  updatedOn: '2026-11-01',
  context: 'Two apps wrote to the orders store.',
  decision: 'Only the Shop API writes orders.',
  consequences: '### Benefits\n\nOne writer.\n\n### Costs\n\nOne more hop.',
  alternatives: [{ option: 'Shared database', rejected: 'Two writers drift.' }],
};

async function hub(): Promise<{ t: TestApp; headers: Record<string, string>; orgId: string; ws: string; me: Awaited<ReturnType<TestApp['bearer']>>['principal'] }> {
  const t = await testApp();
  const me = await t.bearer('owner', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  return { t, headers: me.headers, orgId: me.principal.orgId, ws, me: me.principal };
}

const idAt = async (t: TestApp, orgId: string, address: string): Promise<string | undefined> => (await resolve(t.ctx.db, orgId, address))?.thing.id;

describe('a workspace exports whole and imports into another hub with its ids (VAN-3045)', () => {
  test('documents, parts, records, items, comments, and every old address keep their ids', async () => {
    const a = await hub();
    const created = await a.t.json(`/api/v1/workspaces/${a.ws}/documents`, { method: 'POST', headers: a.headers, body: JSON.stringify({ yaml: GUIDE, pages: { 'pages/guide.md': PAGE } }) });
    const doc = created.body['document'] as { id: string; slug: string };
    expect((await a.t.json(`/api/v1/documents/${doc.id}/move`, { method: 'POST', headers: a.headers, body: JSON.stringify({ slug: 'atlas' }) })).status).toBe(200);
    const comment = await a.t.json(`/api/v1/workspaces/${a.ws}/documents/atlas/comments`, { method: 'POST', headers: a.headers, body: JSON.stringify({ text: 'Split the orders API', view: 'context', targets: ['orders-api'] }) });
    expect(comment.status).toBe(201);

    expect((await a.t.json(`/api/v1/workspaces/${a.ws}/registries`, { method: 'POST', headers: a.headers, body: JSON.stringify({ prefix: 'SHOP', name: 'Shop' }) })).status).toBe(201);
    expect((await a.t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers: a.headers, body: JSON.stringify(RECORD) })).status).toBe(201);
    const renumbered = await a.t.json('/api/v1/decisions/SHOP-2001/move', { method: 'POST', headers: a.headers, body: JSON.stringify({ category: 3 }) });
    const recordKey = (renumbered.body as { to: string }).to;

    expect((await a.t.json(`/api/v1/workspaces/${a.ws}/documents`, { method: 'POST', headers: a.headers, body: JSON.stringify({ yaml: REQUESTS }) })).status).toBe(201);
    await put(a.t.ctx, a.me, { kind: 'REQ', title: 'A new api key', body: 'Keys for the shop.' }, undefined);
    await hold(a.t.ctx, a.me, 'OWNE-1', undefined, undefined);
    await move(a.t.ctx, a.me, 'OWNE-1', { to: 'doing' }, undefined);
    await note(a.t.ctx, a.me, 'OWNE-1', 'Halfway there.', undefined);

    const ids = {
      doc: doc.id,
      box: (await idAt(a.t, a.orgId, `${a.ws}/atlas#orders-api`))!,
      page: (await idAt(a.t, a.orgId, `${a.ws}/atlas/pages/guide.md`))!,
      section: (await idAt(a.t, a.orgId, `${a.ws}/atlas/pages/guide.md#orders`))!,
      record: (await idAt(a.t, a.orgId, recordKey))!,
      item: (await idAt(a.t, a.orgId, 'OWNE-1'))!,
      comment: comment.body['id'] as string,
    };
    const log = await keptLog(a.t.ctx.db, ids.item);

    const res = await a.t.app.request(`/api/v1/workspaces/${a.ws}/export`, { headers: a.headers });
    const zip = new Uint8Array(await res.arrayBuffer());
    const files = Object.keys(unzipSync(zip));
    expect(files).toContain('atlas/atlas.vantage.yaml');
    expect(files).toContain('_hub/identity.json');
    expect(files).toContain(`_hub/records/SHOP/${recordKey}.md`);
    expect(files).toContain('_hub/items/requests/OWNE-1.json');

    const b = await hub();
    const imported = await b.t.json(`/api/v1/workspaces/${b.ws}/import`, { method: 'POST', headers: { ...b.headers, 'content-type': 'application/zip' }, body: zip });
    expect(imported.status).toBe(200);
    const things = imported.body['things'] as KeptLine[];
    expect(things.filter((l) => l.status === 'refused')).toEqual([]);
    expect((imported.body['results'] as { document: string; id: string }[]).find((r) => r.document === 'atlas')?.id).toBe(doc.id);

    // Every id came across, and every address it ever had finds it.
    expect(await idAt(b.t, b.orgId, `${b.ws}/atlas`)).toBe(ids.doc);
    expect(await idAt(b.t, b.orgId, `${b.ws}/${doc.slug}`)).toBe(ids.doc);
    expect(await idAt(b.t, b.orgId, `${b.ws}/${doc.slug}#orders-api`)).toBe(ids.box);
    expect(await idAt(b.t, b.orgId, `${b.ws}/atlas/pages/guide.md`)).toBe(ids.page);
    expect(await idAt(b.t, b.orgId, `${b.ws}/atlas/pages/guide.md#orders`)).toBe(ids.section);
    expect(await idAt(b.t, b.orgId, recordKey)).toBe(ids.record);
    const old = await resolve(b.t.ctx.db, b.orgId, 'SHOP-2001');
    expect(old).toMatchObject({ address: recordKey, moved: true });
    expect(old?.thing.id).toBe(ids.record);
    expect(await aliasAddresses(b.t.ctx, old!.thing)).toEqual(['SHOP-2001']);
    expect(await idAt(b.t, b.orgId, `${b.ws}/atlas#comment-${ids.comment}`)).toBe(ids.comment);

    // The item keeps its key, its events as they were, and the state they fold to.
    expect(await idAt(b.t, b.orgId, 'OWNE-1')).toBe(ids.item);
    const after = await keptLog(b.t.ctx.db, ids.item);
    expect(after.map((e) => [e.id, e.at, e.data.type])).toEqual(log.map((e) => [e.id, e.at, e.data.type]));
    const { folded, stored } = await rebuild(b.t.ctx.db, ids.item);
    expect(stored).toMatchObject({ key: 'OWNE-1', state: 'doing', notes: 1, holders: [b.me.userId] });
    expect(folded).toEqual(stored!);
    const next = await put(b.t.ctx, b.me, { kind: 'REQ', title: 'Another' }, undefined);
    expect(next.key).toBe('OWNE-2');

    await a.t.ctx.db.close();
    await b.t.ctx.db.close();
  });

  test('a thing whose id this hub gives to another is refused, and a document comes in as a copy', async () => {
    const a = await hub();
    await a.t.json(`/api/v1/workspaces/${a.ws}/documents`, { method: 'POST', headers: a.headers, body: JSON.stringify({ yaml: GUIDE, pages: { 'pages/guide.md': PAGE } }) });
    await a.t.json(`/api/v1/workspaces/${a.ws}/registries`, { method: 'POST', headers: a.headers, body: JSON.stringify({ prefix: 'SHOP', name: 'Shop' }) });
    await a.t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers: a.headers, body: JSON.stringify(RECORD) });
    const zip = new Uint8Array(await (await a.t.app.request(`/api/v1/workspaces/${a.ws}/export`, { headers: a.headers })).arrayBuffer());
    const team = ((await a.t.json('/api/v1/workspaces', { method: 'POST', headers: a.headers, body: JSON.stringify({ name: 'Platform' }) })).body as { slug: string }).slug;
    const imported = await a.t.json(`/api/v1/workspaces/${team}/import`, { method: 'POST', headers: { ...a.headers, 'content-type': 'application/zip' }, body: zip });
    expect(imported.status).toBe(200);
    const [result] = imported.body['results'] as { status: string; note?: string }[];
    expect(result).toMatchObject({ status: 'saved' });
    expect(result!.note).toContain('copy');
    const things = imported.body['things'] as KeptLine[];
    expect(things.find((l) => l.kind === 'registry')).toMatchObject({ name: 'SHOP', status: 'refused' });
    expect(things.find((l) => l.kind === 'record')).toMatchObject({ status: 'refused' });

    // Again into the workspace it came from: everything is already there.
    const again = await a.t.json(`/api/v1/workspaces/${a.ws}/import`, { method: 'POST', headers: { ...a.headers, 'content-type': 'application/zip' }, body: zip });
    expect((again.body['things'] as KeptLine[]).map((l) => `${l.kind}:${l.status}`)).toEqual(['registry:exists', 'record:exists']);
    await a.t.ctx.db.close();
  });
});
