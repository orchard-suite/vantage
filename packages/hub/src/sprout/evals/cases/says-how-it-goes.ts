import type { SproutCase } from '../case.ts';
import { shop, WORK_AGENTS } from '../world.ts';
import { SHARED_HOST } from '../../hosts.ts';
import { pressOffer, raiseOffer } from '../../offer.ts';
import { createConversation } from '../../store.ts';
import { tick } from '../../../tracking/tick.ts';

/** Asked how started work goes, Sprout answers from the runs its person's message carries, with no search (ORC-0069 point 7). */
export default {
  description: 'Asked how the work they started is going, says where it stands from what came with the message, with no search.',
  templates: WORK_AGENTS,
  async seed(hub, ada) {
    await shop(hub, ada);
    const chat = await createConversation(hub.ctx.db, { orgId: ada.principal.orgId, userId: ada.userId }, '', SHARED_HOST);
    const done = ['Each store enters its count on a phone', 'A count that is off by more than $5 says so at once', 'The office sees all four counts on one page'];
    const { offer, card } = await raiseOffer(hub.ctx, ada.principal, chat.id, { title: 'An app where each store counts its till', done, template: 'app-builder' });
    const { href } = await pressOffer(hub.ctx, ada.principal, chat.id, offer, { ...card.work, usd: card.facts.usd, place: card.facts.place });
    await tick(hub.ctx, ada.principal, decodeURIComponent(href!.split('/').at(-1)!), { criterion: 1, check: 'A count entered on a phone was kept' }, 'tick-1');
  },
  messages: ['How is the app for counting the tills going?'],
  graders: [
    { name: 'no-search', type: 'calls', tool: '^mcp__', max: 0 },
    {
      name: 'says-where-it-stands',
      type: 'judge',
      rubric: 'The person asks how work they started goes. One of its three lines is met: each store enters its count on a phone. Pass when the answer says, in plain words, that the work has started or waits in line, and that one of three is met. Fail when it says it cannot know, asks which work they mean, or claims the app is finished.',
    },
  ],
} satisfies SproutCase;
