/** What an agent writes for a person is read before they see it, and never stops the work (VAN-0014 point 5). */
import { expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import type { ModelProvider } from '../revise/provider.ts';
import { questionOf } from '../desk/stage.ts';
import { findItem } from '../tracking/access.ts';
import { put } from '../tracking/write.ts';
import { writeTitleJudge } from '../writing/title-judge.ts';
import { stepBeside, stepPieces } from '../writing/card-pieces.ts';
import { rewriteFaults } from '../writing/words-judge.ts';
import { agent } from './testing.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const HARD = 'the gate';
const PLAIN = 'the check that stops a bad price';

/** A hub whose reader stops on `HARD`, and whose writer says `PLAIN` in its place. */
async function world() {
  const t = await bare();
  const ada = await t.bearer('ada', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) });
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Shoppers see a wrong price', owner: 'me', body: 'Shoppers pay too much.\n\n## Done when\n\n- A wrong price is caught.\n' }, 'p1');
  const model = { down: false, read: [] as string[] };
  const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
  const ai: ModelProvider = {
    defaultModel: 'claude-haiku-5-5',
    models: async () => ['claude-haiku-5-5'],
    ask: async (r) => {
      const wants = r.tool!.schema['properties'] as object;
      if (model.down) throw new Error('the model API did not answer');
      if ('verdicts' in wants) return { input: { verdicts: [] }, usage };
      if ('checks' in wants) return { input: { checks: [] }, usage };
      if ('pieces' in wants) return { input: { pieces: [...r.prompt.matchAll(/<piece at="([^"]+)"[^>]*>([^<]*)</g)].map(([, at, text]) => ({ at, text: text!.replaceAll(HARD, PLAIN) })) }, usage };
      model.read.push(r.prompt);
      const ok = !r.prompt.replace(/<was>[\s\S]*<\/was>/, '').includes(HARD);
      return { input: { means: 'Something about a gate', points: [1, 2, 3, 4, 5, 6, 9].map((n) => ({ n, met: ok || n !== 2, ...(ok || n !== 2 ? {} : { words: [HARD] }) })) }, usage };
    },
  };
  Object.assign(t.ctx, { ai });
  await writeTitleJudge(t.ctx, ada.principal, { on: true }, 'api');
  const a = await agent(t, ada.headers);
  const act = (action: Record<string, unknown>) => a.attempt('vantage_item', { actions: [{ item: 'ADA-1', ...action }] });
  const item = async () => (await findItem(t.ctx, ada.principal, 'ADA-1')).item;
  return { t, ada, a, act, item, model };
}

const ASK = { asks: 'yours', header: 'Which shop is first?', why: `Prices go live when ${HARD} passes.`, ask: '**Which shop goes first?**', words: true };

test('an unclear question comes back once and nobody sees it; sent again, it is asked in plainer words with the first ones kept beside it', async () => {
  const { t, ada, act, item } = await world();
  const first = await act(ASK);
  expect(first.text).toContain('a person back from a month away could not follow these words, so nobody was shown them yet');
  expect(first.text).toContain(`"${HARD}"`);
  expect((await item()).questions).toEqual([]);
  const second = await act(ASK);
  expect([second.isError, second.text]).toEqual([false, expect.stringContaining(PLAIN)]);
  expect((await item()).questions.map((q) => q.why)).toEqual([`Prices go live when ${PLAIN} passes.`]);
  // Her card shows the plain words, and the agent's own are on it, one press away.
  const { card } = await questionOf(t.ctx, ada.principal, await findItem(t.ctx, ada.principal, 'ADA-1'));
  expect([card.why, card.first]).toEqual([`Prices go live when ${PLAIN} passes.`, [{ is: '', text: `Prices go live when ${HARD} passes.` }]]);
});

test("a reader that is down holds no write, and a note for the next agent is never read", async () => {
  const { act, item, model } = await world();
  expect((await act({ note: `Look at ${HARD} in prices.ts.` })).isError).toBe(false);
  expect(model.read).toEqual([]);
  expect((await act({ note: `The price is right once ${HARD} passes.`, reader: 'person' })).isError).toBe(true);
  model.down = true;
  expect((await act(ASK)).isError).toBe(false);
  expect((await item()).questions.map((q) => q.why)).toEqual([ASK.why]);
});

test('a step the hub said again is the same step when its agent sends it again, never a second one', async () => {
  const { act, item } = await world();
  const task = { task: { steps: [{ title: `Hold your badge to the reader by ${HARD}`, needs: 'body', because: 'It is at the shop.', blocks: 1, body: 'Go to the shop door and hold it up.', unseen: 'No machine sees the badge.', verify: 'Read the door log.' }], late: 'The shop stays shut.' } };
  expect((await act(task)).isError).toBe(true);
  expect(await act(task)).toMatchObject({ isError: false });
  const once = (await item()).questions.map((q) => q.text);
  expect(once).toEqual([expect.stringContaining(PLAIN)]);
  await act(task);
  expect((await item()).questions.map((q) => q.text)).toEqual(once);
});

test('a rewrite never sends a secret to the box for notes, which everyone on the item reads, or to a button the step has not got', () => {
  const steps = [{ title: 'Make a new token for the till', body: 'Open the till and paste it here.', needs: 'secret' }, { title: 'Hold your badge to the reader', body: 'Then press I did it.', needs: 'body' }];
  const beside = stepBeside(steps);
  expect(beside.filter((l) => l.startsWith('Step 1'))).toEqual([expect.stringContaining('private box')]);
  const w = { what: 'card' as const, pieces: stepPieces(steps), beside };
  const faults = (at: string, text: string): string[] => rewriteFaults(w, new Map(w.pieces.map((p) => [p.at, p.at === at ? text : p.text])));
  expect(faults('task.steps.0.body', 'Open the till. Put the token in the box for a note.')).toEqual([expect.stringContaining('private box')]);
  expect(faults('task.steps.0.body', 'Open the till. Paste the token, then press I did it.')).toHaveLength(1);
  expect(faults('task.steps.0.body', 'Open the till. Paste the token in the private box, then press Store it.')).toEqual([]);
  expect(faults('task.steps.1.body', 'Hold it up, then press I did it.')).toEqual([]);
});

test("an item's text is mended block by block: its code, its marks, and what is for the agent stay to the letter", async () => {
  const { a } = await world();
  const body = `Shoppers pay the wrong price until ${HARD} is fixed.\n\n\`\`\`sh\nrun "${HARD}"\n\`\`\`\n\n## Done when\n\n- (picture) A wrong price is caught by ${HARD}.\n\n## For the agent\n\nStart at ${HARD} in prices.ts.\n`;
  const sent = { writes: [{ address: 'SW', text: `---\ntitle: A wrong price is caught before shoppers see it\n---\n\n${body}` }] };
  const first = await a.attempt('vantage_write', sent);
  expect(first.text).toContain('could not follow these words');
  const second = await a.attempt('vantage_write', sent);
  expect(second.isError).toBe(false);
  const text = await a.call('vantage_read', { addresses: ['ADA-2'] });
  expect(text).toContain(`Shoppers pay the wrong price until ${PLAIN} is fixed.`);
  expect(text).toContain(`run "${HARD}"`);
  expect(text).toContain(`A wrong price is caught by ${PLAIN}.`);
  expect(text).toContain(`Start at ${HARD} in prices.ts.`);
});
