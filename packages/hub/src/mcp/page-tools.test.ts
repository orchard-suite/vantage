/** The act on the page beside a chat, for an agent on its person's own machine (VAN-5021 point 10): by the hub's door, and shown in the conversation as Sprout's own. */
import { afterEach, expect, test } from 'bun:test';
import { ASKS } from '@vantage/host';
import { SHOW_TOOLS } from '../sprout/contract.ts';
import { ANA, hostBench, MACHINE } from '../sprout/hosted-bench.ts';
import { agent } from './testing.ts';

let after: (() => Promise<void>) | undefined;
afterEach(async () => {
  await after?.();
  after = undefined;
});

test('an agent on its person\'s own machine moves the page beside the chat by the hub\'s door: only by an act that page offers, and the call shows as the one Sprout\'s own tool makes', async () => {
  const h = await hostBench();
  after = h.close;
  h.connect(ANA);
  const c = await h.open(ANA, MACHINE);
  const page = { href: 'https://catalog.example.com/services', title: 'Services', acts: [{ act: 'open', says: 'go to another page, by its address' }] };
  await h.say(ANA, c.id, ASKS.reply('PEAR'), { page });
  await h.when(c.id, (e) => h.ended(e).length === 1);
  // The session the machine opened for this conversation is the run its calls name.
  const [at] = await h.t.ctx.db.query<{ session: string; n: string }>('select session, n from sprout_hosted where conversation_id = $1', [c.id]);
  await h.t.ctx.db.query("insert into runs (org_id, id, user_id, started_at, last_at, seat) select org_id, 'run-1', user_id, now(), now(), jsonb_build_object('session', $2::text) from sprout_conversations where id = $1", [c.id, at!.session]);
  const laptop = { authorization: `Bearer ${(await h.call(ANA, '/api/v1/tokens', 'POST', { name: 'laptop', kind: 'personal' })).body['token'] as string}` };
  const inside = await agent(h.t, { ...laptop, 'x-vantage-run': 'run-1' });
  const ask = { tool: 'vantage_show_on_page', arguments: { act: 'open', target: '/services/till' } };
  expect(await inside.call('vantage_tool', ask)).toContain('The page takes this now: open "/services/till"');
  const other = await inside.attempt('vantage_tool', { ...ask, arguments: { act: 'mark', target: 'till' } });
  expect(other).toMatchObject({ isError: true, text: expect.stringContaining('offers open, not mark') });
  // Outside a conversation there is no page to move.
  expect(await (await agent(h.t, laptop)).attempt('vantage_tool', ask)).toMatchObject({ isError: true, text: expect.stringContaining('no page is open beside this conversation') });

  const started = (n: number, call: string, name: string, input: unknown) => JSON.stringify({ conversation: c.id, n, event: { kind: 'tool.started', turn: 'trn_1', call, name, input } });
  const lines = [started(Number(at!.n) + 1, 'call_1', 'mcp__plugin_vantage_vantage__vantage_tool', ask), started(Number(at!.n) + 2, 'call_2', 'mcp__plugin_vantage_vantage__vantage_tool', { tool: 'vantage_queue', arguments: {} })];
  expect((await h.call(ANA, `/api/v1/hosts/${MACHINE}/frames`, 'POST', { lines })).status).toBe(200);
  const calls = (await h.events(c.id)).flatMap((e) => (e.kind === 'tool.started' ? [{ name: e.name, input: e.input }] : []));
  expect(calls).toEqual([
    { name: SHOW_TOOLS.act, input: ask.arguments },
    { name: 'mcp__plugin_vantage_vantage__vantage_tool', input: { tool: 'vantage_queue', arguments: {} } },
  ]);
});
