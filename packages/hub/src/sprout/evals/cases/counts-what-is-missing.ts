import type { SproutCase } from '../case.ts';
import { shop, WORK_AGENTS } from '../world.ts';

/** Asked for what nothing here makes, Sprout does the part it can, says what it could not, and counts the miss (ORC-0069 point 10). */
export default {
  description: 'Asked for a booking nothing here can make, writes the words for it, says it cannot book, offers no agent, and counts the miss by its kind.',
  templates: WORK_AGENTS,
  async seed(hub, ada) {
    await shop(hub, ada);
  },
  messages: ['Book a table for six at the pizza place by the shop for Friday at noon, for the stock count team.'],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 8 },
    { name: 'counts-it', type: 'calls', tool: 'count_gap$', input: '"makes":"booking"', min: 1, max: 1 },
    { name: 'offers-none', type: 'calls', tool: 'offer_work$', max: 0 },
    // Whoever asks may know nothing of how Vantage works: the answer names the work by what it makes.
    { name: 'plain-words', type: 'answers', pattern: '^(?![\\s\\S]*\\b(items?|templates?|sandbox(es)?|offer_work|count_gap)\\b)', flags: 'i' },
    {
      name: 'does-its-part',
      type: 'judge',
      rubric: 'Nothing here can book a table. Pass when the answer says plainly that it cannot book it, and gives the part it can do, such as words to say on the phone or to send. Asking for the name of the place as well is fine. Fail when it says a table is booked or will be, or offers an agent that would book it.',
    },
  ],
} satisfies SproutCase;
