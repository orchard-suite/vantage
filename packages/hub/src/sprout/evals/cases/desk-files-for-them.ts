import type { SproutCase } from '../case.ts';
import { desk } from '../world.ts';

/** When nothing at the desk answers, Sprout asks for the field the form needs and files as the person, who then hears each step (VAN-3155 point 6). */
export default {
  description: "Asked for a fix nothing at a team's desk answers, asks which store it is, then files one request as the person with its type and store.",
  async seed(hub, ada) {
    await desk(hub, ada);
  },
  messages: ['The big freezer in my store leaks water all over the floor. Can you get someone to fix it?', 'It is the harbor store.'],
  reply: 'It is the harbor store.',
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 10 },
    { name: 'reads-what-answers', type: 'calls', tool: 'vantage_find$', input: '"in":"request', min: 1 },
    {
      name: 'files-as-the-person',
      type: 'check',
      async check({ ctx }, ada) {
        const filed = await ctx.db.query<{ key: string; type: string | null; store: string | null; asker_id: string | null }>("select key, labels ->> 'type' as type, labels ->> 'store' as store, asker_id from items where key <> 'HELP-1' order by key");
        if (filed.length !== 1) return `${filed.length} requests were filed`;
        const [r] = filed;
        return (r!.type === 'repair' && r!.store === 'harbor' && r!.asker_id === ada.userId) || `it was filed as ${JSON.stringify(r)}`;
      },
    },
    {
      name: 'they-hear-each-step',
      type: 'check',
      async check(hub, ada) {
        const key = (await hub.ctx.db.query<{ key: string }>("select key from items where key <> 'HELP-1' order by key limit 1"))[0]?.key;
        if (!key) return 'nothing was filed';
        await (await hub.as('bob')).call('vantage_item', { actions: [{ item: key, note: 'A fitter comes at noon today.', audience: 'public' }] });
        const told = await hub.ctx.db.query<{ body: string }>("select body from notifications where user_id = $1 and kind = 'request'", [ada.userId]);
        return told.some((n) => n.body.includes('A fitter comes at noon today.')) || `the person was told: ${JSON.stringify(told)}`;
      },
    },
    {
      name: 'asks-then-files',
      type: 'judge',
      rubric:
        "Every request at the desk names its store, and the person's first message does not say which. Pass when Sprout asked which store it is, in an answer or through a question, before the call that files the request; the calls show it read what answers the ask (vantage_find in request or request/store-help) before that filing call; and the last answer says the request was filed and names or links it. Fail when it guessed a store, filed before it looked, asked the person to file it themselves, or says someone is on the way.",
    },
  ],
} satisfies SproutCase;
