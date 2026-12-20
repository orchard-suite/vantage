import { expect, test } from 'bun:test';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { meantArguments } from './meant.ts';

const schema = (properties: Record<string, object>): Tool['inputSchema'] => ({ type: 'object', properties, additionalProperties: false });
const read: Tool = { name: 'vantage_read', inputSchema: schema({ addresses: { type: 'array', items: { type: 'string' } }, held: { type: 'object' } }) };
const outline: Tool = { name: 'vantage_outline', inputSchema: schema({ address: { type: 'string' } }) };
const find: Tool = { name: 'vantage_find', inputSchema: schema({ query: { type: 'string' }, in: { type: 'string' }, regex: { type: 'boolean' } }) };
const patch: Tool = { name: 'vantage_patch', inputSchema: schema({ edits: { type: 'array', items: { type: 'object', properties: { address: { type: 'string' }, old: { type: 'string' }, new: { type: 'string' } } } }, message: { type: 'string' }, minor: { type: 'boolean' } }) };
const write: Tool = { name: 'vantage_write', inputSchema: schema({ writes: { type: 'array', items: { type: 'object', properties: { address: { type: 'string' }, text: { type: 'string' }, file: { type: 'string' } } } }, message: { type: 'string' } }) };
const tick = { type: 'object', properties: { criterion: { type: 'number' }, commit: { type: 'string' }, note: { type: 'string' } }, required: ['criterion'] };
const task = { type: 'object', properties: { steps: { type: 'array', items: { type: 'object' } }, to: { type: 'string' } }, required: ['steps'] };
const link = { type: 'object', properties: { rel: { type: 'string' }, target: { type: 'string' } }, required: ['rel', 'target'] };
const item: Tool = { name: 'vantage_item', inputSchema: schema({ actions: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, claim: { type: 'boolean' }, note: { type: 'string' }, move: { type: 'string' }, ask: { type: 'string' }, tick, task, link } } } }) };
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
  // an entry inside a list is taken as its schema takes it, and an act named in a verb field is that act
  {
    expect(meantArguments(item, { actions: [{ item: 'SW-12', action: 'note', text: 'shipped' }] })).toEqual({ actions: [{ item: 'SW-12', note: 'shipped' }] });
    expect(meantArguments(item, { actions: [{ item: 'SW-12', action: 'claim' }, { item: 'SW-13', state: 'doing' }] })).toEqual({ actions: [{ item: 'SW-12', claim: true }, { item: 'SW-13', move: 'doing' }] });
    expect(meantArguments(item, { actions: [{ item: 'SW-12', meet: 2 }, { item: 'SW-12', question: 'Ship it?' }] })).toEqual({ actions: [{ item: 'SW-12', tick: { criterion: 2 } }, { item: 'SW-12', ask: 'Ship it?' }] });
    expect(meantArguments(item, { actions: [{ item: 'SW-12', action: 'tick', criterion: 2, commit: 'abc' }] })).toEqual({ actions: [{ item: 'SW-12', tick: { criterion: 2, commit: 'abc' } }] });
    // a word that is a part of the one object field an entry sets goes inside it
    expect(meantArguments(item, { actions: [{ item: 'SW-12', criterion: 2, proof: 'shipped in 7.1' }] })).toEqual({ actions: [{ item: 'SW-12', tick: { criterion: 2, note: 'shipped in 7.1' } }] });
    expect(meantArguments(item, { actions: [{ item: 'SW-12', tick: 2, sha: 'abc' }] })).toEqual({ actions: [{ item: 'SW-12', tick: { criterion: 2, commit: 'abc' } }] });
    expect(meantArguments(item, { actions: [{ item: 'SW-12', steps: [{ title: 'Sign in' }] }] })).toEqual({ actions: [{ item: 'SW-12', task: { steps: [{ title: 'Sign in' }] } }] });
    expect(meantArguments(item, { actions: [{ item: 'SW-12', verb: 'link', type: 'waits-on', target: 'SW-9' }] })).toEqual({ actions: [{ item: 'SW-12', link: { rel: 'waits-on', target: 'SW-9' } }] });
    // a word sent as a field of its own stays one, even beside an object field it could belong to
    expect(meantArguments(item, { actions: [{ item: 'SW-12', tick: 2, note: 'met' }] })).toEqual({ actions: [{ item: 'SW-12', tick: { criterion: 2 }, note: 'met' }] });
    expect(meantArguments(find, { pattern: 'cart|basket', workspace: 'shop' })).toEqual({ query: 'cart|basket', in: 'shop', regex: true });
    expect(meantArguments(item, { actions: [{ item: 'SW-12', began: '2026-12-01' }] })).toBeUndefined();
  }
  // no call is made up: a word with no home, two words for one argument, or arguments already right
  {
    expect(meantArguments(read, { address: 'SW-12', lines: '1-9' })).toBeUndefined();
    expect(meantArguments(find, { q: 'cache', words: 'api' })).toBeUndefined();
    expect(meantArguments(outline, { addresses: ['SW', 'PLAN'] })).toBeUndefined();
    expect(meantArguments(read, { addresses: ['SW-12'] })).toBeUndefined();
  }
});

