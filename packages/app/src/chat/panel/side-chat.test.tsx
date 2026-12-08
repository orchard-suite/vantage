// upstream: t3code packages/shared/src/composerTrigger.test.ts@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * Side chats, as T3's side chat behaves: `/side` and `/btw` read the
 * question, a side chat starts after the conversation's first answer and
 * never from a side chat, starting one forks the conversation beside it and
 * opens its tab, and a side question that does not send leaves nothing.
 */
import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ConversationSummary, Send } from '../../../../hub/src/sprout/contract.ts';
import { createDraftStore } from '../composer/draft-store.ts';
import { page, settle } from '../testing/page.ts';
import { promptBox, promptValue, typeInto } from '../testing/prompt-box.ts';
import { FRAME, mount, summary } from '../thread/chat-view.testing.tsx';
import type { Turn } from '../state/conversation.ts';
import { rightPanelStore } from './panel-store.ts';
import { NO_SIDE_CHAT, parseSideChatCommand, SIDE_CHAT_REASONS, sideChatDisabledReason, sideChatTurn, useSideChat, type SideChat, type SideChatApi } from './side-chat.ts';

withDom();
beforeEach(() => rightPanelStore.closeAllSurfaces('c1'));
afterEach(async () => {
  cleanup();
  await settle();
});

describe('parseSideChatCommand', () => {
  it('reads an optional prompt after /side or /btw', () => {
    expect(parseSideChatCommand('/side')).toEqual({ prompt: '' });
    expect(parseSideChatCommand('  /SIDE  why does this fail?\nline two ')).toEqual({ prompt: 'why does this fail?\nline two' });
    expect(parseSideChatCommand('/btw check @src/a.ts')).toEqual({ prompt: 'check @src/a.ts' });
  });

  it("keeps the first line's indentation of a fragment on the lines after /side", () => {
    expect(parseSideChatCommand('/side\n    if ready:\n        print("go")\n')).toEqual({ prompt: '    if ready:\n        print("go")' });
    expect(parseSideChatCommand('/btw \n\n  retries: 3\n  timeout: 30')).toEqual({ prompt: '  retries: 3\n  timeout: 30' });
  });

  it('is not a side chat when the word only starts with side', () => {
    expect(parseSideChatCommand('/sidewalk')).toBeNull();
    expect(parseSideChatCommand('ask /side later')).toBeNull();
  });
});

const turn = (id: string, point?: string): Turn => ({ id, ...(point ? { ended: { point } } : {}) }) as unknown as Turn;

describe('when a side chat can start', () => {
  it('goes on from the last turn that ended with a place to go on from', () => {
    expect(sideChatTurn({ turns: [turn('t1', 'p1'), turn('t2', 'p2'), turn('t3')] })).toBe('t2');
    expect(sideChatTurn({ turns: [turn('t1')] })).toBeNull();
  });

  it('starts after the first answer, and never from a side chat', () => {
    expect(sideChatDisabledReason({ conversationId: 'c1', side: false, conversation: { turns: [turn('t1', 'p1')] } })).toBeNull();
    expect(sideChatDisabledReason({ conversationId: 'c1', side: false, conversation: { turns: [] } })).toBe(SIDE_CHAT_REASONS.first);
    expect(sideChatDisabledReason({ conversationId: null, side: false, conversation: undefined })).toBe(SIDE_CHAT_REASONS.first);
    expect(sideChatDisabledReason({ conversationId: 'c1', side: true, conversation: { turns: [turn('t1', 'p1')] } })).toBe(SIDE_CHAT_REASONS.side);
  });
});

function fakeApi(over: { refuseSend?: boolean } = {}) {
  const calls: string[] = [];
  const api: SideChatApi = {
    fork: async (id, at, side) => {
      calls.push(`fork ${id} ${at}${side ? ' side' : ''}`);
      return { ...summary({ id: 's1', title: 'Side chat' }), side: true, forkedFrom: id } satisfies ConversationSummary;
    },
    send: async (id: string, what: Send) => {
      calls.push(`${what.type} ${id}${what.type === 'send' ? ` ${what.text}` : ''}`);
      if (over.refuseSend) throw new Error('The hub is busy');
      return { id: 'm1' };
    },
    remove: async (id) => void calls.push(`remove ${id}`),
  };
  return { api, calls };
}

function useHarness(api: SideChatApi, drafts: ReturnType<typeof createDraftStore>): { current: SideChat | null } {
  const held: { current: SideChat | null } = { current: null };
  function Probe() {
    held.current = useSideChat({ conversationId: 'c1', side: false, conversation: { turns: [turn('t1', 'p1')] }, api, drafts });
    return null;
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Probe />
    </QueryClientProvider>,
  );
  return held;
}

describe('starting a side chat', () => {
  it('forks the conversation beside it, sends the question, and opens its tab', async () => {
    const { api, calls } = fakeApi();
    const chat = useHarness(api, createDraftStore());
    let started = false;
    await act(async () => void (started = await chat.current!.open({ text: 'Why the dock?' })));
    expect(started).toBe(true);
    expect(calls).toEqual(['fork c1 t1 side', 'send s1 Why the dock?']);
    expect(rightPanelStore.getState().c1).toMatchObject({ open: true, activeSurfaceId: 'thread:s1' });
  });

  it('a question that does not send deletes the side chat and opens no tab', async () => {
    const { api, calls } = fakeApi({ refuseSend: true });
    const chat = useHarness(api, createDraftStore());
    let started = true;
    await act(async () => void (started = await chat.current!.open({ text: 'Why the dock?' })));
    expect(started).toBe(false);
    expect(calls).toEqual(['fork c1 t1 side', 'send s1 Why the dock?', 'remove s1']);
    expect(rightPanelStore.getState().c1?.surfaces ?? []).toEqual([]);
  });

  it('a draft goes unsent into the side chat box, and a second one waits for the first to start', async () => {
    const { api, calls } = fakeApi();
    const drafts = createDraftStore();
    const chat = useHarness(api, drafts);
    let first = false;
    let second = true;
    await act(async () => {
      first = chat.current!.openDraft('Why the till?');
      second = chat.current!.openDraft('Why the lantern?');
    });
    await settle();
    expect([first, second]).toEqual([true, false]);
    expect(calls).toEqual(['fork c1 t1 side']);
    expect(drafts.read('s1').prompt).toBe('Why the till?');
  });
});

describe('/side in the message box', () => {
  const sideChat = (seen: string[], reason: string | null = null): SideChat => ({
    available: reason === null,
    disabledReason: reason,
    open: async (message) => {
      seen.push(message ? `open ${message.text}` : 'open');
      return true;
    },
    openDraft: (draft) => {
      seen.push(`draft ${draft}`);
      return true;
    },
  });

  it('sends the question to a new side chat, not to the conversation', async () => {
    const seen: string[] = [];
    const { h } = mount({ id: 'c1', summary: summary(), sideChat: sideChat(seen) });
    await typeInto('/side Why the dock?');
    fireEvent.keyDown(promptBox(), { key: 'Enter', code: 'Enter' });
    await settle(FRAME);
    expect(seen).toEqual(['open Why the dock?']);
    expect(h.calls.filter((c) => c.startsWith('send'))).toEqual([]);
    expect(promptValue()).toBe('');
  });

  it('where a side chat cannot start, says why and keeps the words', async () => {
    const seen: string[] = [];
    const { h } = mount({ id: 'c1', summary: summary(), sideChat: sideChat(seen, SIDE_CHAT_REASONS.first) });
    await typeInto('/btw Why the dock?');
    fireEvent.keyDown(promptBox(), { key: 'Enter', code: 'Enter' });
    await settle(FRAME);
    expect(seen).toEqual([]);
    expect(h.calls.filter((c) => c.startsWith('send'))).toEqual([]);
    expect(page().getByText('Side chat not started')).not.toBeNull();
    expect(promptValue()).toBe('/btw Why the dock?');
  });

  it('a side chat itself starts none', async () => {
    const { h } = mount({ id: 'c1', summary: summary(), sideChat: NO_SIDE_CHAT, embedded: true });
    await typeInto('/side Why the dock?');
    fireEvent.keyDown(promptBox(), { key: 'Enter', code: 'Enter' });
    await settle(FRAME);
    expect(page().getByText(SIDE_CHAT_REASONS.side)).not.toBeNull();
    expect(h.calls.filter((c) => c.startsWith('send'))).toEqual([]);
  });
});
