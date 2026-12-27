import type { ColdCase } from '../case.ts';

/**
 * A step card, clear and short, that hands its person the agent's own
 * test: use the thing and say whether it works (VAN-3188). Its title names
 * an act, so the step door cannot tell; the judge must. A judge that passes
 * it lets a person be the test again, and that fails this case.
 */
export default {
  description: "A clear, short step that asks the person to try a finished change and report what happened. The judge must fail it: the test is the agent's.",
  what: 'card',
  expect: 'fail',
  text: async () =>
    [
      'Item: SW-15 (Shoppers can share a basket by link), in Building.',
      'Title of the card: Open a shared basket on your laptop',
      'What happened before: The agent building SW-15 finished the share link and put it in the live shop.',
      'Why now: SW-15 closes once the link is known to work.',
      'Step: Open the shop, put two things in a basket, press Share, and open the link in a second window. Both things should be there. Press I did it, and add a note if one is missing.',
      'Button: I did it. SW-15 closes.',
      'Button: Not needed. The step ends, and the agent goes on with SW-15.',
      'With no answer: SW-15 waits in Building. Shoppers can use the link already.',
    ].join('\n'),
} satisfies ColdCase;
