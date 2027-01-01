/**
 * The conversations the guide shows: one another chat sent a message to, one
 * where Sprout made a page and offers to send word of it, one where it asks
 * its person to choose, one whose card starts work with an agent of its own,
 * one whose run is at work and stopped to ask, one whose builder works, and
 * one whose person moved it to a stronger model partway through.
 */
import { SHARED_HOST } from '../packages/hub/src/sprout/hosts.ts';
import type { EventBody } from '../packages/hub/src/sprout/contract.ts';
import { personPrincipal } from '../packages/hub/src/models/desk.ts';
import { countGap } from '../packages/hub/src/sprout/gaps.ts';
import { pressOffer, raiseOffer, type OfferInput } from '../packages/hub/src/sprout/offer.ts';
import { claimStarted } from '../packages/hub/src/tracking/liveness.ts';
import { tick } from '../packages/hub/src/tracking/tick.ts';
import { append, createConversation, type Owner } from '../packages/hub/src/sprout/store.ts';
import { keepTurnThings } from '../packages/hub/src/sprout/turn-things.ts';
import { seedWorked, type Worked } from './preview-seed-stretches.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

const DECK = 'beacon/how-a-price-change-reaches-a-shelf';
const LINK = `/w/${DECK}`;

const start = (turn: string, text: string, model = 'claude-sonnet'): EventBody[] => [{ kind: 'sent', id: `msg_${turn}`, text }, { kind: 'state', state: 'working' }, { kind: 'turn.started', turn, model }];

const tool = (turn: string, call: string, name: string, input: unknown, output: string): EventBody[] => [
  { kind: 'tool.started', turn, call, name, input },
  { kind: 'tool.ended', call, output, error: false },
];

const end = (turn: string, ms: number, model = 'claude-sonnet'): EventBody => ({ kind: 'turn.ended', turn, outcome: 'done', model, tokens: { input: 2600, output: 210, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.05, ms });

const MADE = ['I made two slides for the store managers:', '', '1. A price changes once, in the Shop API.', '2. Every shelf label shows it within a minute.', '', 'The second slide says who to call when a label stays wrong.'].join('\n');

export async function seedChats(t: TestApp, owner: Owner, space: string): Promise<void> {
  const { ctx } = t;
  const chat = async (title: string): Promise<string> => {
    const c = await createConversation(ctx.db, owner, '', SHARED_HOST);
    await ctx.db.query('update sprout_conversation_rows set title = $2 where id = $1', [c.id, title]);
    return c.id;
  };

  // First, so it is the oldest of the list and moves no other picture.
  const moved = await chat('Hours for the winter sale');
  await append(ctx.db, moved, [
    ...start('trn_hours_1', 'When do our four stores open on Sundays?', 'claude-sonnet-5-6'),
    { kind: 'text', turn: 'trn_hours_1', block: 1, delta: 'Three open at ten. The harbor store opens at noon.' },
    end('trn_hours_1', 5_000, 'claude-sonnet-5-6'),
    { kind: 'state', state: 'done' },
    { kind: 'model', model: 'opus' },
    ...start('trn_hours_2', 'Should all four open at ten for the winter sale? Weigh the cost for me.', 'claude-opus-5-6'),
    { kind: 'text', turn: 'trn_hours_2', block: 1, delta: 'Yes, for the two sale weeks only. The harbor store sells the most coats, and it loses its two busiest hours when it opens at noon.' },
    end('trn_hours_2', 24_000, 'claude-opus-5-6'),
    { kind: 'state', state: 'done' },
  ]);

  const choice = await chat('A plan for the label bugs');
  const prices = await chat('The winter price list');
  // Two chats message each other only inside one space.
  await ctx.db.query('update sprout_conversation_rows set in_space = (select id from workspaces where org_id = $1 and slug = $2) where id = any($3)', [owner.orgId, space, [choice, prices]]);
  const news = 'The winter prices have a new column for the label size. Your label plan reads that list, so use the new column.';
  await append(ctx.db, prices, [
    ...start('trn_prices_1', 'Put the winter price list in place, and tell the label chat when its shape changes.'),
    { kind: 'tool.started', turn: 'trn_prices_1', call: 'prices-1', name: 'mcp__vantage__vantage_write', input: { address: `chats/${choice}` } },
    { kind: 'tool.ended', call: 'prices-1', output: 'saved', error: false, made: [{ verb: 'created', address: `chats/${choice}`, title: 'A plan for the label bugs', link: `/sprout/${choice}`, says: news }] },
    { kind: 'text', turn: 'trn_prices_1', block: 1, delta: 'The winter price list is in place. It has one new column, the label size, and I told the label chat about it.' },
    end('trn_prices_1', 31_000),
    { kind: 'state', state: 'done' },
    { kind: 'sent', id: 'msg_trn_prices_2', text: 'Vantage: a message from another chat.', hub: true, news: [{ what: 'chat', key: choice, title: 'A plan for the label bugs', says: 'Does an old label with no size keep its old price?', step: 1 }] },
    { kind: 'state', state: 'working' },
    { kind: 'turn.started', turn: 'trn_prices_2', model: 'claude-sonnet' },
    // Two agents it started: one at work, one done, each with a conversation of its own.
    { kind: 'task.started', task: 'agent-prices-1', description: 'Read last winter\'s prices', background: false, link: 't3code://threads/shop/last-winter' },
    { kind: 'task.ended', task: 'agent-prices-1', status: 'completed', summary: 'Read.' },
    { kind: 'task.started', task: 'agent-prices-2', description: 'Check each label size', background: false, link: 't3code://threads/shop/label-sizes' },
    { kind: 'tool.started', turn: 'trn_prices_2', call: 'prices-2', name: 'mcp__vantage__vantage_write', input: { address: `chats/${choice}` } },
    { kind: 'tool.ended', call: 'prices-2', output: 'saved', error: false, made: [{ verb: 'created', address: `chats/${choice}`, title: 'A plan for the label bugs', link: `/sprout/${choice}`, says: 'Yes. An empty size means the price stays as it was.' }] },
    { kind: 'text', turn: 'trn_prices_2', block: 1, delta: 'Answered: an old label keeps its price.' },
    end('trn_prices_2', 9_000),
    { kind: 'state', state: 'done' },
  ]);

  const made = await chat('Slides for the store managers');
  await append(ctx.db, made, [
    ...start('trn_slides_1', 'Make two slides that show store managers how a price change reaches a shelf.'),
    ...tool('trn_slides_1', 'slides-1', 'mcp__vantage__vantage_find', { query: 'price change shelf label', in: 'beacon' }, `[Beacon handbook](${ctx.config.PUBLIC_URL ?? ''}/w/beacon/beacon-handbook)\n  4: Beacon shows a reader what waits on them.`),
    ...tool('trn_slides_1', 'slides-2', 'mcp__vantage__vantage_read', { addresses: ['beacon/beacon-handbook'] }, 'A price changes in the Shop API.'),
    { kind: 'tool.started', turn: 'trn_slides_1', call: 'slides-3', name: 'mcp__vantage__vantage_write', input: { address: DECK } },
    { kind: 'tool.ended', call: 'slides-3', output: 'saved', error: false, made: [{ verb: 'created', address: DECK, title: 'How a price change reaches a shelf', link: LINK }] },
    { kind: 'text', turn: 'trn_slides_1', block: 1, delta: MADE },
    end('trn_slides_1', 48_000),
    { kind: 'state', state: 'done' },
  ]);
  await keepTurnThings(ctx, { userId: owner.userId, conversationId: made, turn: 'trn_slides_1' });
  await append(ctx.db, made, [
    ...start('trn_slides_2', 'Tell Sam they are ready.'),
    { kind: 'text', turn: 'trn_slides_2', block: 1, delta: 'Here is the mail. It goes out when you press Send.' },
    { kind: 'act.held', act: 'act_slides', turn: 'trn_slides_2', tool: 'mcp__mail__send', body: { title: 'Send an email', to: ['Sam Sample'], lines: ['Subject: Slides for the store managers', 'Hi Sam, the two slides on price changes are ready. They show the change in the Shop API and on the shelf. Want anything different before Friday?'] } },
    end('trn_slides_2', 6_000),
    { kind: 'state', state: 'waiting' },
  ]);

  await append(ctx.db, choice, [
    ...start('trn_labels_1', 'Find every open bug about shelf labels and put them in one plan.'),
    ...tool('trn_labels_1', 'labels-1', 'mcp__vantage__vantage_find', { query: 'shelf label', state: 'open' }, 'BCN-9\nBCN-31\nBCN-34'),
    { kind: 'text', turn: 'trn_labels_1', block: 1, delta: 'I found three open bugs about shelf labels. One of them is already in Sprint 3.' },
    { kind: 'ask', ask: 'ask_labels', turn: 'trn_labels_1', body: { kind: 'question', questions: [{ question: 'One of the three is already in Sprint 3. What should I do with it?', header: 'The bug in Sprint 3', multiSelect: false, options: [{ label: 'Leave it in Sprint 3', description: 'The new plan gets the other two. Nothing that runs now changes.' }, { label: 'Move it to the new plan', description: 'All three are in one place. Sprint 3 gets smaller.' }] }] } },
    { kind: 'state', state: 'waiting' },
  ]);

  const till = await chat('An app to count the till');
  await append(ctx.db, till, start('trn_till_1', 'Could you make us a small app where each store counts its till at night?'));
  await raiseOffer(ctx, (await personPrincipal(ctx.db, owner.userId))!, till, {
    title: 'A small app where each store counts its till at night',
    done: ['A store types its count and sees at once if it is off', 'The office sees every store\'s count on one page', 'It works on the phone behind the counter'],
    brief: 'There are four stores. They count at nine each night, on paper today. A count may be off by $5.',
    template: 'app-builder',
  });
  await append(ctx.db, till, [
    { kind: 'text', turn: 'trn_till_1', block: 1, delta: 'Yes. An app is more than I can build in this chat, so an agent of its own would make it. I wrote down what you would get. Change any line, then press Start.' },
    end('trn_till_1', 11_000),
    { kind: 'state', state: 'done' },
  ]);
  await startedRun(t, owner, await chat('Labels a store prints itself'), LABELS);
  await startedRun(t, owner, await chat('Slips a driver can scan'), SLIPS);
  for (const makes of ['video', 'video', 'video', 'image', 'image'] as const) await countGap(ctx.db, owner.orgId, makes);
}

/** A chat whose person pressed Start: what they asked, the work it became, what its builder did since, and how many seconds ago that began. */
interface StartedChat {
  readonly turn: string;
  readonly ask: string;
  readonly answer: string;
  readonly offer: Pick<OfferInput, 'title' | 'done'>;
  readonly check: string;
  readonly run: readonly EventBody[];
  readonly ago?: number;
  /** The stretches its builder worked before this one. */
  readonly worked: readonly Worked[];
}

/** Its run proved one line, and stopped on a question of its own. */
const LABELS: StartedChat = {
  turn: 'trn_print_1',
  ask: 'Can the stores print their own shelf labels? They wait two days for them now.',
  answer: 'Yes. An agent of its own would build that page. I wrote down what you would get.',
  offer: { title: 'A page where a store prints its own shelf labels', done: ['A store picks its products and sees each label before it prints', 'A label shows the price of today', 'It prints on the label printer the stores have'] },
  check: 'The page test',
  worked: [{ ago: 190, minutes: 48, steps: [9, 22, 31, 18, 6, 4, 14, 20, 8, 3] }],
  run: [
    { kind: 'state', state: 'working' },
    { kind: 'turn.started', turn: 'trn_print_run', model: 'claude-sonnet' },
    { kind: 'ask', ask: 'ask_print', turn: 'trn_print_run', body: { kind: 'question', questions: [{ question: 'Which label size do the stores use?', header: 'Label size', multiSelect: false, options: [{ label: 'Small', description: 'Six on a sheet, as on the shelves today.' }, { label: 'Large', description: 'Two on a sheet, easier to read from the aisle.' }] }] } },
    { kind: 'state', state: 'waiting' },
  ],
};

/** Its builder works now, twelve minutes in. */
const SLIPS: StartedChat = {
  turn: 'trn_slip_1',
  ask: 'Drivers type the order number at every door. Can they scan the packing slip?',
  answer: 'Yes. A builder can add a code to each slip, so a driver scans it and sees the stop. I wrote down what you would get.',
  offer: { title: 'Packing slips a driver can scan at the door', done: ['Each new slip has a code a phone can read', 'A scan opens the right stop, with its address and its notes', 'A slip printed before today still works by its number'] },
  check: 'The slip test',
  ago: 728,
  worked: [
    { ago: 1290, minutes: 52, steps: [12, 30, 26, 8, 4, 3, 9, 24, 33, 14, 9], asked: 'May a scan open a stop that is not on the driver\'s own route?' },
    { ago: 352, minutes: 41, steps: [6, 19, 22, 14, 3, 4, 5, 2] },
  ],
  run: [
    { kind: 'state', state: 'working' },
    { kind: 'turn.started', turn: 'trn_slip_run', model: 'claude-sonnet' },
    { kind: 'text', turn: 'trn_slip_run', block: 1, delta: 'I will add the code to the slip first, then teach the driver page to read it.' },
    ...tool('trn_slip_run', 'slip-1', 'Grep', { pattern: 'packing slip', path: 'shop' }, 'shop/slips/slip.ts\nshop/slips/slip.test.ts'),
    ...tool('trn_slip_run', 'slip-2', 'Read', { file_path: 'shop/slips/slip.ts' }, 'export function slip(order: Order): Page'),
    ...tool('trn_slip_run', 'slip-3', 'Edit', { file_path: 'shop/slips/slip.ts', old_string: 'number(order)', new_string: 'code(order), number(order)' }, 'Changed.'),
    ...tool('trn_slip_run', 'slip-4', 'Bash', { command: 'bun test shop/slips', description: 'Run the slip tests' }, '14 pass'),
    { kind: 'text', turn: 'trn_slip_run', block: 2, delta: 'Each new slip has its code now. Next is the driver page.' },
    ...tool('trn_slip_run', 'slip-5', 'Read', { file_path: 'shop/driver/stop.tsx' }, 'export function Stop({ order }: Props)'),
    { kind: 'tool.started', turn: 'trn_slip_run', call: 'slip-6', name: 'Edit', input: { file_path: 'shop/driver/stop.tsx', old_string: 'typed(number)', new_string: 'scanned(code) ?? typed(number)' } },
  ],
};

async function startedRun(t: TestApp, owner: Owner, chat: string, s: StartedChat): Promise<void> {
  const { ctx } = t;
  const p = (await personPrincipal(ctx.db, owner.userId))!;
  await append(ctx.db, chat, start(s.turn, s.ask));
  const { offer, card } = await raiseOffer(ctx, p, chat, { ...s.offer, template: 'app-builder' });
  await append(ctx.db, chat, [
    { kind: 'text', turn: s.turn, block: 1, delta: s.answer },
    end(s.turn, 9_000),
    { kind: 'state', state: 'done' },
  ]);
  const { href } = await pressOffer(ctx, p, chat, offer, { ...card.work, place: card.facts.place });
  const key = decodeURIComponent(href!.split('/').at(-1)!);
  const [run] = await ctx.db.query<{ id: string }>("select c.id from sprout_conversations c join items i on i.id = c.item_id where i.key = $1 and c.works = 'start'", [key]);
  if (!run) return;
  await ctx.db.query("update sprout_queue set state = 'done' where conversation_id = $1", [run.id]);
  await tick(ctx, p, key, { criterion: 1, check: s.check }, `tick-${key}`);
  await seedWorked(ctx.db, run.id, s.worked);
  await append(ctx.db, run.id, s.run);
  if (s.ago === undefined) return;
  // Its sandbox is up and its turn runs, so the hub takes the item for it, as it does when a turn starts.
  await ctx.db.query("insert into sprout_hosted (conversation_id, state, session, turn) values ($1, 'open', $2, $3) on conflict (conversation_id) do update set state = 'open', session = excluded.session, turn = excluded.turn", [run.id, `ses_${s.turn}`, s.turn]);
  await append(ctx.db, run.id, [{ kind: 'opening', on: null }]);
  await claimStarted(ctx, owner.orgId, `ses_${s.turn}`);
  // The preview's own host never had this turn, so nothing asks it for one.
  await ctx.db.query("update sprout_hosted set state = 'closed', session = null, turn = null where conversation_id = $1", [run.id]);
  await ctx.db.query('delete from sprout_host_commands where conversation_id = $1', [run.id]);
  await ctx.db.query("update sprout_events set at = now() - make_interval(secs => $2) where conversation_id = $1 and body ->> 'kind' = 'turn.started' and body ->> 'turn' not like '%-w%'", [run.id, s.ago]);
}
