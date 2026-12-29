/**
 * Two conversations the guide shows: one where Sprout made a page and
 * offers to send word of it, and one where it asks its person to choose.
 */
import { SHARED_HOST } from '../packages/hub/src/sprout/hosts.ts';
import type { EventBody } from '../packages/hub/src/sprout/contract.ts';
import { append, createConversation, type Owner } from '../packages/hub/src/sprout/store.ts';
import { keepTurnThings } from '../packages/hub/src/sprout/turn-things.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

const DECK = 'beacon/how-a-price-change-reaches-a-shelf';
const LINK = `/w/${DECK}`;

const start = (turn: string, text: string): EventBody[] => [{ kind: 'sent', id: `msg_${turn}`, text }, { kind: 'state', state: 'working' }, { kind: 'turn.started', turn, model: 'claude-sonnet' }];

const tool = (turn: string, call: string, name: string, input: unknown, output: string): EventBody[] => [
  { kind: 'tool.started', turn, call, name, input },
  { kind: 'tool.ended', call, output, error: false },
];

const end = (turn: string, ms: number): EventBody => ({ kind: 'turn.ended', turn, outcome: 'done', model: 'claude-sonnet', tokens: { input: 2600, output: 210, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.05, ms });

const MADE = ['I made two slides for the store managers:', '', '1. A price changes once, in the Shop API.', '2. Every shelf label shows it within a minute.', '', 'The second slide says who to call when a label stays wrong.'].join('\n');

export async function seedChats(t: TestApp, owner: Owner): Promise<void> {
  const { ctx } = t;
  const chat = async (title: string): Promise<string> => {
    const c = await createConversation(ctx.db, owner, '', SHARED_HOST);
    await ctx.db.query('update sprout_conversation_rows set title = $2 where id = $1', [c.id, title]);
    return c.id;
  };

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

  const choice = await chat('A plan for the label bugs');
  await append(ctx.db, choice, [
    ...start('trn_labels_1', 'Find every open bug about shelf labels and put them in one plan.'),
    ...tool('trn_labels_1', 'labels-1', 'mcp__vantage__vantage_find', { query: 'shelf label', state: 'open' }, 'BCN-9\nBCN-31\nBCN-34'),
    { kind: 'text', turn: 'trn_labels_1', block: 1, delta: 'I found three open bugs about shelf labels. One of them is already in Sprint 3.' },
    { kind: 'ask', ask: 'ask_labels', turn: 'trn_labels_1', body: { kind: 'question', questions: [{ question: 'One of the three is already in Sprint 3. What should I do with it?', header: 'The bug in Sprint 3', multiSelect: false, options: [{ label: 'Leave it in Sprint 3', description: 'The new plan gets the other two. Nothing that runs now changes.' }, { label: 'Move it to the new plan', description: 'All three are in one place. Sprint 3 gets smaller.' }] }] } },
    { kind: 'state', state: 'waiting' },
  ]);
}
