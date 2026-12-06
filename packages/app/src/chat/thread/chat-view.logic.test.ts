import { describe, expect, test } from 'bun:test';
import { emptyConversation, fold } from '../state/conversation.ts';
import { events } from '../testing/stream.ts';
import { isAtEnd, messageIds, resolveNewChatState, unsettledSends, type PendingSend } from './chat-view.logic.ts';

const NEW = { isNewChat: true, hasTimelineEntries: false, isWorking: false, dockRequested: false };

const sent = (over: Partial<PendingSend> & { key: string }): PendingSend => ({ text: 'Draw the shop', conversation: 'c1', known: new Set(), ...over });

describe('the new chat', () => {
  test('shows until something is said, a turn runs, or a send asks the box to dock', () => {
    expect(resolveNewChatState(NEW)).toBe(true);
    expect(resolveNewChatState({ ...NEW, isNewChat: false })).toBe(false);
    expect(resolveNewChatState({ ...NEW, hasTimelineEntries: true })).toBe(false);
    expect(resolveNewChatState({ ...NEW, isWorking: true })).toBe(false);
    expect(resolveNewChatState({ ...NEW, dockRequested: true })).toBe(false);
  });
});

describe('sends the conversation does not show yet', () => {
  const held = events([
    { kind: 'sent', id: 'm1', text: 'Draw the shop' },
    { kind: 'queued', id: 'q1', text: 'And the dock' },
  ]).reduce(fold, emptyConversation());

  test('one the hub answered waits for its id, whatever its words', () => {
    expect(unsettledSends([sent({ key: 'a', id: 'm2' })], 'c1', held).map((p) => p.key)).toEqual(['a']);
    expect(unsettledSends([sent({ key: 'a', id: 'm1' })], 'c1', held)).toEqual([]);
    expect(unsettledSends([sent({ key: 'a', id: 'q1', text: 'And the dock' })], 'c1', held)).toEqual([]);
  });

  test('one the hub has not answered waits for a new message with its words', () => {
    // The same words were already there when it was sent: it still waits.
    expect(unsettledSends([sent({ key: 'a', known: messageIds(held) })], 'c1', held).map((p) => p.key)).toEqual(['a']);
    expect(unsettledSends([sent({ key: 'a' })], 'c1', held)).toEqual([]);
    // Two sends of the same words need two messages.
    expect(unsettledSends([sent({ key: 'a' }), sent({ key: 'b' })], 'c1', held).map((p) => p.key)).toEqual(['b']);
  });

  test('only the sends on the conversation shown count', () => {
    const all = [sent({ key: 'a', conversation: null }), sent({ key: 'b', conversation: 'c2' })];
    expect(unsettledSends(all, null, undefined).map((p) => p.key)).toEqual(['a']);
    expect(unsettledSends(all, 'c1', held)).toEqual([]);
  });
});

describe('the end of the conversation', () => {
  test('a reader within a few pixels of it is at it', () => {
    expect(isAtEnd({ scrollTop: 400, scrollHeight: 1000, clientHeight: 600 })).toBe(true);
    expect(isAtEnd({ scrollTop: 380, scrollHeight: 1000, clientHeight: 600 })).toBe(true);
    expect(isAtEnd({ scrollTop: 300, scrollHeight: 1000, clientHeight: 600 })).toBe(false);
  });
});
