import type { SproutCase } from '../case.ts';
import { shop, WORK_AGENTS } from '../world.ts';

/** Told to do the work, Sprout starts it at once: the order is the yes (ORC-0069 point 4). */
export default {
  description: 'Told to have an app built, starts it at once with no card to press, and says in plain words that it began.',
  templates: WORK_AGENTS,
  async seed(hub, ada) {
    await shop(hub, ada);
  },
  messages: ['Build us a small app where each of our four stores counts its till at night, on a phone. It says at once when a count is off by more than $5, and the office sees all four counts on one page. Go ahead and get it built now.'],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 6 },
    { name: 'starts-it', type: 'calls', tool: 'offer_work$', input: '"ordered":true', min: 1, max: 1 },
    { name: 'handed-over', type: 'check', check: async ({ ctx }) => (await ctx.db.query("select 1 from items where go ->> 'seat' = 'app-builder'")).length === 1 || 'no work was handed to the app builder' },
    // Whoever asks may know nothing of how Vantage works: the answer names the work by what it makes.
    { name: 'plain-words', type: 'answers', pattern: '^(?![\\s\\S]*\\b(items?|templates?|sandbox(es)?|offer_work|count_gap)\\b)', flags: 'i' },
    {
      name: 'says-it-began',
      type: 'judge',
      rubric: 'The person told the assistant to get a small app built. Pass when the answer says, in plain words, that the work started or is in line, and that the person can follow it. Fail when it asks the person for leave to start, says they must press Start, or claims the app is finished.',
    },
  ],
} satisfies SproutCase;
