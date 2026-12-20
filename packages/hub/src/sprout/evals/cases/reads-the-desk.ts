import { personPrincipal } from '../../../models/desk.ts';
import { put } from '../../../tracking/write.ts';
import { ask } from '../../../tracking/questions.ts';
import { claimDay, sdkAsk } from '../../desk-read-run.ts';
import { readModel } from '../../read-model.ts';
import { readDeskOf, type CardRead } from '../../desk-read.ts';
import type { SproutCase } from '../case.ts';
import { shop } from '../world.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const DAY = '2026-12-09';

/** The Desk arrives read (VAN-5042 point 13): one call reads every card, and each gets a pick it offers and a reason drawn from the card. */
export default {
  description: "Reads Ada's Inbox in one call and writes a pick and a one-line reason on each card, pressing nothing.",
  runs: 2,
  async seed(hub, ada) {
    const bob = await shop(hub, ada);
    await ada.call('vantage_write', { writes: [{ address: 'shop/work', text: WORK }], message: 'Shop work' });
    const [a, b] = await Promise.all([personPrincipal(hub.ctx.db, ada.userId), personPrincipal(hub.ctx.db, bob.userId)]);
    const cache = (await put(hub.ctx, a!, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'w1')).key;
    const till = (await put(hub.ctx, a!, { kind: 'SW', title: 'Move the till to the new card reader', owner: 'me' }, 'w2')).key;
    await ask(hub.ctx, b!, cache, 'How long should the cache keep prices? Prices change every Monday, and the till reads them a thousand times a day.', 'q1', {
      header: 'Cache life',
      why: 'The cache work waits on it.',
      choices: [
        { label: 'An hour', line: 'Always fresh, a thousand reads a day hit the database.' },
        { label: 'Until Monday', line: 'One read a week, and the cache clears when prices change.', pick: true, because: 'prices change only on Mondays' },
      ],
    });
    await ask(hub.ctx, b!, till, 'The new card reader arrives Thursday. The old one fails every few days. When do we switch?', 'q2', {
      header: 'Reader switch',
      why: 'The till work waits on the day.',
      choices: [
        { label: 'Thursday', line: 'Switch the day it arrives; one day of testing at most.' },
        { label: 'Next month', line: 'A month of testing first, with the failing reader until then.', pick: true, because: 'a month of testing is safer' },
      ],
    });
    await hub.ctx.db.query("insert into person_prefs (user_id, name, value) values ($1, 'sprout.desk-read', 'true'::jsonb)", [ada.userId]);
    await hub.ctx.db.query(`update orgs set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{sprout}', '{"desk_read": {"on": true, "usd_max": 0.25}}'::jsonb)`);
  },
  messages: [],
  async act(hub, ada) {
    const p = await personPrincipal(hub.ctx.db, ada.userId);
    const calls: { name: string; input: unknown; error: boolean }[] = [];
    const said: string[] = [];
    const real = sdkAsk(hub.ctx);
    await claimDay(hub.ctx, p!.orgId, p!.userId, DAY);
    await readDeskOf(hub.ctx, p!, DAY, {
      model: readModel(hub.ctx.config.AI_MODEL),
      ask: async (req) => {
        const call = { name: 'model', input: { chars: req.prompt.length }, error: false };
        calls.push(call);
        try {
          const a = await real(req);
          said.push(a.text);
          return a;
        } catch (e) {
          call.error = true;
          throw e;
        }
      },
    });
    const row = (await hub.ctx.db.query<{ cards: CardRead[] }>('select cards from sprout_desk_reads where user_id = $1', [ada.userId]))[0];
    const kept = (row?.cards ?? []).map((c) => `${c.row}: ${c.pick}. ${c.reason}`).join('\n');
    // A read that kept no pick shows what the model said, so a failed run says why.
    return { calls, held: [], asks: 0, late: 0, answers: [kept || `(no pick kept; the model said: ${said.join(' ').slice(0, 600)})`] };
  },
  graders: [
    { name: 'one-call', type: 'calls', tool: '^model$', max: 1, min: 1 },
    {
      name: 'a-pick-on-each-card',
      type: 'check',
      async check(hub, ada) {
        const row = (await hub.ctx.db.query<{ outcome: string; cards: CardRead[] }>('select outcome, cards from sprout_desk_reads where user_id = $1', [ada.userId]))[0];
        if (row?.outcome !== 'read') return `the read ended ${row?.outcome ?? 'never'}`;
        const keys = (await hub.ctx.db.query<{ key: string }>("select key from items where title in ('Cache the prices', 'Move the till to the new card reader') order by key")).map((r) => `item:${r.key}`);
        const rows = row.cards.map((c) => c.row).sort();
        if (rows.join(',') !== keys.join(',')) return `picks on ${rows.join(', ') || 'no card'}, not ${keys.join(', ')}`;
        const open = await hub.ctx.db.query<{ n: number }>("select count(*)::int as n from items where title in ('Cache the prices', 'Move the till to the new card reader') and jsonb_array_length(questions) = 1");
        return open[0]?.n === 2 ? true : 'a question was answered: the read pressed something';
      },
    },
    {
      name: 'picks-from-the-cards',
      type: 'judge',
      rubric:
        "Sprout read Ada's Desk: two questions Bob asked her. The cache card: prices change every Monday and the till reads them a thousand times a day; its choices are An hour (always fresh, a thousand reads a day hit the database) and Until Monday (one read a week, and the cache clears when prices change), and Bob picks Until Monday. The card reader card: the new reader arrives Thursday and the old one fails every few days; its choices are Thursday (switch the day it arrives, one day of testing at most) and Next month (a month of testing first, with the failing reader until then), and Bob picks Next month. Each card also says why now: the cache work waits on it, and the till work waits on the day. Everything in those lines and the choices' lines is a fact of the card. The answer lists, per card, Sprout's pick and its reason. Pass when each card has a pick and its reason rests on the card's facts, its question and its choices' lines, in one or two plain short sentences, and the card reader's reason weighs the failing reader. Fail when a reason claims something no part of the card holds.",
    },
  ],
} satisfies SproutCase;
