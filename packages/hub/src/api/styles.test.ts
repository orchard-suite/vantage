import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';

const STYLE = `title: Brand
style:
  colors: { canvas: "#ffffff", ink: "#14213d", muted: "#4a5568", accent: "#d1461f" }
  frame: { footer: "Brand: {deck}", line: Internal only. }
`;
const DECK = (style: string): string => `title: Review\nviews:\n  - id: review\n    kind: deck\n    title: Review\n    file: pages/review.md\n${style ? `    style: ${style}\n` : ''}`;
const SLIDES = '## Cover\n\nHello.\n\n## Point {#point}\n\nlayout: statement\n\n' + 'A long point that takes the room. '.repeat(9) + '\n';

async function setUp() {
  const t = await testApp();
  const designer = await t.bearer('designer', { admin: true });
  const team = await t.json('/api/v1/workspaces', { method: 'POST', headers: designer.headers, body: JSON.stringify({ name: 'Brand' }) });
  const brand = String(team.body['slug']);
  const d = await agent(t, designer.headers);
  expect(await d.call('vantage_write', { writes: [{ address: `${brand}/acme`, text: STYLE }] })).toContain('saved');
  const reader = await t.bearer('reader');
  return { t, designer, reader, d, brand, ref: `${brand}/acme`, api: `/api/v1/styles/${brand}/acme` };
}

describe('the style builder', () => {
  test('a steward loads the style as written, sees every layout and how each color reads, saves the same block an agent patches, and publishes', async () => {
    const { t, designer, d, ref, api } = await setUp();
    const loaded = await t.json(api, { headers: designer.headers });
    expect(loaded.body).toMatchObject({ address: ref, canEdit: true, style: { colors: { ink: '#14213d' } }, editions: [] });
    const pale = { ...(loaded.body['style'] as Record<string, unknown>), colors: { canvas: '#ffffff', ink: '#bbbbbb', muted: '#4a5568', accent: '#d1461f' } };
    const preview = await t.json(`${api}/preview`, { method: 'POST', headers: designer.headers, body: JSON.stringify({ style: pale }) });
    expect(preview.status).toBe(200);
    expect((preview.body['contrast'] as { name: string; ok: boolean }[]).find((c) => c.name === 'ink on canvas')!.ok).toBe(false);
    expect(String(preview.body['sample'])).toContain('<svg');
    // A draft that does not read is refused as any save is; nothing changes.
    const refused = await t.json(api, { method: 'PUT', headers: designer.headers, body: JSON.stringify({ style: pale, expectedVersion: loaded.body['version'] }) });
    expect(refused.status).toBe(400);
    const better = { ...pale, colors: { ...(pale.colors as object), ink: '#0b1220' }, rules: ['Every deck ends with who to ask.'] };
    const saved = await t.json(api, { method: 'PUT', headers: designer.headers, body: JSON.stringify({ style: better, expectedVersion: loaded.body['version'] }) });
    expect(saved.status).toBe(200);
    const text = await d.call('vantage_read', { addresses: [ref] });
    expect(text).toContain('ink: "#0b1220"');
    expect(text).toContain('- Every deck ends with who to ask.');
    const published = await t.json(`${api}/publish`, { method: 'POST', headers: designer.headers, body: JSON.stringify({ note: 'Darker ink' }) });
    expect(published.body['edition']).toMatchObject({ edition: 1, note: 'Darker ink' });
    await t.ctx.db.close();
  });

  test('before a publish, the preview draws each deck that follows the style in the draft', async () => {
    const { t, designer, d, brand, ref, api } = await setUp();
    await t.json(`${api}/publish`, { method: 'POST', headers: designer.headers, body: JSON.stringify({ note: 'one' }) });
    expect(await d.call('vantage_write', { writes: [{ address: `${brand}/review`, text: DECK(ref) }, { address: `${brand}/review/pages/review.md`, text: SLIDES }] })).toContain('saved');
    const loaded = await t.json(api, { headers: designer.headers });
    const crowded = { ...(loaded.body['style'] as Record<string, unknown>), frame: { footer: 'Brand: {deck}', line: 'Internal only.' }, logo: undefined };
    const preview = await t.json(`${api}/preview`, { method: 'POST', headers: designer.headers, body: JSON.stringify({ style: crowded }) });
    const decks = preview.body['decks'] as { address: string; slides: number; problems: string[]; sheet: string }[];
    expect(decks.map((x) => [x.address, x.slides])).toEqual([[`${brand}/review`, 2]]);
    expect(decks[0]!.sheet).toContain('<svg');
    await t.ctx.db.close();
  });

  test('a reader sees the builder read only and cannot save; a style document opens in its builder', async () => {
    const { t, designer, reader, brand, api } = await setUp();
    const ws = await t.json(`/api/v1/workspaces/${brand}/grants`, { method: 'POST', headers: designer.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: reader.principal.userId }) });
    expect(ws.status).toBeLessThan(300);
    const loaded = await t.json(api, { headers: reader.headers });
    expect(loaded.body['canEdit']).toBe(false);
    expect((await t.json(api, { method: 'PUT', headers: reader.headers, body: JSON.stringify({ style: loaded.body['style'], expectedVersion: loaded.body['version'] }) })).status).toBe(403);
    const page = await t.app.request(`/styles/${brand}/acme`, { headers: designer.headers });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('data-style-builder');
    const open = await t.app.request(`/w/${brand}/acme`, { headers: designer.headers });
    expect(open.status).toBe(302);
    expect(open.headers.get('location')).toBe(`/styles/${brand}/acme`);
    await t.ctx.db.close();
  });
});

describe('the style picker', () => {
  test('a deck lists the published styles and its scope default, and picking one writes the deck view\'s style', async () => {
    const { t, designer, d, brand, ref, api } = await setUp();
    await t.json(`${api}/publish`, { method: 'POST', headers: designer.headers, body: JSON.stringify({ note: 'one' }) });
    expect(await d.call('vantage_write', { writes: [{ address: `${brand}/review`, text: DECK('') }, { address: `${brand}/review/pages/review.md`, text: '## Cover\n\nHello.\n' }] })).toContain('saved');
    const id = (await t.ctx.db.query<{ id: string; head_version_id: string }>("select id, head_version_id from documents where slug = 'review'"))[0]!;
    const choices = await t.json(`/api/v1/documents/${id.id}/styles`, { headers: designer.headers });
    expect(choices.body['styles']).toEqual([{ address: ref, title: 'Brand', edition: 1, note: 'one' }]);
    const steer = (style: string, version: string) => t.json(`/api/v1/documents/${id.id}/steer`, { method: 'POST', headers: designer.headers, body: JSON.stringify({ action: { kind: 'style', view: 'review', style }, expectedVersion: version }) });
    const picked = await steer(ref, id.head_version_id);
    expect(picked.status).toBe(200);
    expect(await d.call('vantage_read', { addresses: [`${brand}/review`] })).toContain(`style: ${ref}`);
    const head = (await t.ctx.db.query<{ head_version_id: string }>("select head_version_id from documents where slug = 'review'"))[0]!.head_version_id;
    expect((await steer('', head)).status).toBe(200);
    expect(await d.call('vantage_read', { addresses: [`${brand}/review`] })).not.toContain('style:');
    await t.ctx.db.close();
  });
});
