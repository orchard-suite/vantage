import { describe, expect, test } from 'bun:test';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import { conversationOf } from '../testing/stream.ts';
import { deriveThreadNow, syncPhase } from './status-line.logic.ts';

const started: EventBody[] = [{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { kind: 'state', state: 'working' }];
const asks: EventBody = { kind: 'ask', ask: 'a1', turn: 't1', body: { kind: 'plan', plan: 'Move the till.' } };
const task = (id: string, description: string, background = true): EventBody => ({ kind: 'task.started', task: id, description, background });

describe('what the conversation is doing now', () => {
  test('a conversation with nothing waiting and nothing running says nothing', () => {
    expect(deriveThreadNow(undefined)).toEqual({ attention: null, work: null });
    expect(deriveThreadNow(conversationOf(started))).toEqual({ attention: null, work: null });
  });

  test('a question Sprout waits on needs the person, until it is answered', () => {
    const waiting = conversationOf([...started, asks, { kind: 'state', state: 'waiting' }]);
    expect(deriveThreadNow(waiting).attention).toEqual({ id: 'attention:ask', title: 'Sprout is waiting for your answer' });
    const answered = conversationOf([{ kind: 'ask.answered', ask: 'a1', answer: { allow: true } }, { kind: 'state', state: 'working' }], waiting);
    expect(deriveThreadNow(answered).attention).toBeNull();
  });

  test('one task behind the conversation is named, and several are counted with the newest named', () => {
    const one = conversationOf([...started, task('k1', 'Index the shop')]);
    expect(deriveThreadNow(one).work).toEqual({ id: 'background-work', title: 'Running · Index the shop' });
    const two = conversationOf([task('k2', 'Count the stock')], one);
    expect(deriveThreadNow(two).work).toEqual({ id: 'background-work', title: '2 tasks running in the background', description: 'Count the stock' });
    const left = conversationOf([{ kind: 'task.ended', task: 'k2', status: 'completed', summary: 'Counted.' }], two);
    expect(deriveThreadNow(left).work?.title).toBe('Running · Index the shop');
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
