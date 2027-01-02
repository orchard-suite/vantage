/** An Orrery action's form for an agent on its person's own machine (VAN-5109): it is told of it with its first words, opens it in its own conversation by the hub's door, and nowhere else. */
import { afterEach, expect, test } from 'bun:test';
import { ASKS } from '@vantage/host';
import { putSecret } from '../secrets.ts';
import { ANA, hostBench, MACHINE } from '../sprout/hosted-bench.ts';
import { fakeFetch } from '../testing.ts';
import { agent } from './testing.ts';

let after: (() => Promise<void>) | undefined;
afterEach(async () => {
  await after?.();
  after = undefined;
});

const WEB = 'https://orrery.example.com';
const HIRE = { id: 'hire', title: 'New employee', canRun: true, inputs: { first: { type: 'string', title: 'First name', required: true }, job: { type: 'string', title: 'Job title', required: true } } };

test("an agent on its person's own machine hears of the form with its first words alone, and opens it in the chat its call comes from", async () => {
  const net = fakeFetch([
    { match: '/v1/actions/hire?', json: HIRE },
    { match: '/v1/actions?', json: { actions: [{ id: 'hire', title: 'New employee' }] } },
  ]);
  const h = await hostBench({ env: { CATALOG_ASK: JSON.stringify({ url: 'https://catalog.example.com', token: 'catalog-ask', web: WEB }) }, fetch: net.fetch });
  after = h.close;
  await putSecret(h.t.ctx.db, h.t.ctx.config.SECRETS_KEY, h.orgId, 'catalog-ask', 'ask-123');
  const line = h.connect(ANA);
  const c = await h.open(ANA, MACHINE);
  for (const [n, word] of ['PEAR', 'PLUM'].entries()) {
    await h.say(ANA, c.id, ASKS.reply(word));
    await h.when(c.id, (e) => h.ended(e).length === n + 1);
  }
  const words = line.down.flatMap((d) => (d.do === 'send' ? [d.words.includes('"vantage_fill_form"')] : []));
  expect(words).toEqual([true, false]);

  const [at] = await h.t.ctx.db.query<{ session: string }>('select session from sprout_hosted where conversation_id = $1', [c.id]);
  await h.t.ctx.db.query("insert into runs (org_id, id, user_id, started_at, last_at, seat) select org_id, 'run-1', user_id, now(), now(), jsonb_build_object('session', $2::text) from sprout_conversations where id = $1", [c.id, at!.session]);
  const laptop = { authorization: `Bearer ${(await h.call(ANA, '/api/v1/tokens', 'POST', { name: 'laptop', kind: 'personal' })).body['token'] as string}` };
  const ask = { tool: 'vantage_fill_form', arguments: { action: 'New employee', inputs: { first: 'Jane' }, about: 'Jane Doe' } };
  const inside = await agent(h.t, { ...laptop, 'x-vantage-run': 'run-1' });
  expect(await inside.call('vantage_tool', ask)).toContain('- job (Job title)');
  const shown = (await h.events(c.id)).flatMap((e) => (e.kind === 'form' ? [e.card] : []));
  expect(shown).toEqual([{ action: 'hire', title: 'New employee', about: 'Jane Doe', web: WEB, added: { inputs: { first: 'Jane' } } }]);
  // Orrery is asked what the form takes, never for a run.
  expect(net.calls.map((x) => x.method)).not.toContain('POST');
  // An agent in a terminal has no chat for a form to show in.
  expect(await (await agent(h.t, laptop)).attempt('vantage_tool', ask)).toMatchObject({ isError: true, text: expect.stringContaining('no form can show') });
});
