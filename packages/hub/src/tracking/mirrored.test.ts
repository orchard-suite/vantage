/** A mirrored item says it is mirrored in every answer, in the index, and in every refusal, with the source's edit link (VAN-3076). */
import { describe, expect, test } from 'bun:test';
import { itemPage } from '../testing.ts';
import { fixtureIndexTarget } from '@vantage/publish';
import { agent } from '../mcp/testing.ts';
import { runIndex } from '../indexing/feed.ts';
import { seeded, ticket } from '../sources/mirror-kit.ts';

const EDIT_AT = 'https://example.atlassian.net/browse/SHOP-1';
const REFUSED = `SHOP-1 is mirrored from Jira, SHOP-1, and is read-only in Vantage. Change it in Jira: ${EDIT_AT}`;

let n = 0;
const keyed = (h: Record<string, string>): Record<string, string> => ({ ...h, 'idempotency-key': `mf${++n}` });

async function mirrored() {
  const index = fixtureIndexTarget();
  const s = await seeded({ env: { INDEX_TARGET: 'fixture' }, indexTargets: [index] });
  await s.push([ticket('SHOP-1', { title: 'Take card payments', comments: [{ id: 'c1', author: { login: 'acct-bob', name: 'Bob' }, at: '2026-01-03T00:00:00.000Z', text: 'Started.' }] })]);
  return { ...s, index };
}

describe('a mirrored item says it is mirrored (VAN-3076)', () => {
  test('its card, its text form, its MCP read, its kind outline, and its page carry source, read only in Vantage, and edit at', async () => {
    const s = await mirrored();
    const card = (await s.t.json('/api/v1/items/SHOP-1', { headers: s.ada.headers })).body['card'] as Record<string, unknown>;
    expect(card['mirrored']).toEqual({ source: 'jira SHOP-1', readOnly: true, editAt: EDIT_AT });

    const mcp = await agent(s.t, s.ada.headers);
    const text = await mcp.call('vantage_read', { addresses: ['SHOP-1'] });
    expect(text).toContain('\nsource: jira SHOP-1\nread only in Vantage: true\nedit at: https://example.atlassian.net/browse/SHOP-1\n');
    expect(await mcp.call('vantage_outline', { address: `${s.mirror}/work/shop` })).toContain('mirrored from Jira project SHOP (https://example.atlassian.net): read only in Vantage');

    const whence = (await itemPage(s.t, `/w/${s.mirror}/work/SHOP-1`, s.ada.headers)).side.whence;
    expect(whence).toContainEqual({ label: 'Source', value: { kind: 'code', before: 'Jira', text: 'SHOP-1' } });
    expect(whence).toContainEqual({ label: 'Read only in Vantage', value: { kind: 'text', text: 'Yes' } });
    expect(whence).toContainEqual({ label: 'Edit at', value: { kind: 'link', href: EDIT_AT, text: 'Change it in Jira' } });
  });

  test('its indexed text starts with the line a search assistant repeats', async () => {
    const s = await mirrored();
    await runIndex(s.t.ctx, s.ada.principal.orgId);
    const [item] = [...s.index.items.values()].filter((i) => i.properties.kind === 'item');
    expect(item!.content).toStartWith(`Mirrored from Jira, SHOP-1. Read-only in Vantage. Change it in Jira: ${EDIT_AT}\n\n`);
    expect(item!.content).toContain('Bob, 2026-01-03: Started.');
    expect(item!.properties.source).toBe('jira SHOP-1');
  });

  test('every write aimed at it, from the API, a page, or any MCP tool, is refused with a message that names it and gives the link', async () => {
    const s = await mirrored();
    const api = [
      await s.t.json('/api/v1/items', { method: 'PUT', headers: keyed(s.ada.headers), body: JSON.stringify({ item: 'SHOP-1', title: 'Mine now' }) }),
      // What the item page's move and note forms send.
      await s.t.json('/api/v1/items/SHOP-1/move', { method: 'POST', headers: keyed(s.ada.headers), body: JSON.stringify({ to: 'doing' }) }),
      await s.t.json('/api/v1/items/SHOP-1/notes', { method: 'POST', headers: keyed(s.ada.headers), body: JSON.stringify({ text: 'hello' }) }),
      await s.t.json('/api/v1/items/SHOP-1/hold', { method: 'POST', headers: keyed(s.ada.headers), body: JSON.stringify({}) }),
    ];
    for (const r of api) expect({ status: r.status, error: r.body['error'] }).toEqual({ status: 403, error: REFUSED });

    const mcp = await agent(s.t, s.ada.headers);
    const read = await mcp.call('vantage_read', { addresses: ['SHOP-1'] });
    const tools = [
      await mcp.attempt('vantage_item', { actions: [{ item: 'SHOP-1', move: 'doing' }] }),
      await mcp.attempt('vantage_item', { actions: [{ item: 'SHOP-1', note: 'hello' }] }),
      await mcp.attempt('vantage_patch', { edits: [{ address: 'SHOP-1', old: 'title: Take card payments', new: 'title: Mine now' }] }),
      await mcp.attempt('vantage_write', { writes: [{ address: 'SHOP-1', text: read.slice(read.indexOf('---')).replace('Take card payments', 'Mine now') }] }),
    ];
    for (const r of tools) {
      expect(r.text).toContain(REFUSED);
    }
    expect((await s.t.ctx.db.query<{ title: string }>("select title from items where key = 'SHOP-1'"))[0]!.title).toBe('Take card payments');
  });

  test('after cutover it says where it came from, and takes writes', async () => {
    const s = await mirrored();
    await s.t.json(`/api/v1/workspaces/${s.mirror}/sister`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ sister: null }) });
    expect((await s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'DELETE', headers: s.ada.headers })).status).toBe(200);
    expect(((await s.t.json('/api/v1/items/SHOP-1', { headers: s.ada.headers })).body['card'] as Record<string, unknown>)['mirrored']).toBeUndefined();
    const text = await (await agent(s.t, s.ada.headers)).call('vantage_read', { addresses: ['SHOP-1'] });
    expect(text).toContain(`\nsource: jira SHOP-1\ncame from: ${EDIT_AT}\n`);
    expect(text).not.toContain('read only in Vantage');
    await runIndex(s.t.ctx, s.ada.principal.orgId);
    expect([...s.index.items.values()].find((i) => i.properties.kind === 'item')!.content).not.toContain('Read-only in Vantage');
    expect((await s.t.json('/api/v1/items', { method: 'PUT', headers: keyed(s.ada.headers), body: JSON.stringify({ item: 'SHOP-1', title: 'Ours now' }) })).status).toBeLessThan(300);
  });
});
