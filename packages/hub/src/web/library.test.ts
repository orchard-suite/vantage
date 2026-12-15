/** The Library and a document page open only to a signed-in reader, and a record in one person's own space stays theirs. */
import { describe, expect, test } from 'bun:test';
import { bare, SAMPLE_YAML } from '../testing.ts';
import { PAGE_HEADER } from './app-paths.ts';
import type { ViewOf } from './views.ts';

describe('the Library', () => {
  test("opens only to a signed-in reader, with no other person's own records, and a guest keeps the bare viewer", async () => {
    const t = await bare();
    const ada = (await t.bearer('ada')).headers;
    const grace = (await t.bearer('grace')).headers;
    const mine = ((await t.json('/api/v1/workspaces', { headers: ada })).body['workspaces'] as { slug: string }[])[0]!.slug;
    expect((await t.json(`/api/v1/workspaces/${mine}/documents`, { method: 'POST', headers: ada, body: JSON.stringify({ yaml: SAMPLE_YAML }) })).status).toBe(201);
    expect((await t.json(`/api/v1/workspaces/${mine}/registries`, { method: 'POST', headers: ada, body: JSON.stringify({ prefix: 'LIB', name: 'Library decisions' }) })).status).toBe(201);
    expect((await t.json('/api/v1/registries/LIB/decisions', { method: 'POST', headers: ada, body: JSON.stringify({ title: 'Light the dock', category: 2, status: 'accepted', decidedOn: '2026-11-05', updatedOn: '2026-11-05', context: 'Two lamps.', decision: 'One lamp.', consequences: 'Less light.' }) })).status).toBe(201);
    const records = async (headers: Record<string, string>) => ((await (await t.app.request('/library', { headers: { ...headers, [PAGE_HEADER]: '1' } })).json()) as { view: ViewOf<'library'> }).view.records.map((r) => r.title);
    expect([await records(ada), await records(grace)]).toEqual([['Light the dock'], []]);
    for (const path of ['/library', `/w/${mine}/sample`, `/w/${mine}/sample/thumb.svg`]) expect([path, (await t.app.request(path)).status]).toEqual([path, 401]);
    const link = await t.json(`/api/v1/workspaces/${mine}/documents/sample/guest-links`, { method: 'POST', headers: ada, body: JSON.stringify({}) });
    const guest = await (await t.app.request(`/g/${(link.body['url'] as string).split('/g/')[1]!}`)).text();
    expect([guest.includes('<div class="shell'), guest.includes('<div id="vantage"></div>')]).toEqual([false, true]);
  });
});
