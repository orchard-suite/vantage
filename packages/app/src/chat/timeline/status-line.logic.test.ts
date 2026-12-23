import { describe, expect, test } from 'bun:test';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import { conversationOf } from '../testing/stream.ts';
import { deriveThreadNow, syncPhase } from './status-line.logic.ts';

const started: EventBody[] = [{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { kind: 'state', state: 'working' }];
const asks: EventBody = { kind: 'ask', ask: 'a1', turn: 't1', body: { kind: 'plan', plan: 'Move the till.' } };
const task = (id: string, description: string, background = true): EventBody => ({ kind: 'task.started', task: id, description, background });

describe('what the conversation is doing now', () => {
  test('a conversation with nothing waiting and nothing running says nothing', () => {
    expect(deriveThreadNow(undefined)).toEqual({ attention: null, work: null, line: null, limit: null, background: [] });
    expect(deriveThreadNow(conversationOf(started))).toEqual({ attention: null, work: null, line: null, limit: null, background: [] });
  });

  test('a turn that ended at a limit says which, until the person sends again', () => {
    const tokens = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
    const ended = (limit?: 'steps' | 'cost' | 'allowance'): EventBody[] => [{ kind: 'turn.ended', turn: 't1', outcome: 'done', model: 'harbor-large', tokens, costUsd: 0.5, ms: 900, ...(limit ? { limit } : {}) }, { kind: 'state', state: 'done' }];
    expect(deriveThreadNow(conversationOf([...started, ...ended()])).limit).toBeNull();
    const steps = conversationOf([...started, ...ended('steps')]);
    expect(deriveThreadNow(steps).limit).toEqual({ id: 'limit:steps', title: 'Sprout stopped at the step limit for one turn', description: 'Send a message to go on.' });
    expect(deriveThreadNow(conversationOf([...started, ...ended('cost')])).limit?.id).toBe('limit:cost');
    expect(deriveThreadNow(conversationOf([...started, ...ended('allowance')])).limit).toMatchObject({ id: 'limit:allowance', description: 'You can go on when the limit resets.' });
    // The next message takes the line away, while it waits and once its turn starts.
    const queued = conversationOf([{ kind: 'queued', id: 'm2', text: 'Go on' }], steps);
    expect(deriveThreadNow(queued).limit).toBeNull();
    const next = conversationOf([{ kind: 'sent', id: 'm2', text: 'Go on' }, { kind: 'turn.started', turn: 't2', model: 'harbor-large' }], queued);
    expect(deriveThreadNow(next).limit).toBeNull();
  });

  test('a conversation on a machine the hub cannot reach says it waits on the machine, until the machine is back', () => {
    const queued = conversationOf([{ kind: 'queued', id: 'm1', text: 'Draw the shop' }]);
    expect(deriveThreadNow(queued).line).toBeNull();
    const asleep = conversationOf([{ kind: 'host', machine: 'studio-mac', waits: true }], queued);
    expect(deriveThreadNow(asleep).line).toEqual({ id: 'line:host', title: 'Waiting on studio-mac', description: 'This conversation runs there. It goes on when the machine is awake and online.' });
    const back = conversationOf([{ kind: 'host', machine: 'studio-mac', waits: false }], asleep);
    expect(deriveThreadNow(back).line).toBeNull();
  });

  test('a conversation whose host is still opening says the sandbox is being set up, or the agent is starting on the machine, until it is open', () => {
    const queued = conversationOf([{ kind: 'queued', id: 'm1', text: 'Draw the shop' }]);
    const sandbox = conversationOf([{ kind: 'opening', on: 'sandbox' }], queued);
    expect(deriveThreadNow(sandbox).line).toEqual({ id: 'line:opening', title: 'Setting up the sandbox', description: 'Sprout starts once it is ready. The first time can take a few minutes.' });
    expect(deriveThreadNow(conversationOf([{ kind: 'opening', on: 'studio-mac' }], queued)).line).toMatchObject({ title: 'Starting on studio-mac' });
    expect(deriveThreadNow(conversationOf([{ kind: 'opening', on: null }, { kind: 'sent', id: 'm1', text: 'Draw the shop' }], sandbox)).line).toBeNull();
  });

  test('a question Sprout waits on needs the person, until it is answered', () => {
    const waiting = conversationOf([...started, asks, { kind: 'state', state: 'waiting' }]);
    expect(deriveThreadNow(waiting).attention).toEqual({ id: 'attention:ask', title: 'Sprout is waiting for your answer' });
    const answered = conversationOf([{ kind: 'ask.answered', ask: 'a1', answer: { allow: true } }, { kind: 'state', state: 'working' }], waiting);
    expect(deriveThreadNow(answered).attention).toBeNull();
  });

  test("an act held for the person's Send needs them, while the turn runs and after it, until each is sent or cancelled", () => {
    const held = (act: string): EventBody => ({ kind: 'act.held', act, turn: 't1', tool: 'mail.send', body: { title: 'Sends a message.', to: [], lines: [] } });
    const one = conversationOf([...started, held('a1')]);
    expect(deriveThreadNow(one).attention).toEqual({ id: 'attention:act', title: 'One act waits for your Send' });
    const two = conversationOf([held('a2'), { kind: 'state', state: 'waiting' }], one);
    expect(deriveThreadNow(two).attention?.title).toBe('2 acts wait for your Send');
    const left = conversationOf([{ kind: 'act.settled', act: 'a1', outcome: 'cancelled', text: '' }, { kind: 'act.settled', act: 'a2', outcome: 'sent', text: 'Sent.' }, { kind: 'state', state: 'done' }], two);
    expect(deriveThreadNow(left).attention).toBeNull();
  });

  test('one task behind the conversation is named, and several are counted with the newest named', () => {
    const one = conversationOf([...started, task('k1', 'Index the shop')]);
    expect(deriveThreadNow(one).work).toEqual({ id: 'background-work', title: 'Running · Index the shop' });
    const two = conversationOf([task('k2', 'Count the stock')], one);
    expect(deriveThreadNow(two).work).toEqual({ id: 'background-work', title: '2 tasks running in the background', description: 'Count the stock' });
    const left = conversationOf([{ kind: 'task.ended', task: 'k2', status: 'completed', summary: 'Counted.' }], two);
    expect(deriveThreadNow(left).work?.title).toBe('Running · Index the shop');
  });

  test('a message the hub says waits in line says why, until its turn starts', () => {
    const queued = conversationOf([{ kind: 'queued', id: 'm1', text: 'Draw the shop' }]);
    expect(deriveThreadNow(queued).line).toBeNull();
    const busy = conversationOf([{ kind: 'queue.waiting', id: 'm1', why: 'slots' }], queued);
    expect(deriveThreadNow(busy).line).toMatchObject({ id: 'line:slots', title: 'Sprout is busy' });
    const capped = conversationOf([{ kind: 'queue.waiting', id: 'm1', why: 'person' }], queued);
    expect(deriveThreadNow(capped).line?.id).toBe('line:person');
    const startedNow = conversationOf([{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }], busy);
    expect(deriveThreadNow(startedNow).line).toBeNull();
  });

  test('a task the turn itself waits on is the turn at work, not work behind it', () => {
    expect(deriveThreadNow(conversationOf([...started, task('k1', 'Read the views', false)])).work).toBeNull();
  });
});

test('only a dropped connection is worth a line', () => {
  expect(syncPhase('lost')).toBe('reconnecting');
  expect(syncPhase('live')).toBeNull();
  expect(syncPhase('opening')).toBeNull();
  expect(syncPhase(undefined)).toBeNull();
});
