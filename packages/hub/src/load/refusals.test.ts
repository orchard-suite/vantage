/** Refusals by reason (VAN-3107): the ledger counts each refused agent call by its tool and why, whatever it named. */
import { expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { reasonOf } from './refusals.ts';
import { loadView } from './view.ts';
import { loadText } from './text.ts';

test('a reason is the first clause of a refusal, with what it named put as a placeholder', () => {
  expect(reasonOf('shop/tiny was not saved: the document has 2 errors; nothing was saved. Fix every one and save again:\n- a box')).toBe('<address> was not saved: the document has <n> errors');
  expect(reasonOf('shop/other was not saved: the document has 5 errors; nothing was saved.')).toBe(reasonOf('shop/tiny was not saved: the document has 2 errors; nothing was saved.'));
  expect(reasonOf('404: no item SW-12 here. vantage_outline SW lists them')).toBe('no item <key> here');
  expect(reasonOf('old text "the cart" is not in shop/map; read it again')).toBe('old text <x> is not in <address>');
  expect(reasonOf('')).toBe('no reason given');
});

test("each refused agent call counts by its tool and reason, beside the tool's calls, in the Health room and in its text", async () => {
  const t = await bare();
  const ada = await t.bearer('ada', { admin: true });
  const a = await agent(t, ada.headers);
  await a.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Shop' } });
  await a.call('vantage_write', { writes: [{ address: 'shop/map', text: 'title: Map\nnodes:\n  - name: Cart\n' }] });
  for (const old of ['the till', 'the shelf']) expect((await a.attempt('vantage_patch', { edits: [{ address: 'shop/map', old, new: 'x' }] })).isError).toBe(true);
  await a.call('vantage_patch', { edits: [{ address: 'shop/map', old: 'Cart', new: 'Basket' }] });
  await t.ctx.load.ledger.flush();
  const v = await loadView(t.ctx, ada.principal.orgId, 24);
  const patch = v.refusals.filter((r) => r.tool === 'vantage_patch');
  expect(patch).toHaveLength(1);
  expect(patch[0]!.calls).toBe(2);
  expect(patch[0]!.toolCalls).toBe(3);
  expect(patch[0]!.reason).not.toContain('till');
  expect(loadText(v)).toContain(`| vantage_patch | ${patch[0]!.reason} | 2 |`);
});
