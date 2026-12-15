import { expect, test } from 'bun:test';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { meantArguments } from './meant.ts';

const schema = (properties: Record<string, object>): Tool['inputSchema'] => ({ type: 'object', properties, additionalProperties: false });
const read: Tool = { name: 'vantage_read', inputSchema: schema({ addresses: { type: 'array', items: { type: 'string' } }, held: { type: 'object' } }) };
const outline: Tool = { name: 'vantage_outline', inputSchema: schema({ address: { type: 'string' } }) };
const find: Tool = { name: 'vantage_find', inputSchema: schema({ query: { type: 'string' }, in: { type: 'string' }, regex: { type: 'boolean' } }) };
const patch: Tool = { name: 'vantage_patch', inputSchema: schema({ edits: { type: 'array', items: { type: 'object', properties: { address: { type: 'string' }, old: { type: 'string' }, new: { type: 'string' } } } }, message: { type: 'string' }, minor: { type: 'boolean' } }) };
const write: Tool = { name: 'vantage_write', inputSchema: schema({ writes: { type: 'array', items: { type: 'object', properties: { address: { type: 'string' }, text: { type: 'string' }, file: { type: 'string' } } } }, message: { type: 'string' } }) };
const item: Tool = { name: 'vantage_item', inputSchema: schema({ actions: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, claim: { type: 'boolean' }, note: { type: 'string' } } } } }) };
const door: Tool = { name: 'vantage_tool', inputSchema: { type: 'object', properties: { group: { type: 'string' }, tool: { type: 'string' }, arguments: { type: 'object' } } } };

test('the call an agent meant is worked out from its words, and no call is made up where the words are unclear', () => {
  // a word for an argument, or its singular or plural, is that argument in the shape it takes
  {
    expect(meantArguments(read, { address: 'SW-12' })).toEqual({ addresses: ['SW-12'] });
    expect(meantArguments(outline, { addresses: ['SW'] })).toEqual({ address: 'SW' });
    expect(meantArguments(find, { q: 'cache', scope: 'shop' })).toEqual({ query: 'cache', in: 'shop' });
    expect(meantArguments(find, { query: 'cache', address: 'shop' })).toEqual({ query: 'cache', in: 'shop' });
    expect(meantArguments(door, { name: 'vantage_item', args: { actions: [] } })).toEqual({ tool: 'vantage_item', arguments: { actions: [] } });
  }
  // one entry of a list sent bare is the list of it, beside the arguments the tool takes itself
  {
    expect(meantArguments(patch, { address: 'shop/api', old: 'a', new: 'b', message: 'why' })).toEqual({ message: 'why', edits: [{ address: 'shop/api', old: 'a', new: 'b' }] });
    expect(meantArguments(write, { address: 'shop/api/pages/a.md', content: '# A' })).toEqual({ writes: [{ address: 'shop/api/pages/a.md', text: '# A' }] });
    expect(meantArguments(item, { key: 'SW-12', claim: true })).toEqual({ actions: [{ item: 'SW-12', claim: true }] });
  }
  // an entry's field sent at the top fills every entry that lacks it
  {
    expect(meantArguments(patch, { address: 'shop/api', patches: [{ old: 'a', new: 'b' }, { address: 'shop/web', old: 'c', new: 'd' }] })).toEqual({
      edits: [{ address: 'shop/api', old: 'a', new: 'b' }, { address: 'shop/web', old: 'c', new: 'd' }],
    });
  }
  // no call is made up: a word with no home, two words for one argument, or arguments already right
  {
    expect(meantArguments(read, { address: 'SW-12', lines: '1-9' })).toBeUndefined();
    expect(meantArguments(find, { q: 'cache', words: 'api' })).toBeUndefined();
    expect(meantArguments(outline, { addresses: ['SW', 'PLAN'] })).toBeUndefined();
    expect(meantArguments(read, { addresses: ['SW-12'] })).toBeUndefined();
  }
});

