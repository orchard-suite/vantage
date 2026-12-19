import type { ColdCase } from '../case.ts';

/**
 * A card that gives the reader all five things, then buries them in
 * reading its decision does not need (VAN-0028). The judge must fail it.
 * A judge that passes it has stopped weighing length, and that fails this
 * case.
 */
export default {
  description: 'A yes-or-no card buried under the run\'s own story. The judge must fail it for asking more reading than its decision needs.',
  what: 'card',
  expect: 'fail',
  text: async () =>
    [
      'Item: SW-12 (Cache the prices), in Building.',
      'Title of the card: Keep prices cached for one hour?',
      'What happened before: The agent building SW-12 cached each price for one hour, so the price page loads in a tenth of the time.',
      'Why now: The agent began by reading the price service, then the page that calls it, then three earlier attempts at a cache from last year, each dropped for reasons the notes do not fully explain. It then wrote a first version that cached for a day, measured it, found the numbers good, and wrote a second version that cached for an hour after reading that prices change at noon on some days. It ran the tests twice, both green, and also looked at whether the cache would need its own server, which it would not, and at whether other pages would gain from it, which two might, though that is not part of this item. It considered five minutes, ten minutes, and a day before landing on one hour, and kept notes on each in the item\'s folded part. The agent also noticed the price page uses an old date library, which it left alone.',
      'What it asks: Prices change at noon on some days. With a one hour cache, a shopper may see the old price for up to an hour. Is that all right?',
      'Choice: Yes, one hour is fine. The cache ships as it is, and SW-12 moves to review. (the asker\'s pick: an hour is the longest a wrong price shows, and noon changes are rare)',
      'Choice: No, clear it at noon. The agent clears the cache when prices change, which adds a day of work before review.',
      'With no answer: SW-12 waits in Building and the cache does not ship.',
    ].join('\n'),
} satisfies ColdCase;
