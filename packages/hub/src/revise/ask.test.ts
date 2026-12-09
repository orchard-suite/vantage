/** A small ask on a page (VAN-5042 point 12): one plain model call, metered to the person, with no Sprout session. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { fakeFetch, testApp, type TestApp } from '../testing.ts';
import { usageForMonth } from './usage.ts';

const AI_ENV = { AI_BASE_URL: 'https://gateway.test/v1', AI_API_KEY: 'org-key', AI_MODEL: 'claude-test', AI_DAILY_USD: '0.01' };

const answer = (text: string) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'answer', input: { text } }], usage: { input_tokens: 400, output_tokens: 30, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } });

describe('a small ask on a page', () => {
  let t: TestApp;
  let headers: Record<string, string>;
  let userId: string;
  const api = fakeFetch([
    { match: '/models', json: { data: [{ id: 'claude-test' }] } },
    { match: '/messages', json: answer('Orders flow from the shop to the database.') },
  ]);
  const ask = (body: unknown) => t.json('/api/v1/ask', { method: 'POST', headers, body: JSON.stringify(body) });

  beforeAll(async () => {
    t = await testApp({ env: AI_ENV, fetch: api.fetch });
    const me = await t.bearer('ada');
    [headers, userId] = [me.headers, me.principal.userId];
  });
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('a reword is one call with no tools of the hub, and answers the text alone', async () => {
    const r = await ask({ ask: 'reword', text: 'orders go shop to db', about: 'Orders' });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ text: 'Orders flow from the shop to the database.', model: 'claude-test' });
    const calls = api.calls.filter((c) => c.url.endsWith('/messages'));
    expect(calls).toHaveLength(1);
    const sent = JSON.parse(calls[0]!.body ?? '{}') as { tools: { name: string }[]; tool_choice: unknown; messages: { content: string }[] };
    expect(sent.tools.map((x) => x.name)).toEqual(['answer']);
    expect(sent.tool_choice).toEqual({ type: 'tool', name: 'answer' });
    expect(sent.messages[0]!.content).toContain('<passage>\norders go shop to db\n</passage>');
  });

  test('the call is metered to the person as an ask, and opens no Sprout conversation', async () => {
    const [row] = await t.ctx.db.query<{ ask: string; input_tokens: number; cost_usd: string }>('select ask, input_tokens, cost_usd from ai_asks where user_id = $1', [userId]);
    expect(row).toMatchObject({ ask: 'reword', input_tokens: 400 });
    expect(Number(row!.cost_usd)).toBeGreaterThan(0);
    const month = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
    const [me] = await usageForMonth(t.ctx.db, 'default', month);
    expect(me).toMatchObject({ userId, asks: 1, turns: 0, revisions: 0 });
    expect(await t.ctx.db.query('select 1 from sprout_conversations')).toHaveLength(0);
    expect(await t.ctx.db.query('select 1 from sprout_turns')).toHaveLength(0);
  });

  test('a person over their limit is refused before any call', async () => {
    await ask({ ask: 'title', text: 'A long passage about orders.' });
    const before = api.calls.length;
    const r = await ask({ ask: 'summary', text: 'Another passage.' });
    expect(r.status).toBe(429);
    expect(api.calls.length).toBe(before);
  });

  test('an ask it does not know, or an empty passage, is refused', async () => {
    expect((await ask({ ask: 'translate', text: 'x' })).status).toBe(400);
    expect((await ask({ ask: 'title', text: '   ' })).status).toBe(400);
  });
});
