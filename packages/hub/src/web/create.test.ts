/** Create: the places it offers, and that what it sends for each form is what the hub's API takes. */
import { describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { DOC_YAML } from './create.ts';

const docYaml = new Function(`${DOC_YAML};return vtDocYaml`)() as (form: string, title: string, desc: string) => string;

async function world(): Promise<{ t: TestApp; ada: { headers: Record<string, string> }; send: (method: string, path: string, body: unknown) => Promise<{ status: number; body: Record<string, unknown> }> }> {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const send = (method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
  await send('POST', '/workspaces', { name: 'Beacon' });
  await send('POST', '/workspaces/beacon/documents', { name: 'Beacon roadmap kind', yaml: 'title: Beacon roadmap\nkind: { prefix: BCN, name: Beacon roadmap, base: work-item }\nviews: []\n' });
  await send('POST', '/workspaces/beacon/registries', { prefix: 'BEA', name: 'Beacon decisions' });
  return { t, ada, send };
}

describe('create', () => {
  test('offers every space the reader writes in, the open one first, with its kinds and registries', async () => {
    const { t, ada } = await world();
    const other = await t.bearer('sam');
    await t.json('/api/v1/workspaces', { method: 'POST', headers: other.headers, body: JSON.stringify({ name: 'Not shared' }) });
    const html = await (await t.app.request('/w/beacon/records', { headers: ada.headers })).text();
    expect(html).toContain('<dialog class="create" id="create"');
    const data = JSON.parse(/<script type="application\/json" id="create-data">(.*?)<\/script>/s.exec(html)![1]!) as { spaces: { slug: string; kinds: { prefix: string }[]; registries: { prefix: string; categories: unknown[] }[] }[] };
    expect(data.spaces.map((s) => s.slug)).toEqual(['beacon', 'ada']);
    expect(data.spaces[0]!.kinds.map((k) => k.prefix)).toEqual(['BCN']);
    expect(data.spaces[0]!.registries[0]!.prefix).toBe('BEA');
    expect(data.spaces[0]!.registries[0]!.categories.length).toBeGreaterThan(0);
    // "+ New" and the bottom bar open it; the full editor and Import stay one link away.
    expect(html).toContain('class="btn newbtn" data-create');
    expect(html).toContain('href="/new?in=beacon"');
    expect(html).toContain('href="/import/beacon"');
  });

  test('a reader who can write nowhere gets no create and no "+ New"', async () => {
    const t = await testApp();
    const viewer = await t.bearer('viewer');
    await t.ctx.db.query("delete from grants where subject_id = $1", [viewer.principal.userId]);
    await t.ctx.db.query("update workspaces set disabled_at = now() where owner_user_id = $1", [viewer.principal.userId]);
    const html = await (await t.app.request('/settings', { headers: viewer.headers })).text();
    expect(html).not.toContain('id="create"');
    expect(html).not.toContain('aria-label="New, C"');
  });

  test('an item handed to an agent is the reader\'s, delegated, as create sends it', async () => {
    const { send } = await world();
    const r = await send('PUT', '/items', { kind: 'BCN', title: 'Agents report their spend', owner: 'me', body: 'Done when the Floor shows it.', delegate: true });
    expect(r.status).toBe(201);
    expect(r.body['key']).toBe('BCN-1');
    const item = await send('GET', '/items/BCN-1', undefined);
    expect(JSON.stringify(item.body)).toContain('delegat');
  });

  test('a record goes in as proposed, under the category picked, dated today', async () => {
    const { send } = await world();
    const r = await send('POST', '/registries/BEA/decisions', { title: 'Spend shows beside the budget', status: 'proposed', category: 3, decidedOn: new Date().toLocaleDateString('en-CA'), context: '', decision: 'Each run shows its spend.', consequences: '' });
    expect(r.status).toBe(201);
    expect((r.body['decision'] as { ref: string; status: string }).status).toBe('proposed');
  });

  test('a page and a diagram start from text the documents API saves, odd titles included', async () => {
    const { send } = await world();
    for (const [form, title, desc] of [['page', 'How "Beacon" works: a guide', 'Line one.\nLine two.'], ['page', 'Empty page', ''], ['diagram', 'Beacon: the map', 'What talks to what'], ['diagram', 'Bare', '']] as const) {
      const r = await send('POST', '/workspaces/beacon/documents', { name: title, yaml: docYaml(form, title, desc), message: 'Created from the hub' });
      expect([form, title, r.status, r.body['error'] ?? '']).toEqual([form, title, 201, '']);
      expect((r.body['document'] as { name: string }).name).toBe(title);
    }
  });
});
