/** Summarize with Sprout: words are kept with the facts they were written from, so nobody reads words from facts they may not see, a kept summary is never shown once the facts moved, and no number the facts lack is ever shown. */
import { expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { findItem } from '../tracking/access.ts';
import { erase } from '../tracking/admin.ts';
import { fileStep } from '../tracking/step-ask.ts';
import { answerQuestion, ask } from '../tracking/questions.ts';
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

const SAID: Written = { lead: 'Clerks stop guessing prices.', pick: '', stands: '0 of 2 checks are met.', way: '' };

async function open() {
  const t = await shop();
  const made = t.made;
  const prompts: string[] = [];
  const says: Written[] = [];
  const summary = async (who: 'ada' | 'bo', method = 'POST') => (await t.json('/api/v1/items/SHP-1/summary', { method, headers: made[who].headers })).body as { said?: { lead: unknown; pick?: unknown; stands: unknown }; at?: string; ask?: string };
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

test('Sprout reads where the work came from and what the asker would pick, and never says a pick nobody made', async () => {
  const { t, ada, prompts, says, summary, write } = await open();
  const post = async (path: string, body: unknown) => expect((await t.json(`/api/v1${path}`, { method: 'POST', headers: t.made.ada.headers, body: JSON.stringify(body) })).body['error']).toBeUndefined();
  await post('/workspaces/vault/registries', { prefix: 'SEC', name: 'Vault decisions' });
  await post('/registries/SEC/decisions', { category: 1, decidedOn: '2026-11-01', updatedOn: '2026-11-01', deciders: ['ada@example.com'], consequences: '### Benefits\n\nOne list.\n\n### Costs\n\nOne more door.', alternatives: [{ option: 'A sign', rejected: 'It fades.' }], title: 'Prices are kept in the safe', context: 'A clerk once changed every price at night.', decision: 'The safe holds the price list.' });
  await put(t.ctx, ada, { kind: 'SHP', title: 'Open the shop', body: 'Shoppers walk past a shut door.' }, 'e1');
  await put(t.ctx, ada, { item: 'SHP-1', parent: 'SHP-2', body: 'It follows SEC-1001.\n\n## Done when\n- A clerk reads the price.\n- A shopper reads the price.' }, 'e2');
  // With no question open, a recommendation is nobody's.
  says.push({ ...SAID, pick: 'The agent recommends a small sign.' });
  await summary('ada');
  await write();
  expect(prompts[1]).toContain('nobody recommends anything in the facts');
  expect((await summary('ada')).said!.pick).toBeUndefined();
  for (const told of ['Open the shop. 0 of the 1 parts', 'Shoppers walk past a shut door.', 'A clerk once changed every price at night.', 'The safe holds the price list.']) expect(prompts[0]).toContain(told);
  // One who may not open the record reads none of it.
  const bo = (await summaryFacts(t.ctx, t.made.bo.principal, await findItem(t.ctx, t.made.bo.principal, 'SHP-1'))).text;
  expect(bo).toContain('Shoppers walk past a shut door.');
  expect(bo).not.toMatch(/safe|at night/);

  await ask(t.ctx, ada, 'SHP-1', 'Big sign or small sign?', 'q1', { header: 'Sign size', why: 'The sign is made next.', choices: [{ label: 'Big', line: 'Seen from the street.' }, { label: 'Small', line: 'Fits the shelf.', pick: true, because: 'The shelf is where clerks look.' }] });
  says.push(SAID, { ...SAID, pick: 'Whoever asked recommends a small sign, since clerks look at the shelf.' });
  await summary('ada');
  await write();
  expect(prompts.at(-2)).toContain('Small. Why: The shelf is where clerks look.');
  expect(prompts.at(-1)).toContain('the facts say what whoever asked recommends');
  expect((await summary('ada')).said!.pick).toEqual(['Whoever asked recommends a small sign, since clerks look at the shelf.']);
  // Once a person answers, what they chose is part of the story, and nobody recommends any more.
  await answerQuestion(t.ctx, ada, 'SHP-1', { option: 'Big' }, 'a1');
  const told = (await summaryFacts(t.ctx, ada, await findItem(t.ctx, ada, 'SHP-1'))).text;
  expect(told).toContain('The answer, which now holds: Big: Seen from the street.');
  expect(told).not.toContain('recommends');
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
