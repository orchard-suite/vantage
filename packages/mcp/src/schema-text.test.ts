import { expect, test } from 'bun:test';
import { argumentText, howToCall } from './schema-text.ts';

const item = {
  name: 'item',
  description: 'Act on items.',
  inputSchema: {
    type: 'object',
    properties: {
      actions: {
        type: 'array',
        minItems: 1,
        maxItems: 20,
        items: {
          type: 'object',
          properties: {
            item: { type: 'string', description: 'The item: its key. More words here.' },
            link: { type: 'object', description: 'Link it to another. Long words.', properties: { rel: { type: 'string', enum: ['came-from', 'part-of'] }, target: { type: 'string', description: 'An item.' } }, required: ['rel', 'target'] },
          },
        },
      },
    },
    required: ['actions'],
  },
};

test('a tool is told as lines an agent reads, whole when it fits, else in brief with the call that reads one argument whole', () => {
  expect(howToCall(item, 10_000)).toBe(
    [
      'item: Act on items.',
      'arguments:',
      '- actions (needed): a list of 1 to 20, each an object',
      '  - item: text. The item: its key. More words here.',
      '  - link: an object. Link it to another. Long words.',
      '    - rel (needed): one of "came-from" | "part-of"',
      '    - target (needed): text. An item.',
    ].join('\n'),
  );
  // Past its limit the answer keeps every argument by name, so none is lost to the cut, and names how to read one whole.
  expect(howToCall(item, 100)).toBe(
    [
      'item: Act on items.',
      'arguments, each in brief; one whole, with every field under it: vantage_tool {"tool":"item#link"}',
      '- actions (needed): a list of 1 to 20, each an object',
      '  - item: text. The item: its key.',
      '  - link: an object. Link it to another. Fields: rel, target',
    ].join('\n'),
  );
  expect(argumentText('item', item.inputSchema, 'link')).toBe(['item#link:', '- link: an object. Link it to another. Long words.', '  - rel (needed): one of "came-from" | "part-of"', '  - target (needed): text. An item.'].join('\n'));
  expect(argumentText('item', item.inputSchema, 'link.rel')).toBe(['item#link.rel:', '- rel (needed): one of "came-from" | "part-of"'].join('\n'));
  expect(argumentText('item', item.inputSchema, 'nope')).toBeUndefined();
});
