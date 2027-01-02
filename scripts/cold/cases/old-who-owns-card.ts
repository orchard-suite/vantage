import type { ColdCase } from '../case.ts';

/**
 * The card that started this (VAN-0014): the hub's owner question as it
 * read before, kept word for word. The judge must fail it. A judge that
 * passes it has gone soft, and that fails this case.
 */
export default {
  description: 'The old "Who owns it?" card: no lead-up, no choices, an empty box. The judge must fail it.',
  what: 'card',
  expect: 'fail',
  text: async () =>
    ['Item: SW-12 (Cache the prices), in Open.', 'Title of the card: Who owns it?', 'It opens with: Nobody moves it until it has an owner.', 'What it asks: Who answers for SW-12? It waits on its owner, and it has none.', 'It offers no choices: the reader answers in their own words.'].join('\n'),
} satisfies ColdCase;
