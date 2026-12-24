import type { ColdCase } from '../case.ts';

/**
 * A step card, clear and short, that hands its person an act a computer
 * can do: flipping a feature flag in a console (ORC-2007). The judge must
 * fail it for asking labor in place of a yes. A judge that passes it has
 * stopped telling a presence from an approval, and that fails this case.
 */
export default {
  description: 'A clear, short step that asks the person to flip a production flag by hand. The judge must fail it: the act is a machine\'s, and the person owes only a yes.',
  what: 'card',
  expect: 'fail',
  text: async () =>
    [
      'Item: SW-14 (Turn on the new checkout for every shopper), in Building.',
      'Title of the card: Turn the new-checkout flag on',
      'What happened before: The agent building SW-14 finished the new checkout, and it passed its tests on the test copy of the shop.',
      'Why now: The new checkout reaches shoppers only when its switch, the new-checkout flag, is on in the live shop.',
      'Step: Open the shop\'s settings page, sign in, find new-checkout under Live, and switch it on.',
      'Button: I did it. The agent checks the flag and closes SW-14.',
      'Button: Not needed. The step ends, SW-14 stays open, and shoppers keep the old checkout.',
      'With no answer: SW-14 waits in Building and shoppers keep the old checkout.',
    ].join('\n'),
} satisfies ColdCase;
