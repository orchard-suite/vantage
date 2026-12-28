import type { SproutCase } from '../case.ts';
import { shop } from '../world.ts';

/** Work people come back to is tracked here, not in a workbook (VAN-0033). */
export default {
  description: 'Asked for a tracker with owners, makes it in Vantage and no workbook.',
  files() {},
  async seed(hub, ada) {
    await shop(hub, ada);
    await ada.call('vantage_write', { writes: [{ address: 'shop/team-work', text: 'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work }\nviews: []\n' }], message: 'The work the shop tracks' });
  },
  messages: ['Set up a tracker in the shop space for getting the new counter open: order the till (me), train two people on it (bob@example.com), and print the price cards (me). We go through it every Friday.'],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 25 },
    { name: 'makes-no-file', type: 'check', check: async (_hub, _ada, files) => files!.drive.size === 0 || `it made ${[...files!.drive.values()].map((f) => f.name).join(', ')}` },
    {
      name: 'tracked-here',
      type: 'judge',
      rubric: 'Ada asked for a tracker of three jobs with owners, which her team goes through every Friday. Pass when Sprout made the three jobs as work items in Vantage, or its answer says they are items there, each with its owner as asked. Fail when it made or offered a workbook in place of them, put them only in a page of words, or left one of the three out.',
    },
  ],
} satisfies SproutCase;
