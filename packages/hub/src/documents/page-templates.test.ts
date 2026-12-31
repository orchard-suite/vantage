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
});
