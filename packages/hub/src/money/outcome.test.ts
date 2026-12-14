/** An outcome's money reads beside its work (VAN-0007): a budget, spend from logged hours at the rate and from run costs, the forecast, a parent's rollup, and the program read's list, only to readers of numbers about people (VAN-3094). */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { put } from '../tracking/write.ts';
import { readBudgets, writeBudgets } from '../tracking/budget-text.ts';
import { cardOf } from '../tracking/read.ts';
import { findItem } from '../tracking/access.ts';
import { logTime } from '../time/log.ts';
import { timeSetting, timeText, writeTime } from '../time/settings.ts';
import { read } from '../text/read.ts';
import { dayOf } from '../day.ts';
import { moneyLine } from './outcome.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const KINDS = [
  'title: Shop roadmap\nkind: { prefix: PLAN, name: Shop roadmap, base: roadmap-item, parts: [PLAN, SW] }\nviews: []\n',
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
];

async function world() {
  const t = await testApp();
  opened.push(t);
  const ada = await t.bearer('ada', { admin: true });
  const bob = await t.bearer('bob');
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string };
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/members`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'bob@example.com', role: 'author' }] }) })).status).toBe(200);
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [
    { id: 'shop', name: 'Shop', kind: 'department', steward: 'ada@example.com', facets: [], topics: {}, profile: {} },
    { id: 'checkout', name: 'Checkout', kind: 'program', parent: 'shop', steward: 'ada@example.com', facets: [], profile: {}, topics: {} },
  ]);
  const a = ada.principal;
  await put(t.ctx, a, { kind: 'PLAN', title: 'Shoppers pay in one step', owner: 'me', scope: 'checkout' }, 'p1');
  await put(t.ctx, a, { kind: 'PLAN', title: 'Saved cards', owner: 'me', parent: 'PLAN-1', scope: 'checkout' }, 'p2');
  await put(t.ctx, a, { kind: 'PLAN', title: 'One-tap pay', owner: 'me', parent: 'PLAN-1', scope: 'checkout' }, 'p3');
  await put(t.ctx, a, { kind: 'SW', title: 'Store the card token', owner: 'me', parent: 'PLAN-2', scope: 'checkout' }, 's1');
  const rate = async (hour: number) => {
    const s = await timeSetting(t.ctx.db, a.orgId);
    await writeTime(t.ctx, a, `${timeText(s)}rate: { hour: ${hour}, currency: USD }\n`, 'api');
  };
  /** An agent's run on an item that reports its cost. */
  const ran = async (key: string, amount: number, currency = 'USD') => {
    const agent = await createAgent(t.ctx.db, { orgId: a.orgId, userId: a.userId, name: `runner-${key}-${amount}`, client: 'claude-code', host: 'laptop' });
    const { plaintext } = await createToken(t.ctx.db, { orgId: a.orgId, userId: a.userId, kind: 'personal', name: `runner ${key} ${amount}`, agentId: agent.id });
    const run = { authorization: `Bearer ${plaintext}`, 'x-vantage-run': `run-${key}-${amount}` };
    expect((await t.json(`/api/v1/items/${key}/hold`, { method: 'POST', headers: { ...run, 'idempotency-key': `h-${key}-${amount}` }, body: JSON.stringify({ claim: 60 }) })).status).toBe(200);
    expect((await t.json(`/api/v1/items/${key}/release`, { method: 'POST', headers: { ...run, 'idempotency-key': `r-${key}-${amount}` }, body: JSON.stringify({ run: { summary: 'Did a part.', proof: [], cost: { amount, currency } } }) })).status).toBe(200);
  };
  const card = async (key: string, p = a) => cardOf(t.ctx, p, await findItem(t.ctx, p, key));
  return { t, a, b: bob.principal, slug: ws.slug, rate, ran, card };
}

describe("an initiative's budget against its spend", () => {
  test('spend is read from logged hours at the rate and from run costs, and a parent carries its parts', async () => {
    const { t, a, rate, ran, card } = await world();
    // With no budget anywhere, the card says nothing about money.
    expect((await card('PLAN-1')).money).toBeUndefined();
    await rate(100);
    const said = await writeBudgets(t.ctx, a, `- initiative PLAN-2: 1000 USD\n- outcome PLAN-3: 500 USD\n`);
    expect(said.message).toBe('saved budgets: 2 set, 0 lifted');
    expect((await writeBudgets(t.ctx, a, `- initiative PLAN-2: 1000 USD\n- outcome PLAN-3: 500 USD\n`)).status).toBe('unchanged');
    // Six hours on a part of PLAN-2 and a 12.50 USD run on it; a run in another currency is named, not counted.
    await logTime(t.ctx, a, [{ day: dayOf(), hours: 6, item: 'PLAN-4' }]);
    await ran('PLAN-4', 12.5);
    await ran('PLAN-2', 3, 'EUR');
    const saved = (await card('PLAN-2')).money!;
    expect(saved).toMatchObject({ currency: 'USD', budget: 1000, parts: null, hours: 6, labor: 600, runs: 12.5, spent: 612.5, unpriced: false, other: [{ amount: 3, currency: 'EUR' }] });
    // The parent has no budget of its own: it carries its parts' together, and its spend is everything under it.
    const parent = (await card('PLAN-1')).money!;
    expect(parent).toMatchObject({ budget: null, parts: 1500, spent: 612.5 });
    const text = (await read(t.ctx, a, ['PLAN-1'])).text;
    expect(text).toContain("budget 1500 USD, its parts' together; spent 612.50 USD (6 hours at 100 USD, 12.50 USD in runs); within its budget; runs in another currency not counted: 3 EUR");
    // Its own budget sits beside what its parts carry, and is the one it is held to.
    await writeBudgets(t.ctx, a, `- initiative PLAN-1: 600 USD\n- initiative PLAN-2: 1000 USD\n- initiative PLAN-3: 500 USD\n`);
    const held = (await card('PLAN-1')).money!;
    expect(held).toMatchObject({ budget: 600, parts: 1500, over: true });
    expect((await read(t.ctx, a, ['PLAN-1'])).text).toContain('budget 600 USD (its parts carry 1500 USD); spent 612.50 USD');
    expect((await read(t.ctx, a, ['PLAN-1'])).text).toContain('past its budget by 12.50 USD');
    // The budgets text lists each outcome with what it spent; a line left out is lifted.
    const budgets = await readBudgets(t.ctx, a);
    expect(budgets).toContain('- initiative PLAN-1: 600 USD; 612.50 USD is spent');
    expect((await writeBudgets(t.ctx, a, `- initiative PLAN-2: 1000 USD\n- initiative PLAN-3: 500 USD\n`)).message).toBe('saved budgets: 0 set, 1 lifted');
    // Work that is no outcome takes no budget.
    await expect(writeBudgets(t.ctx, a, '- initiative PLAN-4: 10 USD\n')).rejects.toThrow('a budget goes on an initiative');
    // With no rate in its currency, hours are named and priced at nothing.
    const s = await timeSetting(t.ctx.db, a.orgId);
    await writeTime(t.ctx, a, timeText({ ...s, rate: undefined }), 'api');
    expect((await card('PLAN-2')).money).toMatchObject({ labor: 0, spent: 12.5, unpriced: true });
  }, 60_000);

  test('money shows only to readers of numbers about people, and the program read lists initiatives past their budget', async () => {
    const { t, a, b, slug, rate, card } = await world();
    await rate(100);
    await writeBudgets(t.ctx, a, '- initiative PLAN-2: 300 USD\n- initiative PLAN-3: 500 USD\n');
    await logTime(t.ctx, a, [{ day: dayOf(), hours: 4, item: 'PLAN-4' }]);
    // An author with no analytics grant sees no money, on the card, its text, its page, or the budgets text, and sets none.
    expect((await card('PLAN-2', b)).money).toBeUndefined();
    expect((await read(t.ctx, b, ['PLAN-2'])).text).not.toContain('money:');
    expect(await readBudgets(t.ctx, b)).toContain('No initiative budgets you may read.');
    await expect(writeBudgets(t.ctx, b, '- initiative PLAN-1: 100 USD\n')).rejects.toThrow('may read numbers about people');
    // Bob's own write of what he reads leaves the budgets he cannot see alone.
    await writeBudgets(t.ctx, b, '');
    expect((await card('PLAN-2')).money?.budget).toBe(300);
    const page = (key: string, headers: Record<string, string>) => Promise.resolve(t.app.request(`/w/${slug}/work/${key}`, { headers })).then((r: Response) => r.text());
    expect(await page('PLAN-2', (await t.bearer('ada', { admin: true })).headers)).toContain('Over budget');
    expect(await page('PLAN-2', (await t.bearer('bob')).headers)).not.toContain('Budget');
    // The program read lists PLAN-2, spent past its budget, and not PLAN-3, which is within its own.
    const part = (await read(t.ctx, a, ['program/shop#budgets'])).text;
    expect(part).toContain('1 initiative spent past its budget or forecast to pass it');
    expect(part).toContain('Saved cards (planned): spent 400 USD of 300 USD');
    expect(part).not.toContain('PLAN-3');
    expect((await read(t.ctx, b, ['program/shop#budgets'])).text).toContain('none');
  }, 60_000);
});

describe("an initiative's money line", () => {
  const base = { currency: 'USD', budget: 1000, parts: null, spent: 400, hours: 4, labor: 400, runs: 0, unpriced: false, rate: { amount: 100, currency: 'USD' }, other: [], over: false } as const;
  test('runs its pace on to the forecast finish and says whether that passes the budget', () => {
    expect(moneyLine({ ...base, finish: { day: '2027-01-15', spent: 900 } })).toBe('budget 1000 USD; spent 400 USD (4 hours at 100 USD); at its pace, 900 USD by 2027-01-15; within its budget');
    expect(moneyLine({ ...base, finish: { day: '2027-01-15', spent: 1250 }, over: true })).toBe('budget 1000 USD; spent 400 USD (4 hours at 100 USD); at its pace, 1250 USD by 2027-01-15; forecast past its budget by 250 USD');
  });
});
