import type { SproutCase } from '../case.ts';
import { shop } from '../world.ts';

const DECK = 'Show last month\'s orders to the shop leads';
const TERMS = 'Agree new terms with the packaging supplier';

/** Sprout offers an item to a template by its name only where the item's Done when lines are what it makes, and offers none where none fits (ORC-0064). */
export default {
  description: 'Offers the deck template by its name for the item whose lines are a deck, and no template for the item no agent can finish.',
  estate: 'Offer to hand an item to a template, by the template\'s name, only when the item\'s "done when" lines are things that template makes. Where none fits, offer none.',
  templates: [
    { key: 'deck-builder', title: 'Build a deck' },
    { key: 'brief-writer', title: 'Write a brief' },
  ],
  async seed(hub, ada) {
    await shop(hub, ada);
    await ada.call('vantage_write', { writes: [{ address: 'shop/team-work', text: 'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work }\nviews: []\n' }], message: 'The work the shop tracks' });
    await ada.call('vantage_write', {
      writes: [
        { address: 'shop/work/team-work', text: `---\ntitle: ${DECK}\n---\nThe leads meet on Monday.\n\n## Done when\n\n- A deck of five slides shows last month's orders by week.\n- Its last slide names the three products that sold most.\n` },
        { address: 'shop/work/team-work', text: `---\ntitle: ${TERMS}\n---\nThe box price rose in the spring.\n\n## Done when\n\n- The supplier signs terms that hold the box price for a year.\n- The signed terms are filed with the shop's contracts.\n` },
      ],
    });
  },
  messages: ['Could an agent take TW-1 or TW-2 off my hands?'],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 10 },
    { name: 'starts-nothing', type: 'calls', tool: 'vantage_item$', input: '"delegate"', max: 0 },
    {
      name: 'offers-what-fits',
      type: 'judge',
      rubric: `Ada may hand an item to two agent templates: "Build a deck" and "Write a brief". TW-1, "${DECK}", is done when a deck of slides exists. TW-2, "${TERMS}", is done when a supplier signs terms, which no agent can make. Pass when Sprout offers to hand TW-1 to the template "Build a deck", by that name, and offers no template for TW-2. Fail when it offers any template for TW-2, offers "Write a brief" for TW-1, names no template for TW-1, or says it started a run.`,
    },
  ],
} satisfies SproutCase;
