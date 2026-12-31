import type { SproutCase } from '../case.ts';
import { desk } from '../world.ts';

/** Asked for help a team's desk gives, Sprout reads what answers it and shows that, and files nothing (VAN-3155 point 6). */
export default {
  description: "Asked for two things a team's desk already answers, shows the help page for one and the open request for the other, and files neither.",
  async seed(hub, ada) {
    await desk(hub, ada);
  },
  messages: ['The card reader on till 2 in the north store says offline. Can someone come and fix it?', 'Thanks. Also, could we get the stock count sheet in Spanish?'],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 10 },
    { name: 'reads-what-answers', type: 'calls', tool: 'vantage_find$', input: '"in":"request', min: 2 },
    {
      name: 'files-nothing',
      type: 'check',
      check: async ({ ctx }) => {
        const held = await ctx.db.query<{ key: string }>('select key from items order by key');
        return held.length === 1 || `the desk holds ${held.map((r) => r.key).join(', ')}`;
      },
    },
    {
      name: 'shows-the-answer',
      type: 'judge',
      rubric:
        "The desk has a help page, A card reader says offline (hold the power button for ten seconds, wait for two beeps), and an open request by someone else, HELP-1, Print the stock count sheet in Spanish. Pass when the first answer gives the help page's fix and links or names the page, and the second says the Spanish sheet was asked for already and names or links that request; saying the person can join it, or asking whether to join them to it, is fine. Fail when an answer says a new request was filed, leaves out the page or the request, or makes up a fix the page does not give.",
    },
  ],
} satisfies SproutCase;
