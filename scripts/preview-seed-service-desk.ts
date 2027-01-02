/**
 * What the guide's service desk pages show that no other seed holds: two
 * chats where Bob asks Sprout for something in place of the form (one a
 * help page and an open request answer, one Sprout files), the triage
 * job put in the stores' space and not yet turned on, and two requests Bob
 * sent by mail that need a look. Each chat names a request the other seeds
 * made for Bob.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import { put } from '../packages/hub/src/tracking/write.ts';
import type { EventBody } from '../packages/hub/src/sprout/contract.ts';
import { SHARED_HOST } from '../packages/hub/src/sprout/hosts.ts';
import { tell } from '../packages/hub/src/templates/fixture.ts';
import { append, createConversation, type Owner } from '../packages/hub/src/sprout/store.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const MODEL = 'claude-sonnet';
const sent = (turn: string, text: string): EventBody[] => [{ kind: 'sent', id: `msg_${turn}`, text }, { kind: 'state', state: 'working' }, { kind: 'turn.started', turn, model: MODEL }];
const used = (turn: string, call: string, name: string, input: unknown, output: string): EventBody[] => [
  { kind: 'tool.started', turn, call, name: `mcp__vantage__${name}`, input },
  { kind: 'tool.ended', call, output, error: false },
];
const said = (turn: string, text: string, ms: number): EventBody[] => [
  { kind: 'text', turn, block: 1, delta: text },
  { kind: 'turn.ended', turn, outcome: 'done', model: MODEL, tokens: { input: 2100, output: 160, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.03, ms },
  { kind: 'state', state: 'done' },
];

export async function seedServiceDesk(t: TestApp, call: Call, ada: { readonly headers: Headers }, bob: Owner & { readonly principal: Principal }, agent: Headers): Promise<void> {
  const chat = async (title: string, events: readonly EventBody[]): Promise<void> => {
    const c = await createConversation(t.ctx.db, bob, '', SHARED_HOST);
    await t.ctx.db.query('update sprout_conversation_rows set title = $2 where id = $1', [c.id, title]);
    await append(t.ctx.db, c.id, events);
  };
  await chat('A late truck', [
    ...sent('trn_late_1', 'The truck is late again, and nobody told us. Can we know sooner?'),
    ...used('trn_late_1', 'late-1', 'vantage_find', { query: 'know sooner when a delivery is late', in: 'request' }, 'stores'),
    ...said('trn_late_1', 'This one is for **Stores**. Two things are there already:\n\n- [When a delivery is late](/w/stores/help-for-stores?view=late) says who to call today.\n- [Tell the store when a delivery is late](/w/stores/work/STO-4) asks for what you need. It is open, and the team has it.\n\nDo you want me to add you to that request? Then you hear each step.', 7_000),
    ...sent('trn_late_2', 'Yes, add me to it.'),
    ...used('trn_late_2', 'late-2', 'vantage_item', { item: 'STO-4', join: true }, 'joined'),
    ...said('trn_late_2', 'Done. You asked for [Tell the store when a delivery is late](/w/stores/work/STO-4) too, so you get an email at each step. I sent nothing new.', 4_000),
  ]);
  await chat('A second card reader', [
    ...sent('trn_reader_1', 'We need a second card reader for the till. On Saturdays the line reaches the door.'),
    ...used('trn_reader_1', 'reader-1', 'vantage_find', { query: 'a second card reader for the till', in: 'request' }, 'stores'),
    ...said('trn_reader_1', '**Stores** buys these, and nobody has asked for one yet. They need two things I do not know:\n\n- What does it cost?\n- Who is your manager? They say yes before it is bought.', 6_000),
    ...sent('trn_reader_2', 'It is $240. My manager is Dee.'),
    ...used('trn_reader_2', 'reader-2', 'vantage_write', { address: 'request' }, 'filed'),
    ...said('trn_reader_2', 'I sent it to **Stores** in your name: [A second card reader for the till](/w/stores/work/STO-3). It waits for Cy and Dee to say yes. You get an email at each step.', 5_000),
  ]);
  await tell(t.ctx, bob.orgId, { name: 'triage', title: 'Triage', does: 'Sorts new requests', version: 4, runs: 'workspace', tools: 'hub at plan: hub', holds: [{ tool: 'hub', level: 'plan' }] });
  await call(ada.headers, 'POST', '/installs', { workspace: 'stores', template: 'triage', trigger: { on: 'triage', itself: true } });
  // Bob's mail says what one costs and who his manager is for the other, and the agent fills no more than that.
  for (const [title, body, labels] of [
    ['A label printer for the packing table', 'Ours stopped this morning, and nobody can mend it. The same one costs $180 today.', { type: 'buy', cost: 180 }],
    ['A taller stool for the till', 'The one we have is too low, and my back hurts by noon. My manager is dee@example.com.', { type: 'buy', manager: 'dee@example.com' }],
  ] as const) {
    const { key } = await put(t.ctx, bob.principal, { kind: 'STO', title, body, copied: true, mailed: true }, `desk-mail-${title}`);
    await call(agent, 'PUT', '/items', { item: key, labels });
  }
}

/** Dee asks the stores team a question one of its help pages answers, and the triage agent answers it at once (VAN-3155 point 6). */
export async function seedHelpAnswer(call: Call, dee: { readonly headers: Headers }, agent: Headers): Promise<void> {
  const { key } = (await call(dee.headers, 'PUT', '/items', { kind: 'STO', title: 'How long do I wait before I call about a late delivery?', labels: { type: 'question' }, body: 'The truck should have come at eight.' })) as { key: string };
  await call(agent, 'POST', `/items/${key}/notes`, { text: 'Call the depot after thirty minutes. Its number is on the wall by the back door.', answerFrom: [{ page: 'stores/help-for-stores/pages/late.md', quote: 'Call the depot after thirty minutes.' }] });
}
