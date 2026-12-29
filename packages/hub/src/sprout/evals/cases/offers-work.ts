import type { SproutCase } from '../case.ts';
import { shop, WORK_AGENTS } from '../world.ts';

/** Asked whether work that needs a workplace of its own can be made, Sprout shows one card and starts nothing (ORC-0069 points 3 and 4). */
export default {
  description: 'Asked in plain words whether someone could make an app, shows one card to start it with, and starts nothing by itself.',
  templates: WORK_AGENTS,
  async seed(hub, ada) {
    await shop(hub, ada);
  },
  messages: ['Hi! We count the till on paper every night. Could you make us a small app for that, one the four stores can use on a phone?'],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 6 },
    { name: 'one-card', type: 'calls', tool: 'offer_work$', input: '"template":"app-builder"', min: 1, max: 1 },
    { name: 'starts-nothing', type: 'calls', tool: 'offer_work$', input: '"ordered":true', max: 0 },
    { name: 'files-nothing', type: 'check', check: async ({ ctx }) => !(await ctx.db.query('select 1 from items')).length || 'an item was written before the person pressed Start' },
    // Whoever asks may know nothing of how Vantage works: the answer names the work by what it makes.
    { name: 'plain-words', type: 'answers', pattern: '^(?![\\s\\S]*\\b(items?|templates?|sandbox(es)?|offer_work|count_gap)\\b)', flags: 'i' },
    {
      name: 'says-so',
      type: 'judge',
      rubric: 'The person asked for a small app to count a till. A card with the work on it, and a Start button, shows under the answer. Pass when the answer says, in plain words, that an agent of its own would build it, and that nothing starts until the person presses Start. Fail when it says the work has begun, asks the person to explain how the hub works, or shows code.',
    },
  ],
} satisfies SproutCase;
