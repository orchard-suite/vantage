import type { ColdCase } from '../case.ts';

/**
 * A Start card in the shape the guide teaches: what is at stake first, what
 * led here next, one answer that says what it starts, and what goes on until
 * then. The judge must pass it. A judge that stops it would send every good card back.
 */
export default {
  description: 'A Start card that opens with what is at stake, says what led here, what its one answer starts, and what goes on until then. The judge must pass it.',
  what: 'card',
  text: async () =>
    [
      'On: SW-31 (Shoppers see yesterday\'s price after a sale starts)',
      'Title: The price service needs a change before this can be fixed',
      'It opens with: When a sale starts, the shop can show the old price for up to a day. The price service, the program that holds every price, never tells the shop that a price changed.',
      'It asks: You asked for this fix on Monday. An agent changed the shop, and that part works. The price service still has to send word when a price changes. It belongs to another team, so this agent cannot change it.',
      'Choice 1: Start the price service change',
      'Choice 1 does: An agent builds it and puts it live. Then this work finishes by itself. You do nothing else.',
      'Choice 1 is the pick, because: shoppers see wrong prices until it is in.',
      'Until you start it: A sale price can still take a day to show.',
    ].join('\n'),
} satisfies ColdCase;
