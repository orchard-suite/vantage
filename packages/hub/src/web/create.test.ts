/** Create: the places it offers, and that what it sends for each form is what the hub's API takes. */
import { describe, expect, test } from 'bun:test';
import { frameOf, world } from '../testing.ts';
import { createSpaces, docYaml } from './create-model.ts';

/** Ada's Beacon space with a work kind and a registry, and a space a stranger made and shared with nobody. */
const beacon = world(async (t) => {
  const ada = (await t.bearer('ada')).headers;
  const send = (path: string, body: unknown) => t.json(`/api/v1${path}`, { method: 'POST', headers: ada, body: JSON.stringify(body) });
  await send('/workspaces', { name: 'Beacon' });
  await send('/workspaces/beacon/documents', { name: 'Beacon roadmap kind', yaml: 'title: Beacon roadmap\nkind: { prefix: BCN, name: Beacon roadmap, base: work-item }\nviews: []\n' });
  await send('/workspaces/beacon/registries', { prefix: 'BEA', name: 'Beacon decisions' });
  await t.json('/api/v1/workspaces', { method: 'POST', headers: (await t.bearer('stranger')).headers, body: JSON.stringify({ name: 'Not shared' }) });
  return { ada };
});

describe('create', () => {
  test('offers every space the reader writes in, the open one first, with its kinds and registries', async () => {
    const t = await beacon();
    const f = await frameOf(t, t.made.ada);
    const spaces = createSpaces(f.workspaces, f.shell.spaces, 'beacon');
    expect(spaces.map((s) => s.slug)).toEqual(['beacon', 'ada']);
    expect(spaces[0]!.kinds.map((k) => k.address)).toEqual(['beacon/beacon-roadmap-kind']);
    expect(spaces[0]!.registries[0]!.prefix).toBe('BEA');
  });

  test('what it sends for each form is what the API takes: a delegated item, a proposed record, and pages and diagrams with odd titles', async () => {
    const t = await beacon();
    const send = (method: string, path: string, body?: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...t.made.ada }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const item = await send('PUT', '/items', { kind: 'beacon/beacon-roadmap-kind', title: 'Agents report their spend', owner: 'me', body: 'Done when the Floor shows it.', delegate: true });
    expect([item.status, item.body['key']]).toEqual([201, 'BCN-1']);
    expect(JSON.stringify((await send('GET', '/items/BCN-1')).body)).toContain('delegat');
    const record = await send('POST', '/registries/BEA/decisions', { title: 'Spend shows beside the budget', status: 'proposed', category: 3, decidedOn: new Date().toLocaleDateString('en-CA'), context: '', decision: 'Each run shows its spend.', consequences: '' });
    expect([record.status, (record.body['decision'] as { status: string }).status]).toEqual([201, 'proposed']);
    for (const [form, title, desc] of [['page', 'How "Beacon" works: a guide', 'Line one.\nLine two.'], ['page', 'Empty page', ''], ['diagram', 'Beacon: the map', 'What talks to what'], ['diagram', 'Bare', '']] as const) {
      const r = await send('POST', '/workspaces/beacon/documents', { name: title, yaml: docYaml(form, title, desc), message: 'Created from the hub' });
      expect([form, title, r.status, r.body['error'] ?? '', (r.body['document'] as { name?: string } | undefined)?.name]).toEqual([form, title, 201, '', title]);
    }
  });
});
