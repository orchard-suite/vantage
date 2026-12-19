import { expect, test } from 'bun:test';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { unknownArguments } from './front.ts';

const tool = (name: string, type: 'string' | 'array'): Tool => ({ name, inputSchema: { type: 'object', properties: { [name === 'outline' ? 'address' : 'addresses']: { type } }, additionalProperties: false } });
const said = (t: Tool, args: Record<string, unknown>): string => (unknownArguments(t, args)?.content[0] as { text: string }).text;

test('an argument a tool does not take names the call it meant, and the call that holds an entry sent bare', () => {
  // names the call it meant, with the value in the shape the right argument takes
  {
    // A list of one address for a tool that takes one address is that address.
    expect(said(tool('outline', 'string'), { addresses: ['scopes'] })).toBe('outline takes address, not addresses: outline {"address":"scopes"}');
    // One address for a tool that takes a list is a list of it.
    expect(said(tool('read', 'array'), { address: 'scopes' })).toBe('read takes addresses, not address: read {"addresses":["scopes"]}');
    // Several addresses cannot be one: the refusal names what the tool takes, and no call that would fail.
    expect(said(tool('outline', 'string'), { addresses: ['scopes', 'guide'] })).toBe('outline has no argument addresses; it takes address');
  }
  // names the call that holds an entry sent bare
  {
    const item: Tool = { name: 'item', inputSchema: { type: 'object', properties: { actions: { type: 'array', items: { type: 'object' } } }, additionalProperties: false } };
    expect(said(item, { item: 'SW-12', move: 'doing' })).toBe('item takes actions, a list, and got one entry of it bare: item {"actions":[{"item":"SW-12","move":"doing"}]}');
    expect(unknownArguments(item, { actions: [{ item: 'SW-12', move: 'doing' }] })).toBeUndefined();
  }
  // an entry's field it does not take is named first, with the fields an entry takes
  {
    const item: Tool = { name: 'item', inputSchema: { type: 'object', properties: { actions: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, note: { type: 'string' } }, additionalProperties: false } } }, additionalProperties: false } };
    expect(said(item, { actions: [{ item: 'SW-12', note: 'x' }, { item: 'SW-12', began: 'x' }] })).toBe('item actions[1] has no field began; an entry of actions takes item, note');
  }
});
