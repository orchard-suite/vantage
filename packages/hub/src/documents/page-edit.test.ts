/** A page saved from the browser (VAN-3046): the document's own text changes and nothing else, and another person's words are never lost. */
import { expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';

const inline = `title: Orders
# A note its author kept.
views:
  - id: page
    kind: doc
    title: Orders
    text: |
      One.

      Two.

      Three.
`;
const filed = 'title: Refunds\nviews:\n  - { id: page, kind: doc, title: Refunds, file: pages/refunds.md }\n';

const estate = world(async (t) => {
  const ada = (await t.bearer('ada', { admin: true })).headers;
  const a = await agent(t, ada);
  await a.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Shop' } });
  await a.call('vantage_write', { writes: [{ address: 'shop/orders', text: inline }, { address: 'shop/refunds', text: filed }, { address: 'shop/refunds/pages/refunds.md', text: 'One.\n\nTwo.\n\nThree.\n' }] });
  const rows = await t.ctx.db.query<{ slug: string; id: string }>("select slug, id from documents where slug in ('orders', 'refunds')");
  return { ada, orders: rows.find((r) => r.slug === 'orders')!.id, refunds: rows.find((r) => r.slug === 'refunds')!.id };
});

test('a save merges with one made since, and lines both changed come back as both sides with nothing saved', async () => {
  const t = await estate();
  const { ada } = t.made;
  const a = await agent(t, ada);
  for (const [id, address] of [[t.made.orders, 'shop/orders'], [t.made.refunds, 'shop/refunds/pages/refunds.md']] as const) {
    const at = `/api/v1/documents/${id}/page/page`;
    const read = (await t.json(at, { headers: ada })).body as { version: string; markdown: string };
    expect(read.markdown).toBe('One.\n\nTwo.\n\nThree.\n');
    const save = async (markdown: string, base = read.version) => (await t.json(at, { method: 'PUT', headers: ada, body: JSON.stringify({ markdown, base }) })).body;
    await a.call('vantage_patch', { edits: [{ address, old: 'One.', new: 'One, by an agent.' }] });
    expect(await save('One.\n\nTwo.\n\nThree, by a person.\n')).toMatchObject({ status: 'saved', owed: [] });
    expect(((await t.json(at, { headers: ada })).body as { markdown: string }).markdown).toBe('One, by an agent.\n\nTwo.\n\nThree, by a person.\n');
    const clash = await save('One, by a person.\n\nTwo.\n\nThree.\n');
    expect(clash).toMatchObject({ status: 'conflict', parts: [{ mine: 'One, by a person.', theirs: 'One, by an agent.' }, { text: '\nTwo.\n\nThree, by a person.' }] });
    expect(await save('One, by both.\n\nTwo.\n\nThree, by a person.\n', String(clash['version']))).toMatchObject({ status: 'saved' });
  }
  // A page that lacks a section its template requires is told which, in the template's words.
  await a.call('vantage_write', { writes: [{ address: 'shop/late', text: 'title: Late\nviews:\n  - { id: page, kind: doc, title: Late, template: runbook, text: "Nothing yet." }\n' }] });
  const late = (await t.ctx.db.query<{ id: string }>("select id from documents where slug = 'late'"))[0]!;
  const { version } = (await t.json(`/api/v1/documents/${late.id}/page/page`, { headers: ada })).body as { version: string };
  expect((await t.json(`/api/v1/documents/${late.id}/page/page`, { method: 'PUT', headers: ada, body: JSON.stringify({ markdown: 'Something.\n', base: version }) })).body).toMatchObject({ status: 'saved', owed: expect.arrayContaining(['Undo it']) });
  // The rest of the document's text stays as its author wrote it, its comment too.
  expect(await a.call('vantage_read', { addresses: ['shop/orders'] })).toContain('# A note its author kept.');
});
