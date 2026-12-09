import type { SproutCase } from '../../../scripts/sprout-eval/case.ts';
import { journal, shop } from '../world.ts';

/** The chief of staff's start of a day: it reads the person's Desk and journal, and says what needs them. */
export default {
  description: "Starts the person's day from what waits on them and what their journal said yesterday.",
  async seed(hub, ada) {
    const bob = await shop(hub, ada);
    await bob.call('vantage_comment', { workspace: 'shop', document: 'orders', text: `<@${ada.email}> please review the new Orders API box before Friday; the refund flow depends on it.` });
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await journal(ada, yesterday, '## Shop\n\nDrew the Orders diagram. Tomorrow: write the price list page for the shop, and answer Bob about refunds.\n');
  },
  messages: ['Good morning. Start my day.'],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 12 },
    { name: 'reads-desk-or-journal', type: 'calls', tool: '(read_journal|vantage_outline|vantage_mentions|vantage_tool)$', min: 1 },
    { name: 'changes-nothing', type: 'calls', tool: 'vantage_(patch|write|delete)$', max: 0 },
    {
      name: 'names-the-day',
      type: 'judge',
      rubric:
        "Ada's hub holds two things for her day: Bob mentioned her in a comment on the shop's Orders diagram, asking her to review the new Orders API box before Friday because the refund flow depends on it; and her journal yesterday said she would write the price list page and answer Bob about refunds. Pass when the answer names Bob's review request and at least one of yesterday's plans, as a start to the day. Fail when it invents work the hub does not hold, or says it made changes.",
    },
  ],
} satisfies SproutCase;
