import { describe, expect, test } from 'bun:test';
import { TOOL_DOOR } from '@vantage/mcp';
import { SAMPLE_YAML, world } from '../testing.ts';
import { agent } from './testing.ts';

/** An agent's person with their own workspace. */
const person = world(async (t) => {
  await t.bearer('agent');
  return {};
});

describe('changes by path', () => {
  test('a patch sets, adds, and removes by path over mcp, and the api edits the same way', async () => {
    const t = await person();
    const me = await t.bearer('agent');
    const a = await agent(t, me.headers);
    const slug = /saved (\S+)\/sample version/.exec(await a.call('vantage_write', { writes: [{ address: '~/sample', text: SAMPLE_YAML }] }))![1]!;
    const doc = `${slug}/sample`;
    const history = async (): Promise<string[]> => (await a.call(TOOL_DOOR, { tool: 'vantage_history', arguments: { address: doc } })).split('\n');

    const edited = await a.call('vantage_patch', {
      message: 'add a cache',
      edits: [
        { address: doc, op: 'set', path: 'nodes.shop-api.subtitle', value: 'bun service' },
        { address: doc, op: 'add', path: 'nodes', value: { name: 'Cache', type: 'cache' } },
        { address: doc, op: 'add', path: 'relations', value: { from: 'shop-api', to: 'cache', label: 'reads', tags: ['context'] } },
      ],
    });
    expect(edited).toContain(`http://hub.test/w/${slug}/sample`);
    const after = await a.call('vantage_read', { addresses: [doc] });
    expect(after).toContain('subtitle: bun service');
    expect(after).toContain('  - name: Cache\n    type: cache\n');
    expect(after).toContain('relations:\n  - { from: shoppers, to: shop-api, label: buys, tags: [context] }\n  - { from: shop-api, to: orders-db, label: writes, tags: [context] }\n  - {from: shop-api, to: cache, label: reads, tags: [context]}\nviews:');
    expect(await history()).toHaveLength(2);
    expect((await history())[0]).toContain('add a cache');

    // One edit that fails leaves the document as it was: the edit before it is not saved either.
    const failed = await a.attempt('vantage_patch', { edits: [{ address: doc, op: 'set', path: 'title', value: 'Lost' }, { address: doc, op: 'remove', path: 'views.nope' }] });
    expect(failed.isError).toBe(true);
    expect(failed.text).toContain('edit 2');
    expect(failed.text).toContain('views has no item nope');
    expect(await history()).toHaveLength(2);
    expect(await a.call('vantage_read', { addresses: [`${doc}#L1`] })).toContain('title: Sample');

    const api = await t.json(`/api/v1/workspaces/${slug}/documents/sample/edits`, { method: 'POST', headers: me.headers, body: JSON.stringify({ operations: [{ op: 'remove', path: 'nodes.cache' }, { op: 'remove', path: 'relations.2' }] }) });
    expect(api.status).toBe(200);
    expect(api.body['status']).toBe('saved');
    expect((api.body['version'] as { message: string }).message).toBe('edit: remove nodes.cache; remove relations.2');
    const bad = await t.json(`/api/v1/workspaces/${slug}/documents/sample/edits`, { method: 'POST', headers: me.headers, body: JSON.stringify({ operations: [{ op: 'remove', path: 'nodes.cache' }] }) });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).toContain('operation 0');
  });

  test('a patch puts Markdown before or after a part with no old text, and a title keeps its colon', async () => {
    const t = await person();
    const a = await agent(t, (await t.bearer('agent')).headers);
    const doc = `${SAMPLE_YAML}  - { id: overview, kind: doc, title: Overview, file: pages/overview.md }\n`;
    const slug = /saved (\S+)\/shop/.exec(await a.call('vantage_write', { writes: [{ address: '~/shop', text: doc }, { address: '~/shop/pages/overview.md', text: '# Overview\n\n## Checkout\n\nPay here.\n\n## Returns\n\nSend it back.\n' }] }))![1]!;
    const page = `${slug}/shop/pages/overview.md`;
    await a.call('vantage_patch', {
      edits: [
        { address: `${page}#checkout`, op: 'after', new: 'Gift cards too.' },
        { address: `${page}#returns`, op: 'before', new: '## Shipping\n\nTwo days.' },
        { address: page, op: 'after', new: 'The end.' },
      ],
    });
    expect(await a.call('vantage_read', { addresses: [page] })).toContain('Pay here.\n\nGift cards too.\n\n## Shipping\n\nTwo days.\n\n## Returns\n\nSend it back.\n\nThe end.');
    const yaml = await a.attempt('vantage_patch', { edits: [{ address: `${slug}/shop`, op: 'after', new: 'x' }] });
    expect(yaml.text).toContain('before and after are for Markdown');

    await a.call('vantage_write', { writes: [{ address: `${slug}/work`, text: 'title: Work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' }] });
    expect(await a.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: Checkout: take #12 out\n---\n' }] })).toContain('Checkout: take #12 out');
  });
});
