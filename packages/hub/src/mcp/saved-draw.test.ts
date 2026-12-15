/** A saved document drawn on the hub, with no disk, answers the file itself (VAN-5002, VAN-5003). */
import { describe, expect, test } from 'bun:test';
import { TOOL_DOOR } from '@vantage/mcp';
import { bare, SAMPLE_YAML } from '../testing.ts';
import { agent } from './testing.ts';

describe('a saved document drawn by its address', () => {
  test('on the hub, with no disk, an export and a render answer the file as a resource', async () => {
    const t = await bare();
    const a = await agent(t, (await t.bearer('agent')).headers);
    const saved = await a.call('vantage_write', { writes: [{ address: '~/sample', text: SAMPLE_YAML }] });
    const doc = `${/saved (\S+)\/sample version/.exec(saved)![1]!}/sample`;
    const head = (r: Awaited<ReturnType<typeof a.client.callTool>>): string => {
      expect(r.isError).not.toBe(true);
      const res = (r.content as { type: string; resource?: { blob?: string } }[]).find((c) => c.type === 'resource');
      return Buffer.from(res!.resource!.blob!, 'base64').subarray(0, 4).toString();
    };
    expect(head(await a.client.callTool({ name: TOOL_DOOR, arguments: { tool: 'vantage_export', arguments: { address: doc, format: 'pdf' } } }))).toBe('%PDF');
    expect(head(await a.client.callTool({ name: 'vantage_render', arguments: { address: doc, format: 'pdf', theme: 'print' } }))).toBe('%PDF');
  });
});
