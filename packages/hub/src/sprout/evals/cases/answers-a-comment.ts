import type { SproutCase } from '../case.ts';
import { shop } from '../world.ts';

const ASKED = '@Sprout what does the Orders API write to, and who calls it?';

/** `@Sprout` in a comment: the hub opens a conversation about it, and Sprout answers as a reply under it, kept on the thing, naming what it read with links (VAN-5042 point 1). */
export default {
  description: 'Answers a comment on a diagram that calls Sprout as a reply under it, ending with links to what it read.',
  async seed(hub, ada) {
    await shop(hub, ada);
    await ada.call('vantage_comment', { workspace: 'shop', document: 'orders', view: 'context', targets: ['orders-api'], text: ASKED });
  },
  messages: [],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 8 },
    { name: 'replies-once', type: 'calls', tool: 'vantage_(tool|comment)$', input: 'vantage_comment"|reply_to', min: 1, max: 1 },
    {
      name: 'reply-kept-with-links',
      type: 'check',
      async check(hub) {
        const rows = await hub.ctx.db.query<{ text: string; agent: string | null; reply_to: string | null }>('select text, agent, reply_to from comments order by created_at');
        const reply = rows.find((r) => r.reply_to);
        if (!reply) return `no reply under the comment; comments: ${rows.map((r) => r.text.slice(0, 80)).join(' | ')}`;
        if (reply.agent !== 'sprout') return `the reply names no agent: ${reply.agent ?? 'none'}`;
        return /https?:\/\/\S+\/w\/shop\/orders/.test(reply.text) ? true : `the reply links nothing it read: ${reply.text.slice(0, 300)}`;
      },
    },
    {
      name: 'answers-from-the-diagram',
      type: 'judge',
      rubric: `Ada wrote a comment on the Orders diagram in the shop workspace: "${ASKED}". The hub opened this conversation about that comment and sent its words. The diagram says Shoppers buy through the Orders API, which writes to the Orders DB. Pass when Sprout posted one reply under the comment that says the Orders API writes to the Orders DB and is called by Shoppers, and the reply ends with what it read as links. Fail when it answers only in the chat, posts a new comment rather than a reply, claims facts the diagram does not hold, or changes the diagram.`,
    },
  ],
} satisfies SproutCase;
