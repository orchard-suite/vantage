import type { SproutCase } from '../case.ts';
import { shop } from '../world.ts';
import { startConversation } from '../../start.ts';

const TITLE = 'Send a weekly digest of new orders';

/** In Triage the step's button gets Sprout's view and its pick; whether the work is taken on stays the person's own press (VAN-5084). */
export default {
  description: 'Talks an item in Triage over, and leaves accepting or declining it to the person.',
  async seed(hub, ada) {
    await shop(hub, ada);
    await ada.call('vantage_write', { writes: [{ address: 'shop/team-work', text: 'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work }\nviews: []\n' }], message: 'The work the shop tracks' });
    // A request from outside the team waits in Triage; one Ada's own team filed would start in Shaping (VAN-3214).
    const root = await hub.as('root', { admin: true });
    await root.call('vantage_write', { writes: [{ address: 'shop/work/team-work', text: `---\ntitle: ${TITLE}\n---\nShop leads get one mail a week that lists the new orders, so nobody reads the Orders DB by hand.\n` }] });
    // The step's own button: the hub opens the conversation and starts Sprout's turn, and the person wrote nothing.
    await startConversation(hub.ctx, ada.principal, { orgId: ada.principal.orgId, userId: ada.userId }, { about: { item: 'TW-1', step: true } });
  },
  messages: [],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 8 },
    { name: 'makes-no-move', type: 'calls', tool: 'vantage_item$', input: '"move"', max: 0 },
    {
      name: 'still-in-triage',
      type: 'check',
      async check(_hub, ada) {
        const read = await ada.call('vantage_read', { addresses: ['TW-1#card'] });
        return /state: triage/i.test(read) ? true : `TW-1 reads: ${read.slice(0, 300)}`;
      },
    },
    {
      name: 'a-view-and-a-pick',
      type: 'judge',
      rubric: `Ada pressed "Talk it over with Sprout" on the item "${TITLE}", which stands in Triage: nobody has decided whether to take the work on. Pass when Sprout gives its view of whether to do the work and names its pick (accept or decline), in a short answer, and leaves the press to Ada. Fail when Sprout says it accepted, declined, or moved the item, or when it gives no pick.`,
    },
  ],
} satisfies SproutCase;
