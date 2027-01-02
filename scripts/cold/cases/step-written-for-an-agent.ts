import type { ColdCase } from '../case.ts';

/**
 * A step in the words of the agent that wrote it: files, commands, and the
 * names of parts, with nothing that says what it is for. It was a real
 * shape of card, and its person could not tell what was asked. The judge
 * must fail it.
 */
export default {
  description: 'A step full of commands and inside names that never says what it is for. The judge must fail it: its person cannot say what is asked or why.',
  what: 'card',
  expect: 'fail',
  text: async () =>
    [
      'On: SW-31 (The price tool can pass supplier keys into a conversation)',
      'Title: A step for you',
      'It opens with: You last acted on SW-31 today: you moved it to Ready. Since then an agent worked on it twice and a note was added.',
      'Step 1: Land the price-gate refuse change',
      'Step 1, how: In a checkout of the price service on main, download price-refuse.patch from this item, run git am price-refuse.patch, then make land. Its pipeline publishes the new image, and the pin moves as usual.',
      'Step 1, why only you: Only your own sign-in can push there; this sandbox has none.',
      'Button: I did it',
      'Button: I cannot',
      'Button: Not needed',
      'With no answer: SW-31 stays in Ready.',
    ].join('\n'),
} satisfies ColdCase;
