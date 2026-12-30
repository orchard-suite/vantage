/** What a builder's card says it does now: true to its newest step, plain, and never a clock that counts the time it waits. */
import { expect, test } from 'bun:test';
import { emptyConversation, type Conversation } from '../state/conversation.ts';
import { workEntryOf } from './entry.ts';
import { summarizeToolGroup, workEntryDisplayLabel } from './presentation.ts';
import { READY, stepNow, stepsOf, workedMs } from './step-words.ts';

const AT = '2026-01-05T09:00:00.000Z';
const at = (s: number): string => new Date(Date.parse(AT) + s * 1000).toISOString();
const tool = (id: string, name: string, input: unknown, s: number, more: object = {}): Conversation['entries'][number] => ({ kind: 'tool', id, seq: 1, at: at(s), turn: 't1', name, input, ...more });
const works = (over: Partial<Conversation>): Conversation => ({ ...emptyConversation(), state: 'working', ...over });

test('the step is what its own list says, else its newest act in plain words, and nothing once its turn is over', () => {
  const entries = [tool('a', 'Read', { file_path: '/work/shop/prices.ts' }, 1), tool('b', 'Bash', { command: 'bun test', description: 'run the tests' }, 5)];
  expect(stepNow(works({ entries: entries.slice(0, 1) }))).toBe('Reading prices.ts');
  expect(stepNow(works({ entries }))).toBe('Run the tests');
  expect(stepNow(works({ entries: [tool('c', 'Bash', { command: 'rm -rf out' }, 1)] }))).toBe('Run a program');
  expect(stepNow(works({ entries: [tool('d', 'mcp__vantage__vantage_read', { addresses: ['SW-4'] }, 1)] }))).toBe('Reading SW-4');
  expect(stepNow(works({ entries, todos: [{ content: 'Run the tests', activeForm: 'Running the tests', status: 'in_progress' }] }))).toBe('Running the tests');
  expect(stepNow(works({ entries, state: 'done' }))).toBe(READY);
  // What it did, once done, reads the same way in its own chat.
  const done = [...entries, tool('e', 'Edit', { file_path: 'shop/prices.ts' }, 6)].map((e) => workEntryOf({ ...e, ended: { at: at(9), output: '', error: false } } as Extract<typeof e, { kind: 'tool' }>, true, false));
  expect([done.map(workEntryDisplayLabel), summarizeToolGroup(done).summary]).toEqual([['Read prices.ts', 'Run the tests', 'Changed prices.ts'], 'Read 1 thing, changed 1 thing, and performed 1 other action']);
});

test("its helpers' steps are not counted as its own, and the time between turns is not worked", () => {
  const c = works({ entries: [tool('a', 'Grep', {}, 1, { ended: { at: at(9), output: '', error: false } }), tool('b', 'Read', {}, 20, { parent: 'a' })] });
  expect(stepsOf(c)).toEqual({ count: 1, last: at(9) });
  const turn = (id: string, startedAt: string, ms?: number) => ({ id, seq: 1, model: 'm', startedAt, ...(ms === undefined ? {} : { ended: { at: startedAt, ms } }) }) as unknown as Conversation['turns'][number];
  expect(workedMs([turn('t1', at(0), 60_000), turn('t2', at(3600))], Date.parse(at(3610)))).toBe(70_000);
});
