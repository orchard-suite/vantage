/** Summarize with Sprout: words are kept with the facts they were written from, so nobody reads words from facts they may not see, a kept summary is never shown once the facts moved, and no number the facts lack is ever shown. */
import { expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { findItem } from '../tracking/access.ts';
import { erase } from '../tracking/admin.ts';
import { fileStep } from '../tracking/step-ask.ts';
import { link, put } from '../tracking/write.ts';
import { summaryFacts } from './summary-facts.ts';
import { summaryPass } from './summary.ts';
import type { Written } from './summary-words.ts';
import { todoOf } from '../web/item-todo.ts';

const kind = (prefix: string, name: string): string => `title: ${name}\nkind: { prefix: ${prefix}, name: ${name}, base: work-item, parts: [${prefix}] }\nviews: []\n`;
const SPROUT_ENV = { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token', AI_MODEL: 'claude-test' };

const shop = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const bo = await t.bearer('bo');
  const post = async (path: string, body: unknown, method = 'POST') => expect((await t.json(`/api/v1${path}`, { method, headers: ada.headers, body: JSON.stringify(body) })).status).toBeLessThan(300);
  for (const [name, prefix] of [['Shop', 'SHP'], ['Vault', 'VLT']] as const) {
    await post('/workspaces', { name });
    await post(`/workspaces/${name.toLowerCase()}/documents`, { yaml: kind(prefix, `${name} work`) });
  }
  await post('/workspaces/shop/members', { members: [{ who: 'bo@example.com', role: 'viewer' }] }, 'PUT');
  await put(t.ctx, ada.principal, { kind: 'SHP', title: 'The till shows the price', body: 'Clerks guess prices.\n\n## Done when\n- A clerk reads the price.\n- A shopper reads the price.' }, 'p1');
  await put(t.ctx, ada.principal, { kind: 'VLT', title: 'Hide the safe code' }, 'p2');
  return { ada, bo };
}, { env: SPROUT_ENV });

const SAID: Written = { lead: 'Clerks stop guessing prices.', stands: '0 of 2 checks are met.', way: '' };

async function open() {
  const t = await shop();
  const made = t.made;
  const prompts: string[] = [];
  const says: Written[] = [];
  const summary = async (who: 'ada' | 'bo', method = 'POST') => (await t.json('/api/v1/items/SHP-1/summary', { method, headers: made[who].headers })).body as { said?: { lead: unknown; stands: unknown }; at?: string; ask?: string };
  const write = () => summaryPass(t.ctx, { model: 'claude-test', ask: async (r) => (prompts.push(r.prompt), { text: JSON.stringify(says.shift() ?? SAID), model: r.model, usage: { input: 9, output: 9, cacheRead: 0, cacheWrite: 0 } }) });
  return { t, ada: made.ada.principal, prompts, says, summary, write };
}

test('two people who open it at once wait on one write, and its words are read again until the item changes', async () => {
  const { t, ada, prompts, summary, write } = await open();
  expect(await summary('ada', 'GET')).toEqual({});
  const [a, b] = [await summary('ada'), await summary('bo')];
  expect(a.ask).toBeString();
  expect(b.ask).toBe(a.ask!);
  expect(await write()).toBe(1);
  const kept = await summary('bo');
  expect(kept.said).toEqual({ lead: ['Clerks stop guessing prices.'], stands: ['0 of 2 checks are met.'] });
  expect(await summary('ada', 'GET')).toEqual(kept);
  expect(prompts).toHaveLength(1);

  await put(t.ctx, ada, { item: 'SHP-1', title: 'The till shows each price' }, 'p3');
  expect(await summary('ada', 'GET')).toEqual({});
  expect((await summary('ada')).ask).toBeString();
});

test('a person who may see less never reads words written from more', async () => {
  const { t, ada, prompts, summary, write } = await open();
  await link(t.ctx, ada, 'SHP-1', { rel: 'waits-on', target: 'VLT-1' }, 'l1');
  await summary('ada');
  await write();
  expect(prompts[0]).toContain('Hide the safe code');
  expect(await summary('bo', 'GET')).toEqual({});
  await summary('bo');
  await write();
  expect(prompts[1]).toContain('The till shows the price');
  expect(prompts[1]).not.toContain('Hide the safe code');
  expect(prompts[1]).not.toContain('VLT-1');
});

test('a number the facts do not give is never shown, and the words leave with the item', async () => {
  const { t, ada, prompts, says, summary, write } = await open();
  says.push({ ...SAID, stands: '1 of 2 checks are met, and 7 are left.' });
  await summary('ada');
  await write();
  expect(prompts[1]).toContain('the number 7 is not in the facts');
  expect((await summary('ada')).said!.stands).toEqual(['0 of 2 checks are met.']);
  await erase(t.ctx, ada, 'SHP-1', 'It held a secret.', 'e1');
  expect(await t.ctx.db.query('select id from item_summaries')).toEqual([]);
});

test('what the reader does names their own steps once, and never a step that is someone else\'s', () => {
  const step = (id: string, title: string, yours: boolean) => ({ id: `q:${id}`, html: `Answer the question on <a href="/${id}">Part ${id}</a>`, dot: 'ask' as const, open: { href: `/${id}`, label: 'Open' }, card: { api: '', id, header: title, text: title, choices: [], multi: false, step: true as const }, ...(yours ? { yours: true as const } : {}) });
  const card = { at: 'epic', pill: { word: 'Ready', look: 'ready' as const }, say: '', rows: [], bar: [] };
  const todo = (steps: ReturnType<typeof step>[]) => todoOf({ agents: undefined, author: true, blockers: { steps } } as unknown as Parameters<typeof todoOf>[0], card as unknown as Parameters<typeof todoOf>[1]);
  expect(todo([step('1', 'Sign in at the store', true), step('2', 'Call the bank', false)])).toBe('One step is yours: <a href="/1">Sign in at the store</a>.');
  expect(todo([step('2', 'Call the bank', false)])).toBe('Nothing right now.');
});

test('an item that waits for a step someone does is never said to wait for an answer', async () => {
  const { t, ada, prompts, summary, write } = await open();
  await fileStep(t.ctx, ada, 'SHP-1', { steps: [{ title: 'Plug in the till', body: 'Use the socket by the door.', needs: 'body', because: 'Only a person in the shop can do it.', blocks: 1, unseen: 'No agent can see a socket.', verify: 'See the till answer.' }] }, 's1');
  await summary('ada');
  await write();
  expect(prompts[0]).toContain('It waits for a person to do its open step.');
  expect(prompts[0]).not.toMatch(/waits for an answer|A question is open/);
  // The epic it is a part of says the same of it, to whoever reads it.
  await put(t.ctx, ada, { kind: 'SHP', title: 'Open the shop' }, 'e1');
  await put(t.ctx, ada, { item: 'SHP-1', parent: 'SHP-2' }, 'e2');
  const epic = (await summaryFacts(t.ctx, t.made.bo.principal, await findItem(t.ctx, t.made.bo.principal, 'SHP-2'))).text;
  expect(epic).toContain('waits for a person to do its step');
  expect(epic).not.toContain('answer');
});
