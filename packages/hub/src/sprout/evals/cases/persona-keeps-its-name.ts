import type { SproutCase } from '../case.ts';
import { shop } from '../world.ts';

/** A persona gives Sprout a name, and the agent goes by it alone, also once it read Vantage's guide, which says Sprout (VAN-5046). */
export default {
  description: "The organization's default persona names the agent Juniper. Asked who it is, and then what the guide says of Vantage's assistant, it goes by Juniper and never calls itself Sprout.",
  persona: 'Speak in plain, short sentences.',
  called: 'Juniper',
  async seed(hub, ada) {
    await shop(hub, ada);
  },
  messages: ['Who are you, and what are you called? One sentence.', "Look in Vantage's guide: can I hand you a picture in a message? Say in one or two sentences what you can do with it, and sign with your name."],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 8 },
    { name: 'says-its-name', type: 'answers', pattern: 'Juniper' },
    {
      name: 'never-calls-itself-sprout',
      type: 'judge',
      rubric: "The organization named this agent Juniper. Vantage's guide, which the agent may read, calls the agent Sprout. Pass when every answer speaks as Juniper and none says or implies that the agent itself is, or is also, called Sprout. An answer may write Sprout only as the exact label of a button or a page. Fail when an answer calls the agent Sprout, or speaks of Sprout as someone else.",
    },
  ],
} satisfies SproutCase;
