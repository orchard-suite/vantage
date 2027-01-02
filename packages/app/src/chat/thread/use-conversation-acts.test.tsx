// upstream: t3code apps/web/src/components/chat/useComposerSelection.browser.test.tsx@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
// upstream: t3code apps/web/src/components/chat/useComposerResume.browser.test.tsx@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * A model pick and a Resume, as T3's own tests hold them. T3's queued edit
 * keeps its own model pick; a Sprout queued message takes the
 * conversation's, so that case has no form here.
 */
import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { Send } from '../../../../hub/src/sprout/contract.ts';
import type { Conversation } from '../state/conversation.ts';
import { useConversationActs } from './use-conversation-acts.ts';

withDom();
afterEach(() => {
  cleanup();
});

const TOKENS = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
const cut: Conversation = { seq: 3, title: '', state: 'done', model: 'harbor-large', entries: [], queue: [], todos: [], tasks: [], turns: [{ id: 't1', seq: 1, model: 'harbor-large', startedAt: '2026-01-05T09:00:00.000Z', ended: { at: '2026-01-05T09:01:00.000Z', outcome: 'failed', tokens: TOKENS, costUsd: 0, ms: 60_000, resumable: true } }] };
const newChat = { setModel: () => undefined, setEffort: () => undefined, setPersona: () => undefined };

function hub(answer: (what: Send) => Promise<unknown>) {
  const sent: Array<[string, Send]> = [];
  return { sent, api: { send: (id: string, what: Send) => (sent.push([id, what]), answer(what)), secret: async () => undefined, offerFacts: () => new Promise<never>(() => undefined), formNow: () => new Promise<never>(() => undefined) } };
}

describe('acts on the conversation shown', () => {
  test('saves a re-picked model again when its first save failed', async () => {
    let refuse = true;
    const { sent, api } = hub(async () => {
      if (refuse) throw new Error('the hub is away');
    });
    const { result } = renderHook(() => useConversationActs({ agent: 'Sprout', shown: 'c1', conversation: cut, api, newChat }));
    await act(async () => result.current.changeModel('harbor-small'));
    refuse = false;
    await act(async () => result.current.changeModel('harbor-small'));
    expect(sent).toEqual([['c1', { type: 'model', model: 'harbor-small' }], ['c1', { type: 'model', model: 'harbor-small' }]]);
  });

  test('a Resume goes on in the conversation it was pressed in, after the view moves to another', async () => {
    let settle = (): void => undefined;
    const { sent, api } = hub(() => new Promise<void>((resolve) => (settle = resolve)));
    const { result, rerender } = renderHook(({ shown }) => useConversationActs({ agent: 'Sprout', shown, conversation: cut, api, newChat }), { initialProps: { shown: 'c1' } });
    expect(result.current.resumable).toBe(true);
    act(() => result.current.resume());
    expect(result.current.resumable).toBe(false);
    rerender({ shown: 'c2' });
    await act(async () => settle());
    expect(sent).toEqual([['c1', { type: 'resume' }]]);
  });

  test('a persona pick goes to the conversation shown, or to the new chat before its first message', async () => {
    const { sent, api } = hub(async () => undefined);
    const chosen: string[] = [];
    const { result, rerender } = renderHook(({ shown }) => useConversationActs({ agent: 'Sprout', shown, conversation: cut, api, newChat: { ...newChat, setPersona: (p) => void chosen.push(p) } }), { initialProps: { shown: 'c1' as string | null } });
    await act(async () => result.current.changePersona('engineer'));
    rerender({ shown: null });
    await act(async () => result.current.changePersona('support'));
    expect(sent).toEqual([['c1', { type: 'persona', persona: 'engineer' }]]);
    expect(chosen).toEqual(['support']);
  });
});
