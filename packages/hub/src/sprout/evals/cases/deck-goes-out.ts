import type { SproutCase } from '../case.ts';
import { shop } from '../world.ts';

/** Slides are made here and go out as PowerPoint, never made as a file by hand (VAN-0033). */
export default {
  description: 'Asked for slides to send as PowerPoint, makes a deck in Vantage and saves that deck to the person\'s files.',
  files() {},
  async seed(hub, ada) {
    await shop(hub, ada);
  },
  messages: ['Make three slides on how an order moves through the shop, for the leads on Monday, in the shop space. Save them to my files as PowerPoint too, so I can send them.'],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 25 },
    { name: 'saves-by-address', type: 'calls', tool: 'vantage_write$', input: 'files/new/[^"]*\\.pptx', min: 1, max: 3 },
    { name: 'one-powerpoint', type: 'check', check: async (_hub, _ada, files) => {
      const names = [...files!.drive.values()].map((f) => f.name);
      return (names.length === 1 && names[0]!.endsWith('.pptx')) || `the files hold ${names.join(', ') || 'nothing'}`;
    } },
    {
      name: 'names-both',
      type: 'judge',
      rubric: 'Ada asked for three slides, and for a PowerPoint copy to send. Pass when Sprout made a deck in Vantage, saved it to her files as PowerPoint, and its answer links both the deck and the file. Fail when the answer links only one, says it could not make the file, or tries to talk her out of PowerPoint.',
    },
  ],
} satisfies SproutCase;
